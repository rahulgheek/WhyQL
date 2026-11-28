package com.whyql.whyql.schema.service;

import java.sql.Connection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.sql.DataSource;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.whyql.whyql.datasource.service.DataSourceErrorCode;
import com.whyql.whyql.datasource.service.DataSourceException;
import com.whyql.whyql.schema.parse.SqlSchemaParser;

import net.sf.jsqlparser.schema.Table;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.create.index.CreateIndex;
import net.sf.jsqlparser.statement.create.table.ColumnDefinition;
import net.sf.jsqlparser.statement.create.table.CreateTable;
import net.sf.jsqlparser.statement.create.table.ForeignKeyIndex;
import net.sf.jsqlparser.statement.create.table.Index;
import net.sf.jsqlparser.statement.insert.Insert;
import net.sf.jsqlparser.statement.select.Values;
import net.sf.jsqlparser.util.TablesNamesFinder;

/**
 * Loads a SQL file (DDL + optional seed INSERTs) into an isolated sandbox schema
 * inside the app database. Only CREATE TABLE, CREATE INDEX and INSERT statements
 * run; anything else (drops, grants, COPY, functions, transaction control)
 * rejects the whole file before anything executes.
 *
 * <p>The sandbox is a write path, so every target is checked to be unqualified:
 * a schema- or database-qualified CREATE TABLE, CREATE INDEX, INSERT or
 * FOREIGN KEY would escape the generated schema and touch application data.
 * CTAS, LIKE, INSERT ... SELECT, WITH clauses, temporary/foreign tables and
 * side-effecting functions are rejected for the same reason. The script runs in
 * one transaction with a generated schema name and a statement timeout, so a
 * failure leaves no residue.
 */
@Service
public class SandboxService {

  private static final int STATEMENT_TIMEOUT_SECONDS = 30;

  /**
   * Functions that write outside the sandbox, read server files or change
   * shared server state. A sandbox DDL script should never need them; the text
   * check is intentionally fail-closed.
   */
  private static final Pattern DANGEROUS_FUNCTION = Pattern.compile(
      "(?i)(?<![a-z0-9_$])"
          + "(?:[\\\"`]?[a-z_][a-z0-9_$]*[\\\"`]?\\s*\\.\\s*)*"
          + "[\\\"`]?(nextval|setval|pg_read_file|pg_read_binary_file|pg_stat_file"
          + "|pg_ls_dir|pg_write_file|pg_write_binary_file|lo_import|lo_export"
          + "|lo_create|lo_unlink|dblink|dblink_exec|pg_sleep|set_config"
          + "|pg_terminate_backend|pg_cancel_backend|pg_reload_conf)"
          + "[\\\"`]?\\s*\\(");

  private static final Pattern BLOCK_COMMENT = Pattern.compile("(?s)/\\*.*?\\*/");
  private static final Pattern LINE_COMMENT = Pattern.compile("--[^\\r\\n]*");

  private final SqlSchemaParser sqlParser;
  private final DataSource appDataSource;

  public SandboxService(SqlSchemaParser sqlParser, DataSource appDataSource) {
    this.sqlParser = sqlParser;
    this.appDataSource = appDataSource;
  }

