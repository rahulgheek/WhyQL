package com.whyql.whyql.query.validation;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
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
import net.sf.jsqlparser.statement.select.FromItem;
import net.sf.jsqlparser.statement.select.Join;
import net.sf.jsqlparser.statement.select.ParenthesedFromItem;
import net.sf.jsqlparser.statement.select.ParenthesedSelect;
import net.sf.jsqlparser.statement.select.PlainSelect;
import net.sf.jsqlparser.statement.select.Select;
import net.sf.jsqlparser.statement.select.SetOperationList;
import net.sf.jsqlparser.statement.select.WithItem;
import net.sf.jsqlparser.util.TablesNamesFinder;

import com.whyql.whyql.datasource.domain.SchemaSnapshot;
import com.whyql.whyql.datasource.domain.VisibilityRules;

/**
 * Hard gate for generated SQL using JSqlParser. Rejects anything that isn't a
 * single, read-only SELECT statement against allowlisted tables and columns.
 * The adapter repeats a schema-free version of the read-only checks as a
 * last-line defence, and the database transaction itself is read-only.
 */
@Component
public class SqlValidator {

  /** Hard cap on generated SQL; larger text is not a question-to-evidence query. */
  private static final int MAX_SQL_LENGTH = 100_000;

  /**
   * Side-effecting, blocking or server/file-access functions. Kept in sync
   * with the adapter-level {@code ReadOnlySqlGuard}; this copy is used for
   * precise AST errors before the plan reaches the datasource boundary.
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

  private static final Pattern BLOCK_COMMENT = Pattern.compile("(?s)/\\*.*?\\*/");
  private static final Pattern LINE_COMMENT = Pattern.compile("--[^\\r\\n]*");

  /** Depth guard for FROM-side derived tables (subqueries in FROM/JOIN). */
  private static final int MAX_SUBQUERY_DEPTH = 16;

  public record ValidationResult(
      boolean valid,
      List<String> errors) {}

