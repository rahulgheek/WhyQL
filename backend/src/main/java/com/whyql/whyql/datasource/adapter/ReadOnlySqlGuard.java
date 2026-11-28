package com.whyql.whyql.datasource.adapter;

import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

import net.sf.jsqlparser.expression.Function;
import net.sf.jsqlparser.parser.CCJSqlParserUtil;
import net.sf.jsqlparser.statement.ParenthesedStatement;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.Statements;
import net.sf.jsqlparser.statement.select.ParenthesedSelect;
import net.sf.jsqlparser.statement.select.PlainSelect;
import net.sf.jsqlparser.statement.select.Select;
import net.sf.jsqlparser.statement.select.SetOperationList;
import net.sf.jsqlparser.statement.select.WithItem;
import net.sf.jsqlparser.util.TablesNamesFinder;

/**
 * Last-line read-only gate at the datasource boundary.
 *
 * <p>Upstream validation is schema-aware and knows which tables and columns a
 * user may touch. This guard deliberately knows nothing about a schema: it is a
 * self-contained, fail-closed check that every adapter execution must pass even
 * when a caller forgets to validate, a new code path appears, or a model output
 * slips through. It accepts exactly one parsed SELECT and rejects write-shaped
 * SELECTs, data-modifying CTEs, locking reads and side-effecting functions.
 *
 * <p>This is defence in depth, not the primary allowlist gate: a query that
 * passes here still has to pass {@code SqlValidator} before it reaches the
 * adapter. The engine-level read-only transaction in {@link JdbcAdapter} is the
 * third layer.
 */
@Component
public class ReadOnlySqlGuard {

  /** Hard cap on generated SQL; anything larger is not a question-to-evidence query. */
  static final int MAX_SQL_LENGTH = 100_000;

  /**
   * Functions with side effects, blocking behaviour or server/file access.
   * Normalised to the final identifier so schema-qualified calls
   * ({@code pg_catalog.pg_sleep}) are caught too.
   */
  private static final Set<String> DANGEROUS_FUNCTIONS = Set.of(
      // PostgreSQL: blocking / file / process / settings
      "pg_sleep", "pg_sleep_for", "pg_sleep_until",
      "pg_read_file", "pg_read_binary_file", "pg_stat_file", "pg_ls_dir",
      "pg_ls_logdir", "pg_ls_waldir", "pg_ls_tmpdir", "pg_ls_archive_statusdir",
      "pg_write_file", "pg_write_binary_file", "pg_file_write", "pg_file_rename",
      "pg_file_unlink",
      "pg_terminate_backend", "pg_cancel_backend", "pg_reload_conf",
      "pg_rotate_logfile", "pg_notify", "set_config",
      // PostgreSQL: sequence and large-object writes
      "nextval", "setval",
      "lo_import", "lo_export", "lo_create", "lo_creat", "lo_unlink", "lo_put",
      "lo_from_bytea", "lo_truncate", "lo_truncate64",
      // PostgreSQL: dblink can write to remote databases
      "dblink", "dblink_exec", "dblink_connect", "dblink_connect_u",
      "dblink_disconnect", "dblink_open", "dblink_close", "dblink_fetch",
      "dblink_send_query", "dblink_cancel_query", "dblink_get_result",
      "dblink_get_connections",
      // PostgreSQL: advisory locks change shared server state
      "pg_advisory_lock", "pg_advisory_lock_shared", "pg_advisory_unlock",
      "pg_advisory_unlock_all", "pg_advisory_unlock_shared",
      "pg_advisory_xact_lock", "pg_advisory_xact_lock_shared",
      "pg_try_advisory_lock", "pg_try_advisory_lock_shared",
      "pg_try_advisory_xact_lock", "pg_try_advisory_xact_lock_shared",
      // PostgreSQL: WAL / backup / replication / statistics administration
      "pg_create_restore_point", "pg_switch_wal", "pg_backup_start",
      "pg_backup_stop", "pg_start_backup", "pg_stop_backup", "pg_promote",
      "pg_wal_replay_pause", "pg_wal_replay_resume", "pg_logical_emit_message",
      "pg_create_physical_replication_slot", "pg_create_logical_replication_slot",
      "pg_drop_replication_slot", "pg_copy_physical_replication_slot",
      "pg_copy_logical_replication_slot", "pg_replication_slot_advance",
      "pg_replication_origin_create", "pg_replication_origin_drop",
      "pg_replication_origin_advance", "pg_replication_origin_session_setup",
      "pg_replication_origin_session_reset", "pg_replication_origin_xact_setup",
      "pg_replication_origin_xact_reset",
      "pg_stat_reset", "pg_stat_reset_shared",
      "pg_stat_reset_single_table_counters",
      "pg_stat_reset_single_function_counters", "pg_stat_reset_slru",
      "pg_stat_reset_replication_slot",
      // MySQL: blocking, file and lock functions
      "sleep", "benchmark", "get_lock", "release_lock", "release_all_locks",
      "load_file", "sys_exec", "sys_eval", "master_pos_wait", "source_pos_wait",
      "wait_for_executed_gtid_set");