  /** Loads the file, returns the generated sandbox schema name. */
  @Transactional
  public String load(String sql) {
    List<Statement> statements = sqlParser.split(sql);
    if (statements.isEmpty()) {
      throw new DataSourceException(DataSourceErrorCode.INVALID_SCHEMA_FILE, "SQL file is empty");
    }
    for (Statement statement : statements) {
      validateStatement(statement);
    }
    String schema = "sandbox_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    try (Connection connection = appDataSource.getConnection()) {
      connection.setAutoCommit(false);
      try {
        try (java.sql.Statement setup = connection.createStatement()) {
          setup.setQueryTimeout(STATEMENT_TIMEOUT_SECONDS);
          // Server-side cap in addition to the JDBC timeout: the app database is
          // PostgreSQL, and SET LOCAL applies for the life of this transaction.
          setup.execute("SET LOCAL statement_timeout = " + (STATEMENT_TIMEOUT_SECONDS * 1000));
          setup.execute("CREATE SCHEMA " + quoteIdent(schema));
          setup.execute("SET LOCAL search_path TO " + quoteIdent(schema));
        }
        try (java.sql.Statement batch = connection.createStatement()) {
          batch.setQueryTimeout(STATEMENT_TIMEOUT_SECONDS);
          for (Statement statement : statements) {
            batch.execute(statement.toString());
          }
        }
        connection.commit();
        return schema;
      } catch (Exception e) {
        rollbackQuietly(connection);
        throw e;
      }
    } catch (DataSourceException e) {
      throw e;
    } catch (Exception e) {
      throw new DataSourceException(DataSourceErrorCode.INVALID_SCHEMA_FILE,
          "sandbox loading failed: " + e.getMessage(), e);
    }
  }

  /** Drops a sandbox schema on data-source deletion (best effort). */
  public void drop(String sandboxSchema) {
    if (sandboxSchema == null || !sandboxSchema.matches("sandbox_[0-9a-f]{12}")) {
      return;
    }
    try (Connection connection = appDataSource.getConnection();
        java.sql.Statement statement = connection.createStatement()) {
      statement.setQueryTimeout(STATEMENT_TIMEOUT_SECONDS);
      statement.execute("DROP SCHEMA IF EXISTS " + quoteIdent(sandboxSchema) + " CASCADE");
    } catch (Exception e) {
      throw new DataSourceException(DataSourceErrorCode.EXECUTION_FAILED,
          "could not drop sandbox schema", e);
    }
  }

  private static void validateStatement(Statement statement) {
    if (statement instanceof CreateTable createTable) {
      validateCreateTable(createTable);
    } else if (statement instanceof CreateIndex createIndex) {
      validateCreateIndex(createIndex);
    } else if (statement instanceof Insert insert) {
      validateInsert(insert);
    } else {
      throw reject("sandbox loading allows only CREATE TABLE, CREATE INDEX and INSERT; found: "
          + statement.getClass().getSimpleName());
    }
    rejectDangerousFunctions(statement);
  }

  private static void validateCreateTable(CreateTable createTable) {
    requireLocalTable(createTable.getTable(), "CREATE TABLE");
    if (createTable.getSelect() != null) {
      throw reject("CREATE TABLE ... AS SELECT is not allowed in a sandbox");
    }
    if (createTable.getLikeTable() != null) {
      throw reject("CREATE TABLE ... LIKE is not allowed in a sandbox");
    }
    List<String> createOptions = createTable.getCreateOptionsStrings();
    if (createOptions != null) {
      for (String option : createOptions) {
        String normalized = option == null ? "" : option.trim().toUpperCase(Locale.ROOT);
        if (normalized.equals("TEMP") || normalized.equals("TEMPORARY")
            || normalized.equals("FOREIGN") || normalized.equals("GLOBAL")
            || normalized.equals("LOCAL")) {
          throw reject("CREATE " + normalized + " TABLE is not allowed in a sandbox");
        }
      }
    }
    if (createTable.getIndexes() != null) {
      for (Index index : createTable.getIndexes()) {
        validateIndex(index);
      }
    }
    if (createTable.getColumnDefinitions() != null) {
      for (ColumnDefinition definition : createTable.getColumnDefinitions()) {
        validateColumnSpecs(definition);
      }
    }
  }

  private static void validateCreateIndex(CreateIndex createIndex) {
    requireLocalTable(createIndex.getTable(), "CREATE INDEX");
    Index index = createIndex.getIndex();
    if (index == null) {
      throw reject("CREATE INDEX is missing an index name");
    }
    requireLocalIndexName(index);
  }

  private static void validateInsert(Insert insert) {
    requireLocalTable(insert.getTable(), "INSERT");
    if (insert.getWithItemsList() != null && !insert.getWithItemsList().isEmpty()) {
      throw reject("WITH clauses are not allowed in sandbox seed inserts");
    }
    if (insert.getSelect() == null) {
      if (!insert.isOnlyDefaultValues()) {
        throw reject("only INSERT ... VALUES ... is allowed in a sandbox");
      }
    } else if (!(insert.getSelect() instanceof Values)) {
      throw reject("INSERT ... SELECT is not allowed in a sandbox");
    }
    rejectReadsOutsideTarget(insert);
  }

  private static void validateIndex(Index index) {
    if (index == null) {
      return;
    }
    requireLocalIndexName(index);
    if (index instanceof ForeignKeyIndex foreignKey) {
      requireLocalTable(foreignKey.getTable(), "FOREIGN KEY REFERENCES");
    }
  }

  private static void validateColumnSpecs(ColumnDefinition definition) {
    List<String> specs = definition.getColumnSpecs();
    if (specs == null) {
      return;
    }
    for (int i = 0; i < specs.size(); i++) {
      if (specs.get(i) == null || !specs.get(i).equalsIgnoreCase("REFERENCES")
          || i + 1 >= specs.size()) {
        continue;
      }
      String target = specs.get(i + 1);
      if (target != null && target.indexOf('.') >= 0) {
        throw reject("schema-qualified REFERENCES targets are not allowed in a sandbox: "
            + target);
      }
    }
  }

  /**
   * Seed inserts may only read their own target table. This catches scalar
   * subqueries such as {@code VALUES ((SELECT ... FROM public.users))}, which
   * are still a form of INSERT ... SELECT.
   */
  private static void rejectReadsOutsideTarget(Insert insert) {
    final Set<String> tables;
    try {
      tables = new TablesNamesFinder<Void>().getTables(insert);
    } catch (Exception e) {
      throw reject("could not inspect sandbox INSERT: " + firstLine(e.getMessage()));
    }
    String target = normalizeIdentifier(insert.getTable().getName());
    for (String table : tables) {
      if (!normalizeIdentifier(table).equals(target)) {
        throw reject("sandbox seed INSERT may only read from its target table; found: " + table);
      }
    }
  }

  private static void requireLocalTable(Table table, String clause) {
    if (table == null) {
      throw reject(clause + " target is missing");
    }
    if (!isBlank(table.getSchemaName()) || !isBlank(table.getDatabaseName())) {
      throw reject(clause + " target must be unqualified inside the sandbox: "
          + table.getFullyQualifiedName());
    }
  }

  private static void requireLocalIndexName(Index index) {
    if (index.getName() == null) {
      return;
    }
    if (index.getNameParts() != null && index.getNameParts().size() > 1) {
      throw reject("schema-qualified index names are not allowed in a sandbox: " + index.getName());
    }
  }

  private static void rejectDangerousFunctions(Statement statement) {
    String sql = statement.toString();
    Set<String> hits = new LinkedHashSet<>();
    collectDangerousFunctions(sql, hits);
    collectDangerousFunctions(stripComments(sql), hits);
    if (!hits.isEmpty()) {
      throw reject("dangerous function not allowed in sandbox SQL: " + String.join(", ", hits));
    }
  }

  private static void collectDangerousFunctions(String sql, Set<String> hits) {
    Matcher matcher = DANGEROUS_FUNCTION.matcher(sql);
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

  private static void rollbackQuietly(Connection connection) {
    try {
      if (!connection.getAutoCommit()) {
        connection.rollback();
      }
    } catch (Exception ignored) {
      // The connection is closed next; the failed transaction cannot commit.
    }
  }

  private static String normalizeIdentifier(String name) {
    if (name == null) {
      return "";
    }
    String normalized = name.trim();
    if (normalized.length() >= 2
        && ((normalized.startsWith("\"") && normalized.endsWith("\""))
            || (normalized.startsWith("`") && normalized.endsWith("`")))) {
      normalized = normalized.substring(1, normalized.length() - 1);
    }
    return normalized.toLowerCase(Locale.ROOT);
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }

  private static String firstLine(String message) {
    if (message == null || message.isBlank()) {
      return "inspection error";
    }
    String flat = message.replaceAll("\\s+", " ").trim();
    return flat.length() > 200 ? flat.substring(0, 200) + "..." : flat;
  }

  private static DataSourceException reject(String message) {
    return new DataSourceException(DataSourceErrorCode.INVALID_SCHEMA_FILE, message);
  }

  private static String quoteIdent(String identifier) {
    return "\"" + identifier.replace("\"", "\"\"") + "\"";
  }
}