  /**
   * Validate a QueryPlan's SQL against the schema and visibility rules.
   */
  public ValidationResult validate(String sql, SchemaSnapshot snapshot, VisibilityRules rules) {
    List<String> errors = new ArrayList<>();

    if (sql == null || sql.trim().isEmpty()) {
      errors.add("Query text is empty");
      return new ValidationResult(false, errors);
    }
    if (sql.length() > MAX_SQL_LENGTH) {
      errors.add("Query text exceeds the " + MAX_SQL_LENGTH + "-character limit");
      return new ValidationResult(false, errors);
    }

    final Statements statements;
    try {
      statements = CCJSqlParserUtil.parseStatements(sql);
    } catch (Exception e) {
      errors.add("SQL parse error: " + e.getMessage());
      return new ValidationResult(false, errors);
    }

    // Exactly one statement: a trailing second statement is a classic way to
    // smuggle a write past a parser that only reads the first statement.
    if (statements.size() != 1) {
      errors.add("Only a single SQL statement is allowed");
      return new ValidationResult(false, errors);
    }

    // Must be a single SELECT statement
    Statement stmt = statements.get(0);
    if (!(stmt instanceof Select select)) {
      errors.add("Only SELECT statements are allowed");
      return new ValidationResult(false, errors);
    }

    // Resolve the statement into leaf PlainSelects: a simple select is one
    // leaf; UNION/INTERSECT/EXCEPT compounds contribute one leaf per
    // component; parentheses are peeled. Anything unresolvable is rejected
    // (fail closed) — e.g. an unknown body shape would otherwise crash later
    // stages with a ClassCastException.
    List<net.sf.jsqlparser.statement.select.PlainSelect> leaves = resolveLeaves(select);
    if (leaves == null || leaves.isEmpty()) {
      errors.add(
          "Unsupported SELECT shape — only simple or UNION SELECT queries are allowed");
      return new ValidationResult(false, errors);
    }

    // LIMIT enforcement: on the statement itself (covers trailing LIMIT after
    // a compound select) or on at least one SELECT component.
    if (select.getLimit() == null && leaves.stream().allMatch(l -> l.getLimit() == null)) {
      errors.add("SELECT must enforce a LIMIT clause");
    }

    // Collect all tables referenced across every SELECT component — including
    // tables inside FROM-side derived tables, which are part of the statement.
    Set<String> referencedTables = new HashSet<>();
    for (net.sf.jsqlparser.statement.select.PlainSelect leaf : leaves) {
      referencedTables.addAll(collectTables(leaf, errors));
    }

    // CTE aliases are temporary names defined by the query itself; they are
    // not schema tables and must not fail the allowlist check. (Their bodies
    // are write-checked in checkForWriteShapes.)
    if (select.getWithItemsList() != null) {
      for (var item : select.getWithItemsList()) {
        if (item != null && item.getAliasName() != null) {
          referencedTables.remove(item.getAliasName().toLowerCase(Locale.ROOT));
        }
      }
    }

    // Validate tables against schema
    if (snapshot != null && snapshot.tables() != null) {
      Set<String> knownTables = new HashSet<>();
      for (var t : snapshot.tables()) {
        knownTables.add(t.name().toLowerCase(Locale.ROOT));
      }
      for (String t : referencedTables) {
        if (!knownTables.contains(t.toLowerCase(Locale.ROOT))) {
          errors.add("Table not in schema: " + t);
        }
      }
    }

    // Collect and validate columns against schema and visibility rules
    Set<String> referencedColumns = new HashSet<>();
    for (net.sf.jsqlparser.statement.select.PlainSelect leaf : leaves) {
      referencedColumns.addAll(collectColumns(leaf));
    }
    if (snapshot != null && snapshot.tables() != null) {
      Set<String> knownColumns = new HashSet<>();
      Set<String> hiddenColumns = new HashSet<>();
      for (var t : snapshot.tables()) {
        for (var c : t.columns()) {
          knownColumns.add(c.name().toLowerCase(Locale.ROOT));
          if (c.hidden()) {
            hiddenColumns.add(c.name().toLowerCase(Locale.ROOT));
          }
        }
      }
      for (String c : referencedColumns) {
        String lc = c.toLowerCase(Locale.ROOT);
        if (!knownColumns.contains(lc)) {
          errors.add("Column not in schema: " + c);
        }
        if (hiddenColumns.contains(lc)) {
          errors.add("Hidden column referenced: " + c);
        }
      }
    }

    // Dangerous functions are scanned across the whole statement (CTEs,
    // subqueries, CASE/CAST, HAVING, ...) and again textually for clauses the
    // AST visitor does not traverse (ORDER BY).
    checkForDangerousFunctions(select, errors);
    checkForDangerousFunctionsInText(sql, errors);

    // The pipeline is strictly read-only: reject write-shaped SELECTs that a
    // plain "instanceof Select" check would let through.
    checkForWriteShapes(select, sql, errors);

    // Check for cross joins without conditions in every component
    for (net.sf.jsqlparser.statement.select.PlainSelect leaf : leaves) {
      checkForCrossJoins(leaf, errors);
    }

    return new ValidationResult(errors.isEmpty(), errors);
  }

  /**
   * Resolves a parsed SELECT into the set of leaf {@link PlainSelect}s it
   * contains. Returns {@code null} when any part cannot be resolved — callers
   * reject that shape (fail closed).
   */
  private List<net.sf.jsqlparser.statement.select.PlainSelect> resolveLeaves(
      net.sf.jsqlparser.statement.select.Select select) {
    return resolveLeaves(select, 0);
  }