  /** Function-call scan that tolerates quoting, comments and schema prefixes. */
  private static final Pattern DANGEROUS_FUNCTION_CALL = Pattern.compile(
      "(?i)(?<![a-z0-9_$])"
          + "(?:[\"`]?[a-z_][a-z0-9_$]*[\"`]?\\s*\\.\\s*)*"
          + "[\"`]?(" + String.join("|", DANGEROUS_FUNCTIONS) + ")[\"`]?\\s*\\(");

  /** Write-shaped SELECT forms that remain syntactically a SELECT. */
  private static final Pattern WRITE_SHAPED = Pattern.compile(
      "(?i)\\bINTO\\s+(?:OUTFILE|DUMPFILE)\\b"
          + "|\\bINTO\\s+@"
          + "|\\bFOR\\s+(?:NO\\s+KEY\\s+)?UPDATE\\b"
          + "|\\bFOR\\s+(?:KEY\\s+)?SHARE\\b"
          + "|\\bLOCK\\s+IN\\s+SHARE\\s+MODE\\b");

  private static final Pattern BLOCK_COMMENT = Pattern.compile("(?s)/\\*.*?\\*/");
  private static final Pattern LINE_COMMENT = Pattern.compile("--[^\\r\\n]*");

  /**
   * Throws {@code NOT_READ_ONLY} unless the text is exactly one read-only
   * SELECT. Never returns a "maybe"; every parse or traversal failure rejects.
   */
  public void check(String sql) throws DataSourceAdapter.AdapterException {
    if (sql == null || sql.isBlank()) {
      throw reject("query text is required");
    }
    if (sql.length() > MAX_SQL_LENGTH) {
      throw reject("query text exceeds the " + MAX_SQL_LENGTH + "-character limit");
    }

    final Statements statements;
    try {
      statements = CCJSqlParserUtil.parseStatements(sql);
    } catch (Exception e) {
      throw reject("SQL could not be parsed: " + firstLine(e.getMessage()));
    }
    if (statements.size() != 1) {
      throw reject("exactly one SQL statement is allowed");
    }

    Statement statement = statements.get(0);
    if (!(statement instanceof Select select)) {
      throw reject("only SELECT queries may be executed");
    }

    GuardVisitor visitor = new GuardVisitor();
    try {
      // getTables() initialises the visitor and traverses CTEs, subqueries,
      // joins and expression trees. Its table result is intentionally ignored.
      visitor.getTables(statement);
    } catch (Exception e) {
      throw reject("SQL contains an unsupported construct: " + firstLine(e.getMessage()));
    }
    if (!visitor.violations.isEmpty()) {
      throw reject(String.join("; ", visitor.violations));
    }

    checkText(sql);
  }