  private List<net.sf.jsqlparser.statement.select.PlainSelect> resolveLeaves(
      net.sf.jsqlparser.statement.select.Select select, int depth) {
    // Depth guard against pathological nesting
    if (select == null || depth > 16) {
      return null;
    }
    if (select instanceof net.sf.jsqlparser.statement.select.PlainSelect ps) {
      return List.of(ps);
    }
    if (select instanceof net.sf.jsqlparser.statement.select.SetOperationList sop) {
      var components = sop.getSelects();
      if (components == null || components.isEmpty()) {
        return null;
      }
      List<net.sf.jsqlparser.statement.select.PlainSelect> leaves = new ArrayList<>();
      for (var component : components) {
        List<net.sf.jsqlparser.statement.select.PlainSelect> sub = resolveLeaves(component, depth + 1);
        if (sub == null) {
          return null;
        }
        leaves.addAll(sub);
      }
      return leaves;
    }
    if (select instanceof net.sf.jsqlparser.statement.select.ParenthesedSelect paren) {
      try {
        net.sf.jsqlparser.statement.select.Select inner = paren.getSelect();
        if (inner == null || inner == select) {
          return null;
        }
        return resolveLeaves(inner, depth + 1);
      } catch (Exception e) {
        return null;
      }
    }
    return null;
  }

  private Set<String> collectTables(net.sf.jsqlparser.statement.select.PlainSelect ps,
      List<String> errors) {
    return collectTablesInSelect(ps, errors, 0);
  }

  /**
   * Collects table names for the allowlist check, recursing through FROM-side
   * derived tables ({@code FROM (SELECT ...) q}) so their inner tables are
   * validated too. Unknown FROM shapes are rejected instead of assumed — a
   * cast-based shortcut here once crashed the whole job.
   */
  private Set<String> collectTablesInSelect(
      net.sf.jsqlparser.statement.select.PlainSelect ps, List<String> errors, int depth) {
    Set<String> tables = new HashSet<>();
    if (ps == null) return tables;
    if (depth > MAX_SUBQUERY_DEPTH) {
      errors.add("Query nesting too deep");
      return tables;
    }

    tablesInFromItem(ps.getFromItem(), tables, errors, depth);
    var joins = ps.getJoins();
    if (joins != null) {
      for (var join : joins) {
        if (join != null && join.getRightItem() != null) {
          tablesInFromItem(join.getRightItem(), tables, errors, depth);
        }
      }
    }
    return tables;
  }

  /** Adds the tables reachable through one FROM/JOIN item; unknown shapes fail closed. */
  private void tablesInFromItem(net.sf.jsqlparser.statement.select.FromItem item,
      Set<String> tables, List<String> errors, int depth) {
    if (item == null) {
      return;
    }
    if (depth > MAX_SUBQUERY_DEPTH) {
      errors.add("Query nesting too deep");
      return;
    }
    if (item instanceof net.sf.jsqlparser.schema.Table t) {
      if (t.getName() != null) {
        tables.add(t.getName());
      }
      return;
    }
    if (item instanceof ParenthesedFromItem paren) {
      // Parenthesized join tree: FROM (a JOIN b ON ...). Walk its left item
      // and every join's right item, since JSqlParser keeps these nested
      // rather than flattening them into the enclosing PlainSelect.
      tablesInFromItem(paren.getFromItem(), tables, errors, depth + 1);
      var nestedJoins = paren.getJoins();
      if (nestedJoins != null) {
        for (var join : nestedJoins) {
          if (join != null && join.getRightItem() != null) {
            tablesInFromItem(join.getRightItem(), tables, errors, depth + 1);
          }
        }
      }
      return;
    }
    if (item instanceof net.sf.jsqlparser.statement.select.ParenthesedSelect paren) {
      try {
        net.sf.jsqlparser.statement.select.Select inner = paren.getSelect();
        if (inner == null || inner == (net.sf.jsqlparser.statement.select.Select) paren) {
          errors.add("Unsupported FROM clause shape");
          return;
        }
        var innerLeaves = resolveLeaves(inner, depth + 1);
        if (innerLeaves == null) {
          errors.add("Unsupported FROM clause shape");
          return;
        }
        for (var leaf : innerLeaves) {
          tables.addAll(collectTablesInSelect(leaf, errors, depth + 1));
        }
      } catch (Exception e) {
        errors.add("Unsupported FROM clause shape");
      }
      return;
    }
    // Table functions, unnests, row constructors, anything unrecognized.
    errors.add("Unsupported FROM clause shape: " + item.getClass().getSimpleName());
  }

  private Set<String> collectColumns(net.sf.jsqlparser.statement.select.PlainSelect ps) {
    Set<String> columns = new HashSet<>();
    collectColumnsInSelect(ps, columns, 0);
    return columns;
  }

  /** Column collection recursing into FROM-side derived tables (hidden-column gate). */
  private void collectColumnsInSelect(net.sf.jsqlparser.statement.select.PlainSelect ps,
      Set<String> columns, int depth) {
    if (ps == null) return;

    for (var item : ps.getSelectItems()) {
      if (item != null) {
        extractColumnsFromExpression(item.getExpression(), columns);
      }
    }
    if (ps.getWhere() != null) {
      extractColumnsFromExpression(ps.getWhere(), columns);
    }
    extractJoinColumns(ps.getJoins(), columns);
    collectParenthesedJoinColumns(ps.getFromItem(), columns, depth);

    // Derived tables in FROM/JOIN bring their own column references.
    forEachFromSubquery(ps, depth, inner -> collectColumnsInSelect(inner, columns, depth + 1));
  }

  /** Columns referenced by ON conditions, including joins nested in parentheses. */
  private void extractJoinColumns(List<Join> joins, Set<String> columns) {
    if (joins == null) return;
    for (var join : joins) {
      try {
        if (join != null && join.getOnExpression() != null) {
          extractColumnsFromExpression(join.getOnExpression(), columns);
        }
      } catch (Exception e) {
        // Skip joins that can't be introspected
      }
    }
  }

  private void collectParenthesedJoinColumns(FromItem item, Set<String> columns, int depth) {
    if (!(item instanceof ParenthesedFromItem paren) || depth > MAX_SUBQUERY_DEPTH) {
      return;
    }
    extractJoinColumns(paren.getJoins(), columns);
    collectParenthesedJoinColumns(paren.getFromItem(), columns, depth + 1);
    var nestedJoins = paren.getJoins();
    if (nestedJoins != null) {
      for (var join : nestedJoins) {
        if (join != null) {
          collectParenthesedJoinColumns(join.getRightItem(), columns, depth + 1);
        }
      }
    }
  }

  /** From-items of this select that may carry derived tables (FROM item + JOIN rights). */
  private List<net.sf.jsqlparser.statement.select.FromItem> fromItemsOf(
      net.sf.jsqlparser.statement.select.PlainSelect ps) {
    List<net.sf.jsqlparser.statement.select.FromItem> items = new ArrayList<>();
    items.add(ps.getFromItem());
    var joins = ps.getJoins();
    if (joins != null) {
      for (var join : joins) {
        if (join != null && join.getRightItem() != null) {
          items.add(join.getRightItem());
        }
      }
    }
    return items;
  }

  /**
   * Runs an action on every PlainSelect reachable through FROM/JOIN derived
   * tables, one nesting level down. Unresolvable shapes contribute nothing —
   * the table collector reports them.
   */
  private void forEachFromSubquery(net.sf.jsqlparser.statement.select.PlainSelect ps,
      int depth,
      java.util.function.Consumer<net.sf.jsqlparser.statement.select.PlainSelect> action) {
    for (FromItem item : fromItemsOf(ps)) {
      visitFromSubqueries(item, depth, action);
    }
  }