  /** Text fallback for constructs the AST visitor does not traverse (ORDER BY, etc.). */
  private static void checkText(String sql) throws DataSourceAdapter.AdapterException {
    String scrubbed = stripComments(sql);
    if (WRITE_SHAPED.matcher(sql).find() || WRITE_SHAPED.matcher(scrubbed).find()) {
      throw reject("write-shaped SELECT is not allowed");
    }

    Set<String> hits = new HashSet<>();
    collectDangerousFunctionHits(sql, hits);
    collectDangerousFunctionHits(scrubbed, hits);
    if (!hits.isEmpty()) {
      throw reject("dangerous function not allowed: " + String.join(", ", hits));
    }
  }

  private static void collectDangerousFunctionHits(String sql, Set<String> hits) {
    Matcher matcher = DANGEROUS_FUNCTION_CALL.matcher(sql);
    while (matcher.find()) {
      hits.add(matcher.group(1).toLowerCase(Locale.ROOT));
    }
  }

  private static String stripComments(String sql) {
    String current = sql;
    String previous;
    do {
      previous = current;
      current = BLOCK_COMMENT.matcher(current).replaceAll(" ");
    } while (!current.equals(previous));
    return LINE_COMMENT.matcher(current).replaceAll(" ");
  }

  private static String firstLine(String message) {
    if (message == null || message.isBlank()) {
      return "parse error";
    }
    String flat = message.replaceAll("\\s+", " ").trim();
    return flat.length() > 200 ? flat.substring(0, 200) + "..." : flat;
  }

  private static DataSourceAdapter.AdapterException reject(String message) {
    return new DataSourceAdapter.AdapterException("NOT_READ_ONLY", message);
  }

  /**
   * Structural pass. Every visited SELECT is checked for locking; every
   * PlainSelect is checked for SELECT INTO; every CTE body must itself be a
   * SELECT. TablesNamesFinder handles the recursion into subqueries/CTEs.
   */
  private static final class GuardVisitor extends TablesNamesFinder<Void> {

    private final Set<String> violations = new LinkedHashSet<>();

    @Override
    public <S> Void visit(Select select, S context) {
      checkLocking(select);
      return super.visit(select, context);
    }

    @Override
    public <S> Void visit(PlainSelect select, S context) {
      checkLocking(select);
      if (select.getIntoTables() != null && !select.getIntoTables().isEmpty()) {
        violations.add("SELECT ... INTO creates or writes tables and is not allowed");
      }
      if (select.getIntoTempTable() != null) {
        violations.add("SELECT ... INTO TEMP creates tables and is not allowed");
      }
      return super.visit(select, context);
    }

    @Override
    public <S> Void visit(SetOperationList select, S context) {
      checkLocking(select);
      return super.visit(select, context);
    }

    @Override
    public <S> Void visit(ParenthesedSelect select, S context) {
      checkLocking(select);
      return super.visit(select, context);
    }

    @Override
    public <S> Void visit(WithItem<?> item, S context) {
      ParenthesedStatement body = item.getParenthesedStatement();
      if (!(body instanceof ParenthesedSelect)) {
        violations.add("CTE bodies may only contain SELECT queries");
        return null;
      }
      return super.visit(item, context);
    }

    @Override
    public <S> Void visit(Function function, S context) {
      String name = function.getName();
      if (name != null && DANGEROUS_FUNCTIONS.contains(lastIdentifier(name))) {
        violations.add("dangerous function not allowed: " + name);
      }
      return super.visit(function, context);
    }

    private void checkLocking(Select select) {
      if (select.getForMode() != null || select.getForClause() != null
          || select.getForUpdateTable() != null) {
        violations.add("locking reads (FOR UPDATE/SHARE) are not allowed");
      }
    }

    private static String lastIdentifier(String name) {
      String last = name.substring(name.lastIndexOf('.') + 1);
      last = last.replace("\"", "").replace("`", "").trim();
      return last.toLowerCase(Locale.ROOT);
    }
  }
}