  private void visitFromSubqueries(FromItem item, int depth,
      java.util.function.Consumer<net.sf.jsqlparser.statement.select.PlainSelect> action) {
    if (item == null || depth > MAX_SUBQUERY_DEPTH) {
      return;
    }
    if (item instanceof ParenthesedFromItem paren) {
      // Parenthesized join tree: recurse into both sides so derived tables
      // nested inside FROM (a JOIN (SELECT ...) b ON ...) are not skipped.
      visitFromSubqueries(paren.getFromItem(), depth + 1, action);
      var nestedJoins = paren.getJoins();
      if (nestedJoins != null) {
        for (var join : nestedJoins) {
          if (join != null) {
            visitFromSubqueries(join.getRightItem(), depth + 1, action);
          }
        }
      }
      return;
    }
    if (!(item instanceof net.sf.jsqlparser.statement.select.ParenthesedSelect paren)) {
      return;
    }
    try {
      net.sf.jsqlparser.statement.select.Select inner = paren.getSelect();
      if (inner == null || inner == (net.sf.jsqlparser.statement.select.Select) paren) {
        return;
      }
      var innerLeaves = resolveLeaves(inner, depth + 1);
      if (innerLeaves == null) {
        return;
      }
      for (var leaf : innerLeaves) {
        action.accept(leaf);
        forEachFromSubquery(leaf, depth + 1, action);
      }
    } catch (Exception e) {
      // Unresolvable nested shapes are reported by the table collector.
    }
  }

  private void extractColumnsFromExpression(net.sf.jsqlparser.expression.Expression expr,
      Set<String> columns) {
    if (expr == null) return;
    if (expr instanceof net.sf.jsqlparser.schema.Column col) {
      columns.add(col.getColumnName());
    } else if (expr instanceof net.sf.jsqlparser.expression.BinaryExpression be) {
      extractColumnsFromExpression(be.getLeftExpression(), columns);
      extractColumnsFromExpression(be.getRightExpression(), columns);
    } else if (expr instanceof net.sf.jsqlparser.expression.Function func) {
      if (func.getParameters() != null) {
        for (var arg : func.getParameters().getExpressions()) {
          extractColumnsFromExpression(arg, columns);
        }
      }
    } else if (expr instanceof net.sf.jsqlparser.expression.Parenthesis p) {
      extractColumnsFromExpression(p.getExpression(), columns);
    }
    // Literals, placeholders, and other expression types are ignored for column extraction
  }

  /**
   * AST function scan over the whole statement. TablesNamesFinder traverses
   * CTEs, derived tables, WHERE/HAVING, CASE/CAST and nested subqueries, which
   * the old hand-written walker did not. ORDER BY is covered by the text scan
   * below because the finder does not descend into it.
   */
  private void checkForDangerousFunctions(Select select, List<String> errors) {
    DangerousFunctionFinder finder = new DangerousFunctionFinder();
    try {
      finder.getTables((Statement) select);
    } catch (Exception e) {
      errors.add("Dangerous function scan failed: " + firstLine(e.getMessage()));
      return;
    }
    for (String hit : finder.hits) {
      errors.add("Dangerous function not allowed: " + hit);
    }
  }

  /**
   * Text fallback for clauses the AST visitor skips and for comment-obfuscated
   * calls. Scanning both the raw and comment-stripped text means a function
   * hidden behind a comment marker in a string literal is still caught.
   */
  private static void checkForDangerousFunctionsInText(String sql, List<String> errors) {
    Set<String> hits = new HashSet<>();
    collectDangerousFunctionHits(sql, hits);
    collectDangerousFunctionHits(stripComments(sql), hits);
    for (String hit : hits) {
      errors.add("Dangerous function not allowed: " + hit);
    }
  }

  private static void collectDangerousFunctionHits(String sql, Set<String> hits) {
    Matcher matcher = DANGEROUS_FUNCTION_CALL.matcher(sql);
    while (matcher.find()) {
      hits.add(matcher.group(1));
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

  private static String lastIdentifier(String name) {
    String last = name.substring(name.lastIndexOf('.') + 1);
    last = last.replace("\"", "").replace("`", "").trim();
    return last.toLowerCase(Locale.ROOT);
  }

  private static String firstLine(String message) {
    if (message == null || message.isBlank()) {
      return "parse error";
    }
    String flat = message.replaceAll("\\s+", " ").trim();
    return flat.length() > 200 ? flat.substring(0, 200) + "..." : flat;
  }

  private static final class DangerousFunctionFinder extends TablesNamesFinder<Void> {
    private final Set<String> hits = new LinkedHashSet<>();

    @Override
    public <S> Void visit(Function function, S context) {
      String name = function.getName();
      if (name != null && DANGEROUS_FUNCTIONS.contains(lastIdentifier(name))) {
        hits.add(name);
      }
      return super.visit(function, context);
    }
  }

  private void checkForCrossJoins(
      net.sf.jsqlparser.statement.select.PlainSelect ps, List<String> errors) {
    if (ps == null) return;
    checkJoinsForCross(ps.getJoins(), errors);
    checkParenthesedJoinsForCross(ps.getFromItem(), errors, 0);
  }

  private void checkJoinsForCross(List<Join> joins, List<String> errors) {
    if (joins == null) return;
    for (var join : joins) {
      try {
        if (join != null && join.isCross() && join.getOnExpression() == null) {
          errors.add("Unconstrained cross join not allowed");
        }
      } catch (Exception e) {
        // JSqlParser may not fully support CROSS JOIN introspection
        errors.add("Cross join detected");
      }
    }
  }

  private void checkParenthesedJoinsForCross(FromItem item, List<String> errors, int depth) {
    if (!(item instanceof ParenthesedFromItem paren) || depth > MAX_SUBQUERY_DEPTH) {
      return;
    }
    checkJoinsForCross(paren.getJoins(), errors);
    checkParenthesedJoinsForCross(paren.getFromItem(), errors, depth + 1);
    var nestedJoins = paren.getJoins();
    if (nestedJoins != null) {
      for (var join : nestedJoins) {
        if (join != null) {
          checkParenthesedJoinsForCross(join.getRightItem(), errors, depth + 1);
        }
      }
    }
  }

  /**
   * Text-level patterns that move or lock data while still parsing as a
   * SELECT. Kept as strings (not structural checks) because the shapes vary
   * per engine — false positives fail a query closed, which is the safe
   * direction.
   */
  private static final Pattern WRITE_SHAPE = Pattern.compile(
      "\\bINTO\\s+(OUTFILE|DUMPFILE)\\b"           // MySQL: write server-side files
          + "|\\bINTO\\s+@"                        // MySQL: SELECT ... INTO @var
          + "|\\bFOR\\s+(NO\\s+KEY\\s+)?UPDATE\\b" // PostgreSQL locking reads
          + "|\\bFOR\\s+(KEY\\s+)?SHARE\\b"
          + "|\\bLOCK\\s+IN\\s+SHARE\\s+MODE\\b"); // MySQL locking read

  private void checkForWriteShapes(Select select, String sql, List<String> errors) {
    WriteShapeFinder finder = new WriteShapeFinder();
    try {
      finder.getTables((Statement) select);
    } catch (Exception e) {
      errors.add("Write-shape scan failed: " + firstLine(e.getMessage()));
    }
    errors.addAll(finder.violations);

    String upper = sql.toUpperCase(Locale.ROOT);
    if (WRITE_SHAPE.matcher(upper).find()) {
      errors.add("Write-shaped SELECT (INTO OUTFILE/DUMPFILE/@var or FOR UPDATE/SHARE) not allowed");
    }
  }

  /**
   * Structural write-shape scan across every select reachable from the
   * statement. Catches SELECT INTO in any UNION component, locking reads in
   * nested subqueries, and data-modifying CTE bodies (PostgreSQL allows
   * WITH x AS (DELETE ... RETURNING *) SELECT ...).
   */
  private static final class WriteShapeFinder extends TablesNamesFinder<Void> {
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

    private void checkLocking(Select select) {
      if (select.getForMode() != null || select.getForClause() != null
          || select.getForUpdateTable() != null) {
        violations.add("Locking read (FOR UPDATE/SHARE) is not allowed");
      }
    }
  }
}
