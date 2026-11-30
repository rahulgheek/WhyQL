# WhyQL

### Ask your data why.

**An AI-native analytics platform: product case study, architecture deep dive, and business analysis.**

> Most text-to-SQL demos end when the model produces a query. WhyQL begins there.

| | |
|---|---|
| **Category** | AI-native self-service analytics / conversational BI |
| **Users** | Founders, operators, product managers, finance and RevOps teams, analysts, developers |
| **Inputs** | A live PostgreSQL or MySQL database, or a schema snapshot from SQL, Prisma, Liquibase, JPA entities, a zip, or GitHub |
| **Outputs** | Tables and charts from validated read-only SQL, multi-section answers, grounded narrative explanations, and — for data queries — a persisted query plan for audit |
| **Core bet** | In analytics, trust matters more than generation. The hard problem is not writing SQL; it is making an unreliable model safe, explainable, and useful against a real database |
| **Stack** | Java 21, Spring Boot 4, Spring Modulith, Spring AI, Kafka, PostgreSQL + pgvector, Redis-compatible Cacheify, Next.js 16, React 19, Apollo, ECharts |
| **Scope of build** | 192 backend Java files (~10.6k lines), 24 frontend TypeScript files (~7.1k lines), 15 backend modules (12 substantive modules plus 3 thin or reserved seams) and the GraphQL API module, 12 Flyway migrations, 5 pipeline topics with symmetric DLQs, 50 backend test classes and 286 backend test methods |
| **Status** | Working full-stack system, built end to end. Production-hardening items are called out honestly at the end rather than hidden |

---

## Contents

1. [Executive summary](#executive-summary)
2. [The product in one page](#1-the-product-in-one-page)
3. [What the platform actually does](#2-what-the-platform-actually-does)
4. [The mental model](#3-the-mental-model)
5. [Architecture](#4-architecture)
6. [How the core engine works](#5-how-the-core-engine-works)
7. [Trust and security model](#6-trust-and-security-model)
8. [Technology choices and why](#7-technology-choices-and-why)
9. [Difficult problems and how they were solved](#8-difficult-problems-and-how-they-were-solved)
10. [System design point of view](#9-system-design-point-of-view)
11. [Business point of view](#10-business-point-of-view)
12. [Portfolio summary](#11-portfolio-summary)
13. [Honest limitations and roadmap](#12-honest-limitations-and-roadmap)
14. [Appendices](#appendix-a-key-files)

---

## Executive summary

WhyQL is a read-only, AI-native analytics workspace. A user connects a PostgreSQL or MySQL database, asks a question in plain English, and receives a real answer from their own data: the rows that answer it, rendered as a table or chart, and — for "why" or "how" questions — a short explanation grounded only in the returned evidence. For data-query answers, the validated query plan is persisted with the job.

It is not a chatbot with database credentials, and it is not a dashboard builder with a natural-language box bolted on. It is a complete question-to-evidence pipeline:

1. **Understand the intent.** A schema-metadata fast path answers questions about the schema itself, then a small LLM call routes everything else to one of three paths: answer from general knowledge, query the data, or query the data and then explain it.
2. **Ground the model.** The prompt contains the schema snapshot (with hidden columns marked), dialect rules, the top retrieved schema notes, and validated past question-to-SQL pairs. Result rows never enter the generation prompt.
3. **Constrain the output.** The model returns a structured `QueryPlan`, not free-form SQL. The plan carries the primary query, up to three extra views, assumptions, and clarifying questions.
4. **Verify before execution.** A JSqlParser-based gate rejects anything that is not a single read-only `SELECT` against allowlisted tables and columns, with a `LIMIT`, no dangerous functions, no unconstrained cross joins, and no write-shaped tricks.
5. **Execute safely.** A dialect-aware JDBC adapter re-checks the plan with a schema-free read-only guard, starts an engine-enforced read-only transaction, enforces a 30-second statement timeout and a 1,000-row hard cap, strips hidden columns, normalizes driver-specific types, and always rolls back.
6. **Shape the answer.** Results are returned as sections. Tables above 200 rows are withheld in favor of an exact count, so the user gets an answer rather than a download.
7. **Explain when asked.** For explanatory questions, a narrator receives at most 40 rows, 120 characters per cell, and is instructed to say plainly when the data does not determine a cause.
8. **Keep the work.** Answers can be pinned to a dashboard, organized into chat sessions, or pinned as widgets on a board that can mix manual tables, SQL, and natural-language questions.

The platform is built as a **modular monolith with an event-driven spine**. Spring Modulith enforces 15 module boundaries; Kafka carries the four-stage query pipeline so no HTTP thread ever waits on an LLM; PostgreSQL is the durable source of truth for jobs, results, credentials, schemas, chats, boards, and dashboard cards; pgvector stores schema memory and validated exemplars.

The result is a system that behaves less like a chatbot and more like a **compiler with a human in the loop**: natural language goes in, an intermediate representation comes out, static analysis checks it, a runtime executes it with limits, and the system explains what happened.

---

## 1. The product in one page

### The scene

It is Monday morning. An operations lead notices that orders fell in the third quarter but recovered in August. The company has a PostgreSQL database, a BI tool with forty dashboards, and no dedicated data analyst. The question is not on any dashboard because nobody predicted it.

She opens WhyQL, selects the production read replica, and asks:

> "Why did orders drop in Q3 but not in August?"

WhyQL does not return a chart and hope she interprets it. It returns:

- a section showing monthly order counts and revenue,
- a section comparing August against the rest of Q3,
- a section showing the share of orders by channel and status,
- and a narrative that says what the evidence supports and what it does not.

She pins the answer to a board, keeps it for the next team review, and moves on. The entire interaction takes minutes, not a ticket cycle.

That is the product.

### The gap WhyQL closes

Most analytics tools assume the question is already known. Dashboards are answers to yesterday's questions. The long tail of operational questions — the ones that start with "why", "which", "what changed", "who is affected" — falls into one of three bad options:

| Option | What happens | Why it fails |
|---|---|---|
| **Build another dashboard** | A data team spends days on a view that may be used twice | Too slow and too expensive for long-tail questions |
| **Ask an analyst** | The request enters a queue | Days of latency; analysts spend their time translating, not analyzing |
| **Paste the schema into a general LLM** | The model writes plausible SQL | No execution, no validation, no live schema, no security, no persistence, no accountability |

WhyQL is designed for the space between the dashboard and the analyst queue: questions that are too specific for a dashboard and too valuable to wait a week for.

### What "why" actually means

SQL can prove *what* happened. It cannot, by itself, explain *why*. A naive system asks the model to "explain why sales dropped" and gets a fluent story that may have nothing to do with the data.

WhyQL separates the two jobs:

- **The database supplies evidence.** The model is instructed to write SQL that selects the rows and columns that make the situation visible: missing joins, nulls, date mismatches, channel splits, status distributions.
- **The narrator supplies an interpretation.** It receives only the executed result rows, with a strict row and cell budget, and is told that the rows are the only evidence allowed. If the data does not determine a cause, it must say so.

This is the product's central insight: **an explanation is only trustworthy when it is downstream of evidence the user can inspect.**

### Four outcomes, one interface

Not every question deserves a database query. WhyQL routes each question before spending LLM or database work on it.

| Route | Example | What the user gets | Why it exists |
|---|---|---|---|
| **Schema answer** | "How many tables are in this schema?" | Instant answer from live schema introspection | No LLM, no generated SQL, no per-question model cost |
| **General answer** | "What is a foreign key?" | A concise answer that explicitly says it has no access to the data | Avoids pretending a database question was answered |
| **Data query** | "Active customers by plan" | Table or chart built from validated read-only SQL | The core path |
| **Query and explain** | "Why did orders drop in Q3?" | Evidence sections plus a grounded narrative | Separates evidence from interpretation |

The router is itself an LLM call, but its failure policy is deliberately boring: if the router is down or returns something unparseable, the question falls back to the normal data-query path. A router outage must never break the product.

---

## 2. What the platform actually does

### Capabilities

| Capability | What the user experiences | What happens underneath |
|---|---|---|
| **Connect a database** | Paste a JDBC URL, test the connection, save it | SSRF check, live connection test, AES-GCM-256 encryption of URL, username, and password, then a non-secret view is returned |
| **Ingest a schema without a database** | Upload SQL DDL, a Prisma schema, Liquibase XML, a zip of JPA entities, or point at a GitHub repo | Zip and path hardening, per-format parsers, merged snapshot, optional isolated sandbox schema for SQL uploads |
| **Ask a question** | Chat-style input with a live stage timeline | Job created, event published, LLM generation, validation, execution, analysis, completion |
| **See progress** | Stages light up: Generating, Validating, Executing, Analyzing | GraphQL WebSocket subscription streams every job transition |
| **Read the answer** | Primary result plus up to three named sections; table or chart | `ResultEnvelope` with size policy; ECharts auto-infers bar, line, or pie |
| **Understand the answer** | Sections, automatic charts, and a "why" narrative when relevant | `ResultEnvelope` with size policy; narrator grounded in rows; for data queries, the SQL plan is persisted for audit |
| **Ask for clarification** | The system asks a focused question instead of guessing | The model returns `clarifyingQuestions`; the job terminates as `NEEDS_CLARIFICATION` |
| **Save an answer** | Pin to dashboard | Idempotent card per user per job, with the result snapshot |
| **Organize conversations** | Threads, rename, delete, paged history | Durable chat sessions and messages; recording is best-effort and never fails a job |
| **Build a board** | Up to six widgets, each manual, SQL, or a natural-language question | Board service re-runs each widget on save and stores its result snapshot |
| **Control exposure** | Exclude columns from AI-generated SQL; reveal credentials only with the account password | Hidden columns rejected by the validator and stripped by the executor; reveal and update are password-gated and rate-limited |

### The product surfaces

| Route | Purpose | Notable implementation detail |
|---|---|---|
| `/` | Marketing landing page | Server-rendered, dark visual identity, live console and 3D pipeline scene, deliberate separation from the light application shell |
| `/ask` | The main workspace | Chat threads, live stage timeline, clarification view, multi-section results, chart controls, pinning |
| `/datasources` | Connect and inspect sources | Client-side URL pre-checks that mirror the backend, schema ingestion entry points |
| `/dashboard` | Pinned answers and chat history | Tabs for overview, chats, connections, and saved answers; credential reveal and rotation |
| `/builder` | Presentation boards | Six fixed slots, three widget modes, per-widget chart kind, re-run on save |
| `/login`, `/register` | Identity | Password login, OTP verification, OAuth buttons |
| `/auth/callback` | OAuth return target | Tokens arrive in the URL fragment, which browsers never send to servers |

### End-to-end journey

1. **Register.** Email and password; the account is `PENDING`.
2. **Verify.** A six-digit OTP is emailed; five attempts are allowed, the code lives five minutes, and resends are limited to three per hour per email and per IP.
3. **Connect.** Add a PostgreSQL or MySQL source. The backend validates the URL, blocks internal hosts in cloud mode, opens a live connection, and encrypts the credentials.
4. **Introspect.** The source's schema is read from the real catalog, filtered to tables the connecting principal can actually `SELECT`.
5. **Ask.** The question becomes a durable job with an owner, a data source, and an optional chat session.
6. **Generate.** The model receives schema context, dialect hints, retrieved notes, and validated exemplars — never result rows.
7. **Validate and execute.** Each section is parsed, checked, and run read-only with time and row limits.
8. **Analyze.** For why/how questions, the narrator reads the evidence and writes a constrained explanation.
9. **Complete.** The result envelope, plan, assumptions, and narrative are stored; the subscription emits the terminal state.
10. **Keep.** Pin the answer, keep the thread, or turn the question into a board widget.

---

## 3. The mental model

> **The model proposes. The system disposes.**

WhyQL is designed around a simple division of labor. The LLM is good at ambiguity, language, and SQL-shaped intent. It is bad at guarantees. So the system never asks it to be a database, a security boundary, or a source of truth. It asks it to produce a plan, then treats that plan as untrusted input.

Five invariants follow from that division.

### 1. Schema is context; rows are evidence

The generation prompt contains schema text: table names, columns, types, nullability, primary keys, foreign keys, and hidden flags. It does not contain result rows. This is both a security decision and a quality decision.

- **Security:** result rows can contain PII, secrets, or attacker-controlled text. Feeding them back into a prompt creates a prompt-injection channel and a data-leak channel.
- **Quality:** a model that sees sample rows starts reasoning from anecdotes. A model that sees only structure is forced to write a query that generalizes.

The schema itself is treated as untrusted data. The prompt explicitly says so.

### 2. The query plan is the contract

The model does not return raw SQL. It returns a `QueryPlan`:

```json
{
  "engine": "POSTGRES",
  "queryText": "SELECT ... LIMIT 200",
  "explanation": "Revenue is grouped by month and channel...",
  "assumptions": ["Revenue means the paid amount, not gross bookings"],
  "clarifyingQuestions": [],
  "sections": [
    { "title": "Monthly trend", "queryText": "SELECT ... LIMIT 200" }
  ]
}
```

This intermediate representation is the most important design decision in the system. It gives the platform:

- a **stable contract** to validate and persist,
- a place to carry **assumptions** and **clarifying questions**,
- a way to support **multi-section answers** without asking the model for one giant query,
- and a clean boundary for **repair**: blank primaries can be promoted, malformed sections can be dropped, duplicates can be removed.

The plan is the compiler IR. Everything downstream reads it; nothing downstream trusts it.

### 3. Validation is a gate, not a suggestion

The generated SQL is parsed into an AST and checked against a policy. A failure is a failure. The production pipeline does not quietly execute a suspicious query because the model seemed confident.

The validator checks:

- exactly one statement,
- `SELECT` only,
- resolvable `SELECT` shape (simple or compound; unknown shapes fail closed),
- a `LIMIT` on the statement or on at least one component (the executor's hard row cap remains the backstop),
- every referenced table exists in the schema snapshot,
- every referenced column exists and is not hidden,
- no dangerous functions (`pg_sleep`, file access, `COPY`, `INTO OUTFILE`, and similar) anywhere in the statement, including CTEs, derived tables and `ORDER BY`,
- no write-shaped `SELECT` constructs: `SELECT ... INTO`, data-modifying CTEs, and locking reads (`FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR KEY SHARE`, `LOCK IN SHARE MODE`),
- no unconstrained cross joins,
- bounded derived-table depth.

### 4. The job is the unit of work

A question is not an HTTP request. It is a **job** with a durable state machine:

```
QUEUED → GENERATING → VALIDATING → EXECUTING → ANALYZING → COMPLETED
                                   ↘ FAILED
              ↘ NEEDS_CLARIFICATION
```

The job row is the source of truth. Kafka carries the transitions; GraphQL subscriptions carry them to the browser; PostgreSQL remembers them if the browser, the WebSocket, or the whole backend restarts.

This is what allows the UI to show a live stage timeline instead of a spinner, and what allows a failed generation to be inspected later instead of vanishing into a log line.

### 5. Enrichment degrades; the answer survives

Several parts of the system are valuable but non-essential: RAG retrieval, schema indexing, chat recording, exemplar memorization, narrative analysis. Each is wrapped so that its failure is absorbed.

- If RAG retrieval fails, generation proceeds without retrieved context.
- If schema indexing fails, the ask still runs.
- If chat recording fails, the job still completes.
- If exemplar memorization fails, the answer is unaffected.
- If the narrator fails, the user gets the plain result table.

The inverse is also true: security and correctness checks do **not** degrade. Validation fails closed. Execution limits are not optional. This asymmetry is deliberate.

### The compiler analogy

```
Natural language
      │
      ▼
 Intent router ──────────────► general answer / schema answer
      │
      ▼
 Schema + RAG + exemplars
      │
      ▼
 LLM  ──►  QueryPlan (intermediate representation)
      │
      ▼
 Static analysis (JSqlParser + policy)
      │
      ▼
 Read-only runtime (JDBC, limits, normalization)
      │
      ▼
 ResultEnvelope (sections, sizes, counts)
      │
      ▼
 Optional narrator (grounded in rows)
      │
      ▼
 Answer + evidence (plan persisted for audit)
```

A compiler does not trust the source program; it parses it, checks it, and runs it in a defined environment. WhyQL applies the same posture to model output.

---

## 4. Architecture

### System context

```
┌─────────────────────────────────────────────────────────────────────┐
│                            Browser                                  │
│  Next.js 16 App Router · React 19 · Apollo Client · ECharts         │
│  HTTP GraphQL + graphql-transport-ws subscription                   │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ HTTPS / WSS
┌───────────────────────────────▼─────────────────────────────────────┐
│                     Spring Boot modular monolith                    │
│                                                                     │
│  api ──► pipeline ──► jobs ──► Kafka ──► pipeline consumers         │
│   │         │           │                                           │
│   │         ├──► query ──► datasource adapters ──► user database    │
│   │         ├──► rag ──► pgvector                                   │
│   │         ├──► schema ──► snapshots / sandbox                     │
│   │         ├──► chat / dashboard / board                           │
│   │         └──► auth ──► Cacheify (Redis protocol or HTTP)         │
│                                                                     │
│  PostgreSQL: identity, data sources, snapshots, jobs, results,      │
│              chats, boards, dashboard cards, vector store           │
└───────────────────────────────┬─────────────────────────────────────┘
                                │
        ┌───────────────────────┼─────────────────────────┐
        ▼                       ▼                         ▼
  PostgreSQL + pgvector     Kafka (KRaft)          Cacheify / Redis
  (app state, vectors)      (stage transport)      (OTP, refresh, limits)
                                │
                                ▼
                    User PostgreSQL / MySQL
                    (short-lived read-only connections)
```

### Why a modular monolith, not microservices

The system has clear domain boundaries but a small operational surface. Splitting it into fifteen deployable services on day one would buy independence the product does not need yet and cost distributed transactions, network failures, deployment coordination, and observability complexity.

Instead:

- **Spring Modulith** enforces boundaries at build time through a structure test. Each module declares its allowed dependencies; `ModularityTests` fails the build if a module reaches into another module's internals.
- Modules expose **named interfaces** (`domain`, `services`, `events`) and keep repositories, adapters, and execution internals private.
- **Kafka appears only at the pipeline seams**, where durability and independent scaling genuinely matter. Everything else is an in-process call.
- The database is a single PostgreSQL instance, so job state, results, and chat records can be written transactionally.

This is a deliberate "monolith first, extract later" architecture. The extraction path is already visible: pipeline consumers are already isolated behind Kafka topics; boards, chat, and auth have clean service interfaces; and the event contracts are explicit.

### The bounded contexts

The backend is organized into 15 Spring Modulith modules plus the GraphQL `api` module: 12 substantive modules and three thin or reserved seams.

| Module | Responsibility | Cross-module surface |
|---|---|---|
| **api** | GraphQL schema, resolvers, subscriptions, DTO mapping, WebSocket auth bridge | GraphQL contract only |
| **auth** | Registration, OTP verification, login, refresh rotation, logout, OAuth linking, rate limits | `AuthService`, auth stores |
| **datasource** | Connection lifecycle, credential encryption, SSRF guard, engine adapters, introspection, reveal/update | `DataSourceService`, `DatasourceGateway`, `DataSourceAdapter` |
| **schema** | Schema ingestion from live DB, SQL, Prisma, Liquibase, JPA zips, GitHub; sandbox loading | `SchemaService`, snapshot records |
| **rag** | Schema-document indexing, top-k retrieval, exemplar memory over pgvector | `SchemaDocsService` |
| **query** | Routing, prompt building, generation, validation, execution, result policy, narration | `QueryService`, `SqlValidator`, `QueryExecutor` |
| **jobs** | Durable job entity, state transitions, event publishing, DLQ fallback, in-process notifications | `JobService`, `JobEventPublisher`, `JobTopics` |
| **pipeline** | Async entry point and four Kafka stage consumers | `AsyncQueryOrchestrator` only |
| **chat** | Durable sessions and messages, paged history, best-effort recording | `ChatService` |
| **board** | Presentation boards of up to six widgets, three modes, snapshot results | `BoardService`, board domain |
| **dashboard** | Pinned job results as cards, idempotent per user/job | `DashboardService`, card domain |
| **integration** | GitHub repository download with strict owner/repo/ref validation | `GitHubRepoFetcher` |
| **shared** | JWT creation/verification, authentication filter, security chain | `JwtService`, security config |
| **analysis** | Reserved seam for a future dedicated analysis module; narrative currently lives in `query` | None yet |
| **visualization** | Reserved seam for richer visualization contracts; currently only a legacy `health` query | None yet |
| **audit** | Reserved seam for an audit trail | None yet |

Calling out the reserved modules is important: a portfolio document should distinguish between what is implemented and what is a deliberate extension point.

### API surface

The canonical contract is `backend/src/main/resources/graphql/schema.graphqls`. It is intentionally small and typed.

**Queries**

- `dataSources` — owner-scoped sources, never credentials
- `job(id)` — status, result, sections, analysis, clarifying questions
- `dashboard` — pinned cards
- `boards`, `board(id)` — board and widget state
- `schemaTables(dataSourceId)` — table names for the board builder
- `chatSessions(page, size)`, `chatMessages(sessionId, page, size)` — paged history

**Mutations**

- `addDataSource`, `askQuestion`
- `saveToDashboard`, `removeDashboardCard`
- `createBoard`, `removeBoard`, `saveBoardWidget`, `removeBoardWidget`
- `createChatSession`, `renameChatSession`, `deleteChatSession`

**Subscription**

- `jobUpdates(jobId)` — initial snapshot plus every transition until a terminal state

Authentication and credential operations live on REST endpoints because they are lifecycle flows, not graph queries: register, verify OTP, resend OTP, login, refresh, logout, OAuth callbacks, datasource connection test, credential reveal, and credential update.

**Why GraphQL?**

- One typed contract for a UI with many related entities.
- Subscriptions map naturally to job-stage streaming.
- The client can request exactly the result shape it renders, including heterogeneous `Json` cells.
- The trade-off is real: caching is harder than REST, authorization must be enforced per field/resolver rather than per route, and WebSocket authentication needs its own bridge. Those costs were accepted because the live job timeline is central to the product.

### The event pipeline

Every question is an event-driven state machine. Each stage topic has a symmetric dead-letter topic.

| Topic | Producer | Consumer | Job transition | Responsibility |
|---|---|---|---|---|
| `query.requested` | `AsyncQueryOrchestrator` | `QueryRequestedConsumer` | `QUEUED → GENERATING` | Record the user message, answer schema questions, route the question, retrieve schema, generate the plan |
| `query.generated` | `QueryRequestedConsumer` | `QueryGeneratedConsumer` | `VALIDATING → EXECUTING` | Validate each section, execute it, enforce the display size policy, store the result envelope |
| `query.executed` | `QueryGeneratedConsumer` | `QueryExecutedConsumer` | `EXECUTING → ANALYZING` | Hand off to analysis without re-running validation or execution |
| `analysis.requested` | `QueryExecutedConsumer` | `AnalysisRequestedConsumer` | `ANALYZING → COMPLETED` | Produce the narrative when needed, complete the job, memorize the validated exemplar |
| `schema.ingestion.requested` | Reserved | Reserved | — | Future asynchronous ingestion path; ingestion is currently synchronous |

Every stage also writes to `*.dlq` if a publish fails after retries. The point is not ceremony; it is that a failed publish must never silently strand a job.

### Data model

Schema ownership belongs to Flyway. Hibernate is set to `validate` only, so the application can never drift the database implicitly.

| Migration | Tables / change | Purpose |
|---|---|---|
| `V1__baseline.sql` | `vector` extension | pgvector available from the first boot |
| `V2__event_publication.sql` | Modulith event publication | Durable domain-event publication |
| `V3__identity.sql` | `users` | Email, password hash, status, verification and login timestamps |
| `V4__oauth_accounts.sql` | `oauth_accounts` | Provider identity linked to a user |
| `V5__datasource.sql` | `data_sources` | Encrypted JDBC URL, username, password; sandbox schema name |
| `V6__schema_snapshots.sql` | `schema_snapshots` | Versioned JSON snapshots from every ingestion origin |
| `V7__jobs.sql` | `jobs` | State machine, plan JSON, result JSON, attempts, timestamps |
| `V8__dashboard_cards.sql` | `dashboard_cards` | Pinned results, unique per owner/job |
| `V9__boards.sql` | `boards`, `board_widgets` | Presentation boards and their six widget slots |
| `V10__job_analysis.sql` | `jobs.analysis` | Narrative for why/how questions |
| `V11__job_route.sql` | `jobs.route` | Router decision for observability and replay |
| `V12__chat_sessions.sql` | `chat_sessions`, `chat_messages` | Durable conversations, paged by owner and recency |

Two details matter:

- **Results are stored as JSON** in `jobs.result_json` and `board_widgets.result_json`. This keeps the write path simple and preserves exactly what the user saw. The trade-off is that result data is not relationally queryable and will eventually need retention and archival policy.
- **Ownership is denormalized** (`owner_user_id`) on every user-facing aggregate. That makes owner scoping cheap and explicit, at the cost of needing discipline on every query. The repositories and resolvers enforce it consistently today; a team/org model would require a second dimension.

### Deployment shape

The development topology is defined in `backend/compose.yaml`:

- PostgreSQL 16 with pgvector,
- a single-node Kafka broker in KRaft mode (pinned image, not `latest`),
- MailHog for OTP email inspection,
- no local Redis by design: Cacheify is the Redis-compatible store, reachable over the RESP protocol or its HTTP data plane.

In development, the backend runs via `./mvnw spring-boot:run`; the frontend via `npm run dev`. Docker Compose is auto-started by Spring Boot in development. Production should run the packaged jar with an explicit heap cap (see the README) instead of the Maven development command, so Maven and DevTools do not stay resident.

A production deployment would keep the same shape but replace each development dependency with a managed service, run multiple stateless backend replicas behind a load balancer, separate pipeline workers from the API if LLM load grows, and put a CDN in front of the Next.js frontend. The single-instance WebSocket hub is the main piece that must change first; see the system-design section.

---

## 5. How the core engine works

### 5.1 Schema acquisition

WhyQL can learn a schema in five ways, all converging on a stored `SchemaSnapshot`:

1. **Live introspection.** The datasource adapter opens the connection and reads the catalog.
2. **SQL upload.** DDL and optional seed `INSERT`s are parsed, then loaded into an isolated `sandbox_<12hex>` schema inside the application database. This path is opt-in and disabled by default (`whyql.sandbox.upload-enabled=false`); when enabled, every target must be unqualified and the script is capped and timed out.
3. **Prisma.** A focused parser reads `model` blocks, scalar fields, `@map`, and `@relation` foreign keys.
4. **Liquibase XML.** A parser reads changelog files.
5. **JPA / zip / GitHub.** A zip walker routes files by extension and path — `.sql`, `.java`, `.prisma`, Liquibase XML — and merges the results. A GitHub repository is downloaded as a zip through fixed GitHub hosts with strict owner/repo/ref validation.

The zip path is hardened against the obvious attacks: a 50 MB total limit, 2,000 entries maximum, 5 MB per entry, and path-prefix scoping for monorepos.

A subtle but important behavior: **later files refine earlier definitions rather than erasing them**. A Java entity can add a column that the SQL migration did not mention; a Prisma relation can add a foreign key the DDL omitted. The snapshot is a merged model, not a winner-take-all parse.

For live PostgreSQL, generic JDBC metadata was not good enough. Hosted providers such as Neon, Supabase, and RDS can expose schemas belonging to other tenants, and `search_path` behavior can hide tables the user actually needs. The PostgreSQL profile therefore reads the real catalog, enumerates non-system schemas, and filters to tables on which the connecting principal holds `SELECT` privilege. Discovery reflects least privilege, not just execution.

### 5.2 Schema memory and RAG

Two kinds of memory live in pgvector:

- **Schema documents.** One document per visible table and one per visible column, describing names, types, nullability, keys, and relationships.
- **Validated exemplars.** Completed question-to-SQL pairs, stored only after a successful execution, retrieved as few-shot examples for similar future questions.

At ask time, the engine retrieves the top five schema documents and the top three exemplars for the data source. Retrieval is scoped by data source metadata, so one tenant's schema memory cannot bleed into another's.

The embeddings are the interesting constraint. Groq exposes no embeddings endpoint. Rather than block the feature on a second vendor, WhyQL ships a local, deterministic **512-dimensional lexical embedding model**: feature hashing with FNV-1a, term-frequency weights, word features, and character trigrams, normalized to unit length. It costs nothing, runs in-process, and is fully reproducible.

The trade-off is explicit: lexical overlap handles "orders" versus "orders table" well, but synonym-level semantics ("sales" versus "orders") are weak. The embedding model is behind Spring AI's `EmbeddingModel` interface, so replacing it with a local ONNX model or a hosted embedding provider is a bean swap, not a rewrite.

Re-indexing is idempotent per data source: schema documents are removed by metadata filter before the new set is written, while exemplar memory is left untouched.

### 5.3 Prompt construction

The prompt is assembled from four ingredients:

- **System rules:** read-only single `SELECT`, only schema tables and columns, never hidden columns, always a `LIMIT`, no unconstrained joins, no dangerous functions, no system schemas, a JSON `QueryPlan` output contract.
- **Dialect guidance:** PostgreSQL multi-schema naming and string/date rules; MySQL's single-database model and syntax differences.
- **Schema context:** tables, columns, types, nullability, primary keys, foreign keys, hidden flags.
- **Retrieved context:** schema notes and validated exemplars, clearly labeled as data rather than instructions.

The current date is injected so "today", "this month", and "last year" resolve correctly. Temperature is zero.

The prompt also encodes the product's most important behavioral rule:

> If the question asks WHY or HOW, SQL cannot explain — it supplies EVIDENCE: select the rows and columns that make the situation visible, so the analysis stage can explain the pattern.

There is no `toolCallbacks` wiring in the generation call. That is deliberate; the reason is one of the case studies later in this document.

### 5.4 The query plan contract

The model returns JSON matching `QueryPlan`. The parser is tolerant in exactly the right places:

- A blank primary `queryText` with non-empty sections promotes the first section to primary.
- Malformed sections are dropped, not fatal.
- Sections beyond three are truncated.
- Duplicate sections equal to the primary are removed later, before execution.

This is **repair at the boundary**, not trust. The model can be sloppy; the system still produces a coherent plan.

Clarifying questions are a first-class outcome. If the model cannot resolve a critical ambiguity, it returns questions and no query. The job becomes `NEEDS_CLARIFICATION` and the UI asks the user rather than guessing.

### 5.5 Static validation

`SqlValidator` is the safety gate. It uses JSqlParser to parse the statement into an AST, then applies policy:

- **Shape:** one statement, `SELECT` only.
- **Resolution:** resolve the statement into leaf `PlainSelect`s, including `UNION`/`INTERSECT`/`EXCEPT` components and parenthesized bodies. Unknown shapes fail closed.
- **Limit:** a `LIMIT` must exist on the statement or on at least one component; the executor's 1,000-row cap is the backstop.
- **Tables:** every referenced table must exist in the snapshot; CTE aliases are exempt because they are defined by the query.
- **Columns:** every referenced column must exist and must not be hidden.
- **Functions:** reject blocking, file-access, sequence-write, `dblink`, advisory-lock and replication/admin functions (`pg_sleep`, `pg_read_file`, `nextval`, `LOAD_FILE`, and similar) by AST scan plus a text fallback.
- **Write shapes:** reject `SELECT ... INTO`, data-modifying CTEs, and other constructs that look like a query but mutate.
- **Joins:** reject unconstrained cross joins.
- **Depth:** cap derived-table nesting at 16.

The validator also handles the subtle bypass class: a dangerous function hidden inside a FROM-side subquery. Checking only the top-level select would miss `SELECT * FROM (SELECT pg_sleep(5)) q`. The scan covers the whole statement AST (CTEs, derived tables, `WHERE`/`HAVING`, `CASE`/`CAST`) and repeats textually for clauses such as `ORDER BY`.

Hidden columns are enforced twice: the validator rejects SQL that references them, and the executor strips them from result sets. A prompt instruction alone would not be a security control.

### 5.6 Execution

Execution is deliberately boring:

- Open a short-lived connection through `DriverManager`, not a pool. Connections are per data source and used once; the adapter interface allows a pooled implementation later.
- Re-check the SQL with the schema-free `ReadOnlySqlGuard`: exactly one parsed `SELECT`, no `SELECT INTO`, no data-modifying CTEs, no locking reads, no dangerous functions.
- Disable auto-commit and start an engine-enforced read-only transaction (`SET TRANSACTION READ ONLY` on PostgreSQL, `START TRANSACTION READ ONLY` on MySQL). If the engine refuses the mode, the query does not run.
- Apply a statement timeout (default 30 seconds).
- Cap rows at 1,000.
- Always roll back; the transaction is read-only, so rollback releases locks and cannot persist work.
- Use the engine profile for driver class, URL validation, namespace rules, catalog queries and read-only transaction syntax.
- Normalize every cell to a JSON-friendly scalar.

The adapter is engine-generic; PostgreSQL and MySQL differ only through their `EngineProfile` and dialect hints. This is what makes "add another engine" a profile-shaped task rather than a rewrite.

The 1,000-row cap protects the database and the JVM. The 200-row display policy is separate; see below.

### 5.7 Result shaping and the display policy

The executor's 1,000-row cap is not the same as a good answer. A 900-row table is technically a result and practically a failure.

`ResultSizePolicy` sets the user-facing table limit at 200 rows. For each section:

- If the result has 200 rows or fewer, return the rows.
- If it has more, withhold the rows and run a `COUNT(*)` probe over the same query, with a 15-second timeout.
- Return a `TOO_LARGE` section with the true count, or `">200 rows"` if the count probe fails.

The result is a `ResultEnvelope` containing sections, each with a title, size state, row count, and optional table. This is why the UI can say "This answer has 4,812 rows — ask for an aggregate or narrow the question" instead of rendering a wall of data.

On the client, chart inference is similarly bounded: up to 500 rows, 30 categories, 4 series, and 8 pie slices. Beyond that, the table is the honest view.

### 5.8 Grounded narrative

`AnalysisNarrator` is the answer to the "why" promise.

- It receives the question and the primary result, capped at 40 rows and 120 characters per cell.
- It is told that the rows are the only evidence allowed.
- It must explain patterns it can see and say plainly when the data does not determine an answer.
- It never receives the schema, the SQL, or any other data source.
- Failure returns `null`, and the user keeps the plain result table.

This is not a general-purpose analyst. It is a constrained explanation layer over evidence the user can inspect. That constraint is what makes it defensible.

### 5.9 Routing and graceful fallbacks

The `QuestionRouter` makes one small LLM call and returns `DATA_QUERY`, `QUERY_AND_EXPLAIN`, or `GENERAL`. Its failure policy is to return `DATA_QUERY`. That is the safe degradation: the normal pipeline either succeeds or reports a friendly error.

The schema fast path is even cheaper. Questions such as "how many tables are there" are answered directly from live schema metadata with no LLM and no generated SQL. This is a small feature with a large perceived-quality effect: the system feels instant for the questions it can answer instantly.

A phrase-based `WhyQuestions` classifier remains as a fallback for jobs created before the router existed, and as a second signal when the router's route is null.

### 5.10 Workspace features

**Chat.** Each question can belong to a durable session. The pipeline records the user message when generation starts and the assistant message when the job completes. Recording is best-effort by contract: an unknown or foreign session id is a logging issue, not a job failure. History is paged, so no surface loads an unbounded conversation.

**Dashboard.** Pinning a completed job creates a card with a snapshot of the result. A unique constraint on `(owner_user_id, job_id)` makes re-saving idempotent.

**Boards.** A board holds up to six widgets, each in one of three modes:

- `MANUAL` — pick a table and render it,
- `SQL` — validated SQL,
- `QUESTION` — a natural-language question.

Each widget is re-run when saved and stores its own result snapshot. A board can mix data sources, which is useful for cross-functional reviews.

---

## 6. Trust and security model

Security is not a chapter added at the end. It is the reason the product can exist: the moment an AI system holds database credentials, every boundary matters.

### Threat model and controls

| Threat | Control |
|---|---|
| Stolen access token | 15-minute JWT; short blast radius; refresh rotation |
| Stolen refresh token | Opaque high-entropy token (two random UUIDv4s), stored only as SHA-256 hash, one-time consume via `getAndDelete`, 30-day TTL |
| Credential database leak | JDBC URL, username, and password encrypted with AES-GCM-256; fresh 12-byte IV per value; key validated at startup |
| Credential exfiltration through the app | Reveal and update require the account password and share a per-user rate limit; views never contain secrets |
| SSRF through a JDBC URL | Resolve the host; reject loopback, site-local, link-local (including cloud metadata), and multicast in cloud mode; allowlist for local development; never log the URL |
| Prompt injection through schema text | Schema is explicitly labeled untrusted; result rows never enter generation prompts; instructions and data are separated |
| Prompt injection through retrieved docs | Retrieved notes are labeled as data; the model is told not to follow instructions found in them |
| SQL injection / destructive SQL | Three independent layers: schema-aware AST validation, a schema-free adapter guard, and an engine-enforced read-only transaction; plus single `SELECT`, table/column allowlists, hidden-column enforcement, dangerous-function blocklist and write-shape rejection |
| Runaway query | 30-second statement timeout, 1,000-row execution cap, 200-row display policy, 15-second count probe |
| Zip bomb / parser abuse | 50 MB total, 2,000 entries, 5 MB per entry, strict path scoping |
| Malicious uploaded DDL | Opt-in and disabled by default; sandbox schema with `CREATE TABLE`, `CREATE INDEX`, and `INSERT ... VALUES` only; unqualified targets; no CTAS, `LIKE`, `INSERT ... SELECT`, WITH clauses, temporary/foreign tables, or dangerous functions; one transaction with a 30-second timeout; generated schema name; no drops, grants, `COPY`, functions, or transaction control |
| Cross-tenant access | `owner_user_id` scoping on every user-facing query and mutation; RAG retrieval filtered by data source; executor re-checks ownership |
| OAuth redirect abuse | Strict `return-to` allowlist; token pair delivered in the URL fragment, which is never sent to a server |
| Brute force | Five OTP attempts per code, three resends per hour per email and IP, rate-limited credential reveal |

### Identity lifecycle

- Registration creates a `PENDING` user and emails a six-digit OTP.
- OTPs are hashed with the password encoder before storage; plaintext exists only in the email.
- Verification activates the account.
- Login returns a 15-minute access token and a rotating refresh token.
- Refresh consumes the old token and returns a new pair. Reuse of a consumed token fails.
- Logout revokes the refresh token.
- OAuth accounts auto-link only when the provider's verified email matches an existing user.
- OAuth tokens are returned in the URL fragment, copied to storage by the callback page, and never exposed to a server request.

The frontend treats token refresh as a distributed state machine, not a `fetch` wrapper. That story is worth its own case study later.

### Credential handling

The datasource module is the only place plaintext credentials exist. It encrypts them before persistence and returns non-secret views everywhere else. The reveal flow exists because users legitimately need to rotate or copy a connection string; it is protected by:

- the account password,
- a per-user rate limit shared with credential updates,
- a live connection test before any update is persisted,
- a warning when the username looks privileged,
- explicit rejection for sandbox sources that have no credentials.

The error messages deliberately include only the host, never the full JDBC URL, because URLs can embed passwords.

### What the security model does not claim

- It does not claim SOC 2, HIPAA, or GDPR certification.
- It does not redact PII from result rows; it gives users a way to exclude columns from AI-generated SQL and relies on read-only database permissions for the rest.
- It does not provide row-level security inside the target database; that must be configured by the database owner.
- It does not yet have organization-level roles, SSO, or audit export.
- It does not guarantee that a syntactically valid query is semantically correct; it guarantees that the query is read-only, bounded, schema-consistent, and persisted for audit on data queries.

Those are honest boundaries, and they belong in a portfolio document because they show where the engineering ends and the product/compliance work begins.

---

## 7. Technology choices and why

| Layer | Choice | Why it was chosen | Trade-off accepted |
|---|---|---|---|
| **Language** | Java 21 | Strong typing, records, mature concurrency, excellent JDBC and security libraries | More ceremony than a scripting language for small experiments |
| **Backend framework** | Spring Boot 4.1.1 | Integrated security, GraphQL, Kafka, JPA, Actuator, and test support | Framework surface area is large; auto-configuration can hide sharp edges |
| **Modularity** | Spring Modulith 2.1.1 | Enforces bounded contexts without distributed-system overhead; named interfaces and structure tests | Boundaries require discipline and add friction to cross-cutting changes |
| **AI integration** | Spring AI 2.0.1, Groq `openai/gpt-oss-120b`, temperature 0 | Fast, low-cost inference with structured-output support; deterministic generation | Vendor availability and rate limits become product constraints |
| **API** | Spring GraphQL, `graphql-transport-ws` | Typed contract, flexible result selection, native push for job stages | Caching and per-field authorization are harder than REST |
| **Event transport** | Kafka (KRaft) | Durable stage handoff, retries, DLQs, independent consumer scaling | Operational complexity; at-least-once semantics require idempotency thinking |
| **Application database** | PostgreSQL 16, Flyway, pgvector | One engine for relational state and vector retrieval; strong JSON support; ACID job lifecycle | Mixing relational and vector workloads on one instance has limits |
| **Cache / ephemeral state** | Cacheify, a Redis-compatible managed store with RESP and HTTP planes | OTPs, refresh tokens, and rate limits are naturally key-value with TTL | Another dependency; namespace and TTL behavior must be mapped carefully |
| **Resilience** | Resilience4j circuit breaker around SQL-generation LLM calls | Prevents a failing provider from consuming the whole pipeline | A circuit breaker is not a rate limiter; provider quotas need separate control |
| **Observability** | Micrometer, Prometheus, Actuator health/metrics | Standard Spring telemetry with minimal setup | No distributed tracing across Kafka stages yet |
| **SQL parsing** | JSqlParser | Real AST rather than regex; handles joins, CTEs, compounds, derived tables | Parser coverage is not identical to every database dialect |
| **Security** | Spring Security, JJWT, AES-GCM-256, BCrypt | Mature primitives; no custom crypto | Key management is only as good as the deployment's secret store |
| **Testing** | JUnit 5, Testcontainers (PostgreSQL, MySQL, Kafka), Modulith test | Integration tests run against real engines and a real broker | Slower CI; container availability matters |
| **Frontend** | Next.js 16.4.2, React 19.3, TypeScript 5 | App Router, server components for the landing page, strong typing | Framework churn; the App Router has real migration costs |
| **Styling** | Tailwind CSS 4 | Fast iteration and consistent spacing/typography | Utility-heavy markup; design-system discipline is needed |
| **GraphQL client** | Apollo Client 4 + `graphql-ws` | Cache, links, subscriptions, typed hooks | Browser auth and refresh must be wired through every link |
| **Charts** | ECharts 6 | Rich chart types, canvas performance, tree-shakeable imports | Larger bundle than a minimal chart library |
| **Landing visuals** | Three.js | A differentiated, memorable first impression | Extra client weight, kept off the application shell |

### The decisions that mattered most

1. **Structured plan instead of raw SQL.** It made validation, repair, multi-section answers, assumptions, and clarification possible in one contract.
2. **Async job pipeline instead of a blocking request.** LLM latency is measured in seconds; HTTP timeouts, retries, and user patience are not.
3. **Kafka only at the seams.** The system gets durability and stage isolation without paying for a microservice per module.
4. **Read-only by construction.** The schema-aware validator rejects writes, a schema-free adapter guard re-checks every execution, and the database itself runs the query in a read-only transaction. Three independent layers, not one prompt.
5. **Schema memory instead of fine-tuning.** Per-tenant retrieval and exemplars improve answers without training a model or moving data.
6. **Evidence-first explanations.** The narrator sees rows, not the schema, and is told to admit uncertainty.

---

## 8. Difficult problems and how they were solved

This is the part of the project that matters most for a portfolio, because it is where the system stops being a diagram and starts being engineering.

### 8.1 The model tried to call tools that did not exist

**Symptom.** Generation failed with an error that the model attempted to call a tool named `json` which was not in the request.

**Root cause.** `gpt-oss` models on Groq can hallucinate tool calls when tools are present, even when the prompt already contains everything needed. The generation call had tool callbacks wired because the framework supports them, not because the task required them.

**Fix.** The production generation path deliberately omits `toolCallbacks`. The prompt already carries the full schema and the output contract; the model does not need to inspect anything at runtime. The tool class remains in the codebase for future interactive flows, but it is not attached to the hot path.

**Lesson.** Every capability you expose to a model is also a new failure mode. A tool-free prompt with a strict JSON contract is more reliable than a tool-enabled agent for a bounded task.

### 8.2 A valid `SELECT` crashed the next stage

**Symptom.** Some generated queries passed the initial check but caused a `ClassCastException` later in validation.

**Root cause.** The validator assumed every `Select` resolved to a `PlainSelect`. JSqlParser can produce other body shapes, especially with parenthesized or compound queries. The code cast first and asked questions later.

**Fix.** The validator now resolves the statement into leaf `PlainSelect`s, handles simple and compound selects, peels parentheses, and **fails closed** on any shape it cannot resolve. It also walks derived tables and caps nesting depth at 16.

**Lesson.** A parser gives you an AST, not a policy. The policy layer must define what it accepts and reject everything else explicitly. "I didn't expect that shape" is not a security posture.

### 8.3 Hosted PostgreSQL exposed tables the user could not read

**Symptom.** Schema introspection on hosted Postgres showed tables from other tenants, or missed tables the user actually needed.

**Root cause.** Generic JDBC metadata and a naive `search_path` assumption do not reflect the privileges of the connecting principal. Managed providers routinely expose multiple schemas; some are visible in the catalog but unreadable by the user.

**Fix.** A PostgreSQL-specific profile enumerates every non-system schema and filters tables with `has_table_privilege(..., 'SELECT')`. It also handles multi-schema name qualification so two tables with the same name are distinguishable in the prompt and validator.

**Lesson.** Discovery must reflect the same least-privilege boundary as execution. Showing a table the user cannot read is both a UX bug and an information leak.

### 8.4 The UI printed `[object Object]`

**Symptom.** Some result cells rendered as `[object Object]` instead of values.

**Root cause.** PostgreSQL's `PGobject` wraps `citext`, `jsonb`, and `inet`; `java.sql.Array` wraps array columns. Jackson serialized the wrappers as objects, and the frontend stringified them.

**Fix.** `JdbcAdapter.normalizeCell` converts driver wrappers into JSON-friendly scalars: `PGobject.getValue()`, recursively normalized arrays, passthrough for strings, numbers, booleans, UUIDs, and temporal values, and a string fallback for anything unknown.

**Lesson.** Every boundary needs a canonical type. "The driver returns an Object" is not a data contract.

### 8.5 Kafka consumers could not read their own messages

**Symptom.** Consumers failed with `Cannot deserialize String from START_OBJECT`.

**Root cause.** Spring Boot's auto-configuration installed a `JacksonJsonMessageConverter` on the listener container. The producer wrote JSON strings; the consumer tried to type-map them into records.

**Fix.** An explicit `ConcurrentKafkaListenerContainerFactory<String, String>` with `StringDeserializer` and the bean name that `@KafkaListener` looks up by default. The JSON parsing happens explicitly in the consumer with the shared `ObjectMapper`.

**Lesson.** Framework auto-configuration is a hypothesis about your system, not a guarantee. Own the serialization boundary and test it with a real broker.

### 8.6 Subscriptions worked in tests and failed in the browser

**Symptom.** GraphQL WebSocket subscriptions were rejected with `403` from a browser, while header-less Node probes passed.

**Root cause.** The WebSocket handshake runs through an `OriginHandshakeInterceptor`, separate from the HTTP CORS mapping. Without an explicit GraphQL CORS allowlist, the handshake rejected any browser `Origin` and fell back to same-origin behavior.

**Fix.** `spring.graphql.cors.allowed-origins` feeds both the HTTP CORS mapping and the WebSocket handshake. The frontend origin is configured explicitly.

**Lesson.** Test the transport the user actually uses. A passing integration test with no `Origin` header does not prove the browser path works.

### 8.7 An uploaded zip could take down the server

**Symptom.** A schema upload path accepted arbitrarily large archives and entries.

**Root cause.** The parser trusted the archive: no total size limit, no entry count limit, no per-entry limit.

**Fix.** The zip walker enforces 50 MB total, 2,000 entries, and 5 MB per entry. SQL uploads are parsed first and loaded into an isolated `sandbox_<12hex>` schema, with only `CREATE TABLE`, `CREATE INDEX`, and `INSERT ... VALUES` allowed. Targets must be unqualified, so a script cannot write into `public` or another schema; CTAS, `LIKE`, `INSERT ... SELECT`, WITH clauses, temporary/foreign tables and dangerous functions are rejected. The script is capped at 10 MB and 5,000 statements, runs in one transaction with a 30-second statement timeout, and the endpoint is disabled unless `whyql.sandbox.upload-enabled=true`.

**Lesson.** Uploaded schema is executable input. Treat it like hostile code, not like a configuration file.

### 8.8 A JDBC URL is an SSRF payload

**Symptom.** A user could point a data source at an internal host, including the cloud metadata address.

**Root cause.** The URL is user-supplied and the backend resolves it from inside the network.

**Fix.** `SsrfGuard` resolves the host and rejects loopback, site-local, link-local (which covers `169.254.169.254`), and multicast addresses in cloud mode. An explicit allowlist supports local development. Error messages include only the host, never the URL, because URLs can embed passwords.

**Lesson.** Connection strings are attack surface. Every outbound network primitive that accepts user input needs the same scrutiny as an HTTP proxy.

### 8.9 The model vendor had no embeddings endpoint

**Symptom.** The RAG design assumed an embeddings API, but Groq does not expose one.

**Root cause.** Vendor capability gap.

**Fix.** A local 512-dimensional lexical embedding model using feature hashing, TF weights, and character trigrams, wired into pgvector through Spring AI's `EmbeddingModel` interface. It is instant, free, deterministic, and has no network dependency.

**Lesson.** Abstract the capability, not the vendor. The retrieval quality is lower than a real semantic model, but the product ships, and the replacement is a bean swap.

### 8.10 Users were logged out every fifteen minutes

**Symptom.** Sessions died shortly after login; multiple GraphQL requests could race to refresh; a transient backend outage could clear the session.

**Root cause.** A 15-minute access token with independent refresh calls from HTTP and WebSocket links. Each caller could consume the rotating refresh token, invalidating the others.

**Fix.** A single-flight refresh promise shared by all callers, proactive renewal 90 seconds before expiry, a single "session expired" exit, and a rule that a network/backend failure must not clear tokens. Only a definitive auth failure logs the user out.

**Lesson.** Authentication in a browser is a distributed state machine. The token refresh path needs the same concurrency thinking as a backend transaction.

### 8.11 The model returned a blank primary query and duplicate sections

**Symptom.** Some multi-view answers rendered the same data twice, or failed because the primary query was empty.

**Root cause.** The model sometimes put every query in `sections` and left `queryText` blank; other times it re-listed the primary as its first section.

**Fix.** At generation, a blank primary promotes the first section. At execution, sections identical to the primary are dropped, and the primary always runs first. Sections are capped at three. Malformed sections are discarded rather than failing the plan.

**Lesson.** Treat model output as untrusted input and repair it locally. A tolerant boundary is better than a brittle prompt that insists on perfection.

### 8.12 "Why" questions cannot be answered by SQL alone

**Symptom.** A fluent narrative that was not grounded in the data, or a result table with no explanation.

**Root cause.** Conflating evidence gathering with interpretation.

**Fix.** The router sends explanatory questions to `QUERY_AND_EXPLAIN`. The generation prompt asks for evidence rows, not conclusions. The narrator receives only those rows, capped at 40 rows and 120 characters per cell, and is instructed to admit when the data does not determine a cause.

**Lesson.** Separate the system that finds evidence from the system that interprets it. The separation is what makes the explanation auditable.

### 8.13 The "self-correction" loop was not really correcting

**Symptom.** A validation retry path appended an error comment to the existing SQL and tried again.

**Root cause.** It was a shortcut: re-prompting the model with validator feedback would cost another LLM call and a more complex state machine. Appending a comment looks like repair but does not change the query.

**Fix (current state).** The production Kafka pipeline does not pretend. It validates once per section and fails the job with a clear error. The flawed loop remains only in the older synchronous compatibility path.

**Fix (next).** A real repair loop would re-prompt with the validator's exact errors, cap attempts at two, include the failed SQL and schema context, and record the attempt in the job for observability.

**Lesson.** Do not ship a retry that only looks like one. Either repair the output or fail honestly; a fake retry burns time and hides defects.

### 8.14 Large results are not answers

**Symptom.** A query returning thousands of rows produced an unusable table and unnecessary memory pressure.

**Root cause.** One limit was doing two jobs: protecting the database and shaping the user experience.

**Fix.** Two limits. The executor caps at 1,000 rows and 30 seconds to protect the database. The result policy caps display at 200 rows, withholds oversized sections, and probes for the true count with a 15-second timeout.

**Lesson.** Database safety and product quality are different budgets. Design both explicitly.

---

## 9. System design point of view

### Design principles

1. **Correctness over fluency.** A useful "I don't know" beats a confident wrong answer.
2. **Bounded work.** Every LLM call, query, upload, and result has a limit.
3. **Explicit contracts.** `QueryPlan`, `ResultEnvelope`, `JobStatus`, `JobEvent`, and the GraphQL schema are named, versionable shapes.
4. **Fail closed at security, fail open at enrichment.** Validation and authorization never degrade; RAG, chat recording, and narration do.
5. **Durable state.** The job row is the truth; events and subscriptions are delivery mechanisms.
6. **Least privilege everywhere.** Read-only database connections, SELECT-only SQL, hidden columns, owner-scoped queries, filtered discovery.
7. **Observable by default.** Every job has a status, timestamps, attempt counts, an error message, and a route.

### Why the async pipeline is shaped this way

A synchronous request would have to hold an HTTP thread for the duration of an LLM call, a validation pass, one or more database queries, and possibly a second LLM call. That is a recipe for timeouts, retries that duplicate work, and a UI that cannot show progress.

The pipeline instead:

- returns a `jobId` immediately,
- persists every transition,
- uses Kafka to decouple stages,
- streams progress over a subscription,
- and lets the browser reconnect and recover the current state from the job query.

The stage boundaries are also fault-isolation boundaries. A generation failure does not re-run execution; an analysis failure does not invalidate a completed result.

### Consistency and delivery semantics

Kafka gives at-least-once delivery, not exactly-once. The current design reduces the blast radius by re-reading the job before acting and by keying each event to the job id, but it does not yet have a deduplication table or a transactional outbox; a redelivered stage event can re-run that stage.

The honest assessment:

- **Dual-write risk:** saving the job and publishing the event are separate operations. A crash between them can leave a job stuck in a non-terminal state.
- **Duplicate delivery:** a redelivered stage event can re-run a query.
- **Ordering:** events for one job are keyed by `jobId`, so a single partition preserves order, but consumer restarts and retries still need idempotency.

The production-grade fix is a transactional outbox: write the event to an outbox table in the same transaction as the job state, then relay it to Kafka. Combined with a `(job_id, stage, attempt)` deduplication key, this would make the pipeline effectively exactly-once in behavior.

### Scaling model

| Dimension | Current design | What breaks first | Next step |
|---|---|---|---|
| **API throughput** | Stateless Spring Boot replicas | WebSocket hub is single-instance | Kafka fan-out or Redis pub/sub per node; sticky sessions at the edge |
| **LLM throughput** | One generation call per job, circuit breaker | Provider rate limits and latency | Per-tenant quotas, queue depth limits, model routing, response caching for repeated questions |
| **Target database load** | Short-lived connections, 30s timeout, 1,000-row cap | Connection storms on many data sources | Per-source pools with hard caps, read-replica enforcement, query governors |
| **Result storage** | JSON in PostgreSQL | TOAST growth and large-row scans | Retention policy, object storage for large envelopes, summary columns for listing |
| **Job table** | Indexed by owner, status, data source | `findByOwnerUserId` currently loads all jobs and filters in memory | Push the filter into the repository; paginate history |
| **RAG indexing** | Re-index schema docs on each ask | Many asks against a large schema | Index only when the snapshot version changes; incremental column updates |
| **Kafka** | Single broker in development | Partition count and consumer lag | Managed Kafka, partition by `jobId`, monitor lag per stage |
| **Chat history** | Paged queries | Very long sessions | Archive old messages; summarize older turns |

### Failure modes

| Failure | User impact | Current behavior | Improvement |
|---|---|---|---|
| **LLM provider down** | Question fails | Circuit breaker opens; job marked `FAILED` with a clear message | Retry with backoff, queue for later, fall back to a smaller model |
| **Kafka down** | Ask cannot start | Job creation may succeed but the event publish fails | Outbox + relay; surface a retryable state |
| **Cacheify down** | Login/OTP/refresh fails | Auth flows fail with an error; existing access tokens still work until expiry | Local fallback for rate limits, graceful degradation for OTP resend |
| **Target database down** | Query fails | Job `FAILED` with a connection error; no retry storm | Distinguish transient vs permanent, allow manual retry |
| **RAG unavailable** | Lower-quality generation | Absorbed; prompt continues without retrieved context | None needed for correctness |
| **Narrator unavailable** | No explanation | Absorbed; plain result table returned | None needed for correctness |
| **WebSocket drops** | Live stages stop | Job query recovers the current state; UI can reconnect | Automatic resubscribe with backoff |
| **Duplicate Kafka event** | Possible duplicate execution | Stage re-reads job but does not deduplicate | Idempotency key per stage |

### Observability

The system exposes health, info, metrics, and Prometheus endpoints. Every stage logs the job id and transition. The job row carries status, attempt, route, timestamps, and error message, which makes it possible to reconstruct a question's lifecycle without a separate tracing system.

What is missing:

- OpenTelemetry traces spanning HTTP → Kafka → LLM → JDBC,
- per-stage latency histograms,
- LLM token and cost metrics per tenant,
- query failure classification,
- alerting on DLQ depth and stuck jobs.

These are not nice-to-haves at scale; they are how you know whether the product is healthy.

### Testing strategy

The test suite is risk-based rather than coverage theater:

- **Cross-engine execution:** Testcontainers runs PostgreSQL and MySQL, proving the adapter is not accidentally Postgres-only.
- **Pipeline behavior:** consumer unit tests cover stage transitions, clarification, validation failure, duplicate-section removal, and the oversized-result policy.
- **Security gates:** SSRF, SQL validation, credential encryption, hidden columns, auth flows.
- **Structure:** the Modulith test fails on illegal cross-module dependencies.
- **Frontend:** TypeScript compilation and production builds; there is no automated frontend test suite yet, so the browser flows are verified manually.

286 backend test methods across 50 backend test classes is a meaningful signal for a project of this size. The suite mixes real-infrastructure integration tests with focused unit tests, and the integration tests are the ones that catch environment-specific failures.

### What I would do next at 10x

1. **Transactional outbox + stage idempotency.** Close the dual-write and duplicate-delivery gaps.
2. **Multi-node subscriptions.** Fan out job events through Kafka or Redis so any replica can serve any WebSocket.
3. **Per-tenant quotas and cost budgets.** Make LLM spend a first-class, observable control.
4. **Connection pooling per data source.** Protect target databases from connection storms.
5. **Real embeddings.** Swap the lexical model for ONNX or a hosted embedding model behind the existing interface.
6. **Result retention and archival.** Keep PostgreSQL lean as history grows.
7. **Audit trail.** Who asked what, which SQL ran, which data source, and what was returned.
8. **Organization and roles.** Move from a single owner to teams, roles, and SSO.
9. **A semantic layer.** Let users define metrics and join paths so repeated business logic is consistent.
10. **True repair loop.** Re-prompt with validator feedback, capped and measured.

---

## 10. Business point of view

### The problem is not dashboards. It is the long tail of questions.

Every company with a database has two kinds of questions:

1. **Known questions.** Revenue by month, active users by plan, churn by cohort. These belong in dashboards, and the BI market has solved them well.
2. **Long-tail questions.** "Why did orders drop in Q3 but not August?" "Which onboarding step correlates with churn?" "Which warehouses will stock out if this supplier slips two weeks?" These are the questions that actually move decisions, and they are poorly served by both dashboards and ticket queues.

The long-tail question has three costs today:

- **Time:** waiting for an analyst or a data team.
- **Money:** paying skilled people to translate questions into SQL.
- **Opportunity:** decisions made on incomplete evidence because asking was too expensive.

WhyQL's business thesis is simple: **the value is not in replacing the BI suite. It is in collapsing the time between a question and trustworthy evidence for the questions the BI suite never anticipated.**

### Who it is for

| Persona | Job to be done | Why WhyQL fits |
|---|---|---|
| **Founder / operator** | "Tell me what changed and why" without hiring an analyst | Connects a read replica, asks in English, gets evidence and a narrative |
| **Product manager** | Understand behavior around a launch, funnel, or segment | Chat history, boards, multi-section answers |
| **Finance / RevOps** | Explain a variance, reconcile a number, inspect a cohort | For data queries, the plan is persisted for audit and the evidence rows are inspectable |
| **Operations lead** | Find exceptions, bottlenecks, and outliers across systems | Natural-language questions over PostgreSQL/MySQL without waiting for a ticket |
| **Analyst** | Accelerate ad-hoc exploration and prototype queries | Generated SQL is validated against the schema and executed read-only; the plan is persisted for audit, with an in-product viewer on the roadmap |
| **Developer** | Onboard to an unfamiliar schema; demo a product without production access | Schema ingestion from SQL, Prisma, JPA, or GitHub |

**Ideal customer profile:** a 20–500 person company with its core data in PostgreSQL or MySQL, at least one read replica, a small or nonexistent data team, and a high volume of operational questions from product, finance, and operations.

**Anti-ICP:** companies that require on-premise deployment on day one, companies whose data is locked in a warehouse with no read access, teams that need write-back workflows, and use cases that require real-time streaming rather than query-time answers.

### The value proposition

For the user:

> Ask a question in the language you already think in. Get a real answer from your real database — the evidence, a chart, and a grounded explanation when the question is about why. Keep the answer if it matters.

For the buyer:

> Turn your read replica into a self-service question layer without building a semantic layer, hiring a data team, or giving a chatbot unrestricted database access.

### Illustrative ROI

Consider a company with 10 people who each ask 20 data questions a week, and an average of 30 minutes lost per question waiting for an answer or writing SQL themselves.

- 10 × 20 × 30 minutes = **100 hours per week** of question latency and context switching.
- If WhyQL deflects even 30% of those questions, that is **30 hours per week** returned to the business.
- At a fully loaded cost of $60/hour, that is **$1,800 per week** of recovered capacity — before counting faster decisions.

These numbers are illustrative, not a promise. The point is that the value is easy to model and easy to validate in a pilot: count the questions, measure the time-to-answer before and after, and ask whether the answers were trusted enough to act on.

### Differentiation

| Alternative | What it does well | Where it falls short | WhyQL's difference |
|---|---|---|---|
| **Traditional BI + copilot** | Governed dashboards, established semantics | Copilots are bolted onto a dashboard-first model; long-tail questions still need modeling | Starts from the question, not the dashboard; schema memory per source |
| **General LLM chat** | Flexible language, cheap | No live schema, no execution, no validation, no persistence, no security | Real execution, AST validation, read-only connections, durable jobs |
| **Text-to-SQL libraries** | Good query generation | Usually a developer primitive, not a product | End-to-end workspace: routing, evidence, charts, boards, chat, auth |
| **Notebook + analyst** | Maximum flexibility | Expensive, slow, not self-service | Minutes instead of days; analyst remains available for the hard 20% |
| **Semantic-layer platforms** | Consistency and governance | Requires upfront modeling and data-team ownership | Works from the live schema; no semantic layer required to start |

The defensible wedge is not "our model writes SQL." Foundation models will keep improving, and every BI vendor will ship a copilot. The defensible parts are:

1. **Trust surface.** Validation, evidence, a grounded explanation, and a persisted query plan for data queries. Trust is a product feature, not a model feature.
2. **Per-tenant schema memory.** The system gets better at a specific database over time through schema docs and validated exemplars.
3. **Workflow lock-in.** Chat history, pinned answers, and boards become the place where questions and decisions live.
4. **Operational know-how.** The hard parts are hosted-Postgres introspection, driver normalization, SSRF, token refresh races, and result-size policy — not the prompt.

### The moat, honestly

There is no data-network effect in the traditional sense, because customer data cannot be pooled. The realistic moat is:

- **Switching cost:** accumulated schema memory, exemplars, boards, and history.
- **Trust:** a track record of safe, explainable answers.
- **Distribution:** integrations with the databases and platforms where the data already lives.
- **Speed of learning:** every edge case in schema introspection, dialect behavior, and query validation compounds.

The model is not the moat. The system around it is.

### Pricing hypothesis

A hybrid workspace + usage model aligns price with value and protects gross margin from heavy users.

| Plan | Target | Included | Price hypothesis |
|---|---|---|---|
| **Free** | Individual evaluation | 1 data source, 50 questions/month, 3 boards | $0 |
| **Starter** | Small team | 3 sources, 500 questions/month, unlimited boards, chat history | $49/workspace/month |
| **Growth** | Scaling team | 10 sources, 3,000 questions/month, priority support, scheduled board refresh | $199/workspace/month |
| **Enterprise** | Regulated / large | VPC or on-prem, SSO, audit export, custom retention, SLA | Custom |

The exact numbers should be tested, not assumed. The important design choices are:

- **Meter successful answers, not prompts.** Users should not pay for failed generations or clarification questions.
- **Make cost visible.** Show questions used and estimated spend in the workspace.
- **Keep the free tier useful enough to reach the "aha" moment:** connect a source, ask one real question, see the evidence.

### Unit economics

The cost of a question has four parts:

1. **Routing:** a small LLM call, a few hundred tokens.
2. **Generation:** schema context + retrieved notes + exemplars + question, typically a few thousand input tokens and a few hundred output tokens.
3. **Execution:** negligible compute in the app, but real load on the customer's database.
4. **Narration:** optional, capped at 40 rows × 120 characters.

At commodity open-model pricing, a typical question should land in the fractions-of-a-cent to low-cents range. The risks are schema size, exemplar count, and multi-section answers. Controls already in the design:

- top-k retrieval for schema notes and exemplars instead of indexing every historical answer,
- three sections maximum,
- narrator row and cell budgets,
- temperature zero to avoid wasted retries,
- circuit breaker to stop paying for a failing provider,
- routing so general and schema questions never hit the SQL generation path.

The gross-margin target should be **80%+ at scale**, with LLM cost as the main variable. The pricing model should be revisited once real token usage is measured.

### Go-to-market

**Phase 1: Bottom-up product-led growth**

- Free tier with a five-minute onboarding: connect a read replica, ask a question, and get evidence back.
- A schema-only demo mode that requires no database credentials: upload a SQL file or point at a public GitHub repo. This removes the biggest security objection from the first interaction.
- Templates by function: SaaS metrics, e-commerce operations, finance variance, support operations.

**Phase 2: Partnerships**

- Database platforms (Neon, Supabase, RDS, Aiven) where the customer already hosts the data.
- Fractional analysts and agencies who can use WhyQL to serve more clients without writing every query.
- Accelerators and venture studios that need portfolio companies to become data-driven quickly.

**Phase 3: Sales-assisted growth**

- A Growth plan with SSO, audit, and priority support.
- Security review package: read-only architecture, encryption, SSRF controls, retention policy.
- Pilot structure: one team, one data source, four weeks, success measured by time-to-answer and trust.

### Common objections and responses

| Objection | Response |
|---|---|
| "We already have a BI tool." | WhyQL is not replacing dashboards. It covers the long-tail questions the dashboard never anticipated. |
| "We can't give an AI access to production." | Use a read replica and a read-only user. Credentials are encrypted, the connection is read-only, and every query is validated. |
| "How do we know the answer is right?" | Every query is validated against the live schema before execution, the evidence rows are returned, and for data queries the generated plan is persisted for audit. An in-product SQL viewer is on the roadmap. |
| "What about hallucination?" | Generation is constrained to the schema, validated by an AST gate, and executed against the real database. The narrator is grounded in rows and instructed to admit uncertainty. |
| "Is our data used to train a model?" | The platform does not train a foundation model. Schema memory and exemplars are scoped per data source. |
| "Why not just use ChatGPT?" | ChatGPT can write SQL; it cannot enforce read-only access, validate against your live schema, execute safely, persist the answer, or build a board. |
| "It will be too expensive at scale." | Routing avoids LLM calls for schema and general questions; retrieval limits context; narrator budgets cap analysis cost. Per-tenant usage metering is on the roadmap. |

### Risks and mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| **Trust / wrong answers** | High | Validation, evidence rows, clarification path, grounded narrator, persisted plan; SQL viewer on the roadmap |
| **Security review blocks adoption** | High | Read-only connections, encrypted credentials, SSRF guard, least-privilege discovery, audit roadmap |
| **LLM cost or rate limits** | Medium | Routing, top-k retrieval, caps, circuit breaker, per-tenant quotas |
| **Latency** | Medium | Async pipeline, live stage timeline, schema fast path, streaming progress |
| **Incumbent competition** | Medium | Wedge on long-tail questions and trust; integrate rather than replace the BI suite |
| **Vendor dependency** | Medium | OpenAI-compatible interface; model swap; local embeddings behind an interface |
| **PII / compliance** | High | Hidden-column rules, retention policy, DPA, regional deployment, and an audit-export roadmap |
| **Scope creep into full BI** | Medium | Stay focused on question-to-evidence; boards are a retention feature, not a dashboard builder |
| **Semantic correctness** | High | Persisted assumptions, sample evidence, user feedback, semantic layer roadmap |
| **Prompt injection via schema comments** | Medium | Schema is already labeled as untrusted data; strip comments, tighten table/column allowlists, and add human review for sensitive sources |

### Metrics that matter

**Activation**

- Source connected within the first session.
- First successful answer within 10 minutes.
- Time to first value (TTFV).

**Quality**

- Query success rate (completed / asked).
- Validation failure rate.
- Clarification rate: too high means the schema or prompt is unclear; too low may mean the system is guessing.
- Narrator grounding rate: answers with evidence vs. unsupported claims.
- User feedback: "was this answer trustworthy?"

**Engagement**

- Questions per active user per week.
- 7-day and 30-day retention.
- Board creation and weekly board views.
- Chat sessions per user.
- Repeat questions against the same data source.

**Economics**

- Cost per successful answer.
- LLM tokens per question.
- Gross margin per plan.
- p95 latency by stage.
- Analyst deflection / tickets avoided.

**Reliability**

- Jobs stuck in non-terminal states.
- DLQ depth.
- Pipeline stage failure rate.
- Target database error rate.

### Why now

- **Model quality is finally sufficient.** Structured output and strong SQL generation are available at commodity prices.
- **PostgreSQL and MySQL are the default operational databases.** The addressable data is already queryable; no warehouse migration is required.
- **BI fatigue is real.** Teams have dashboards they do not use and questions they still cannot answer.
- **The security tooling exists.** Read replicas, read-only users, managed Postgres, and standard encryption make safe deployment practical.
- **The interface is natural.** Non-technical operators already know how to ask a question; they do not know how to write a join.

---

## 11. Portfolio summary

### One-paragraph description

> I built WhyQL, a full-stack AI-native analytics platform that turns natural-language questions into validated, read-only SQL against a user's PostgreSQL or MySQL database. The backend is a 15-module Spring Modulith with a Kafka-driven, four-stage job pipeline, a JSqlParser-based SQL safety gate, pgvector schema memory and exemplars, AES-GCM credential encryption, SSRF protection, and GraphQL subscriptions for live progress. The frontend is a Next.js 16 / React 19 workspace with Apollo, ECharts, chat history, dashboards, and six-widget boards. The system is designed around a simple thesis: the model proposes, the system disposes. It treats LLM output as untrusted input, separates evidence from explanation, and degrades enrichment gracefully while failing closed on security.

### Resume bullets

- Designed and built **WhyQL**, a full-stack natural-language analytics platform (Java 21, Spring Boot 4, Spring Modulith, Spring AI, Kafka, PostgreSQL/pgvector, Next.js 16, React 19), spanning 192 backend Java files and 24 frontend TypeScript files.
- Implemented a **four-stage Kafka pipeline** (`query.requested → query.generated → query.executed → analysis.requested`) with symmetric DLQs, durable job state, GraphQL WebSocket progress, and a queue-based architecture that keeps LLM latency off HTTP threads.
- Built a **defense-in-depth SQL safety layer** using JSqlParser: single-statement `SELECT` enforcement, table/column allowlists, hidden-column checks, `LIMIT` requirements, dangerous-function blocking, write-shape rejection, subquery-depth limits, fail-closed handling of unknown AST shapes, a schema-free adapter guard, and engine-enforced read-only transactions.
- Added **schema-grounded RAG** over pgvector with per-table/per-column documents, validated question-to-SQL exemplars, and a local 512-dimensional lexical embedding model built to work around the LLM provider's missing embeddings endpoint.
- Hardened the platform with **AES-GCM-256 credential encryption**, account-password-gated credential reveal, SSRF protection for user-supplied JDBC URLs, zip-bomb limits, opt-in sandboxed DDL loading with unqualified-target enforcement, owner-scoped resolvers, OTP rate limits, and 15-minute JWTs with rotating refresh tokens.
- Built a **Next.js 16 / Apollo workspace** with single-flight token refresh, live job-stage subscriptions, resilient WebSocket auth, multi-section result rendering, ECharts inference, chat history, dashboards, and boards with manual/SQL/question widget modes.
- Wrote **286 backend tests across 50 classes**, including Testcontainers-backed PostgreSQL, MySQL, and Kafka test infrastructure, plus Modulith boundary tests and security-focused unit tests.

### Interview talking points

1. **"Why not just ask the model for SQL?"** Because SQL is executable. A plan is structured, validatable, persistable, and repairable. The plan is the contract.
2. **"How do you make LLM output safe?"** You do not trust it. You constrain the output shape, parse it, validate it against a schema and a policy, execute it read-only with limits, and never feed result rows back into the prompt.
3. **"Why Kafka for a small product?"** Because LLM work is slow, retryable, and bursty. The pipeline gives durable stage handoff, DLQs, and independent scaling without splitting the whole application into microservices.
4. **"What was the hardest bug?"** Either the hosted-Postgres introspection privilege mismatch or the browser token-refresh race. Both were cases where the happy path passed and the real environment failed.
5. **"What would you change?"** Add a transactional outbox and stage idempotency, make the subscription hub multi-node, replace lexical embeddings with a real model, and build a true validator-feedback repair loop.
6. **"What is the business?"** A self-service question layer for the long tail of analytics questions, sold to teams with PostgreSQL/MySQL and no dedicated data team. The moat is trust and workflow, not the model.

### What this project demonstrates

- **System design:** bounded contexts, event-driven stages, durable state, failure isolation, graceful degradation, explicit trade-offs.
- **Security engineering:** least privilege, encryption, SSRF, injection defense, upload hardening, token lifecycle.
- **AI engineering:** prompt contracts, structured output, RAG, grounding, cost and latency control, vendor-gap abstraction.
- **Product engineering:** async UX, live progress, result-size policy, clarification, charts, boards, chat persistence.
- **Business thinking:** ICP, differentiation, pricing, unit economics, GTM, risks, and metrics.

---

## 12. Honest limitations and roadmap

A portfolio document that only lists strengths is a marketing document. These are the real gaps.

### Engineering

| Limitation | Impact | Next step |
|---|---|---|
| **Single-instance WebSocket hub** | A multi-replica deployment will not deliver job events to every node | Kafka or Redis fan-out per node; sticky sessions at the edge |
| **At-least-once stage delivery without a dedup table** | A redelivered event can re-execute a stage | Transactional outbox + `(job_id, stage, attempt)` idempotency key |
| **Legacy self-correction loop appends comments** | It does not actually repair SQL | Replace with validator-feedback re-prompting, capped at two attempts |
| **`findByOwnerUserId` filters in memory** | History queries degrade as jobs grow | Repository-level filtering and pagination |
| **Lexical embeddings** | Weak synonym matching | ONNX or hosted embeddings behind the existing `EmbeddingModel` interface |
| **No distributed tracing** | Hard to diagnose cross-stage latency | OpenTelemetry across HTTP, Kafka, LLM, and JDBC |
| **Result JSON in PostgreSQL** | Large results grow the job table | Retention policy, object storage, summary columns |
| **Prompt injection through schema comments** | A malicious comment could steer query choice within allowed tables | Strip comments, restrict schema text, add review for sensitive sources |
| **No org/team model** | Single-owner scoping only | Organizations, roles, SSO, audit export |
| **No per-tenant quotas** | A heavy user can consume shared LLM capacity | Quotas, budgets, and fair scheduling |

### Product

| Limitation | Impact | Next step |
|---|---|---|
| **PostgreSQL and MySQL only** | Excludes warehouses and other engines | Add profiles behind `EngineProfile` |
| **Read-only by design** | No write-back workflows | Keep it a deliberate boundary; integrate with action systems later |
| **No scheduled refresh** | Boards are snapshots, not live dashboards | Scheduled re-run with freshness indicators |
| **No semantic layer** | Repeated business logic can drift | Metric definitions and join paths per data source |
| **No in-product SQL transparency** | Generated SQL and assumptions are stored in `query_plan_json` but not exposed by GraphQL or the UI, so users cannot inspect the query from the app yet | Add `sql` and `assumptions` fields to `Job` plus a SQL/assumption panel |
| **No collaboration** | Boards and answers are single-owner; there are no team workspaces | Comments, mentions, shared boards, permissions |
| **No mobile experience** | Desktop-first | Responsive pass and a lighter result viewer |

### Business

| Limitation | Impact | Next step |
|---|---|---|
| **No design-partner evidence yet** | Pricing and ICP are hypotheses | Run 20 interviews and 5 paid pilots |
| **No security certification** | Enterprise deals stall | SOC 2 readiness, DPA, penetration test |
| **No public benchmark** | Accuracy claims are hard to compare | Publish a reproducible text-to-SQL evaluation on demo schemas |
| **No usage analytics in-product** | Hard to prove ROI | Workspace-level questions, time-to-answer, and cost dashboards |

The roadmap is deliberately ordered by **risk reduction**, not by feature count: correctness and delivery guarantees first, then scale and observability, then semantic depth, then enterprise readiness.

---

## Appendix A: Key files

| File | Why it matters |
|---|---|
| `README.md` | Canonical overview, stack, security model, setup |
| `backend/src/main/resources/graphql/schema.graphqls` | The GraphQL contract |
| `backend/src/main/resources/application.yaml` | Model, Kafka, pgvector, CORS, management configuration |
| `backend/src/main/java/.../query/service/DefaultQueryService.java` | Generation, routing, RAG retrieval, plan parsing, narration |
| `backend/src/main/java/.../query/prompt/PromptBuilder.java` | The schema-aware prompt and output contract |
| `backend/src/main/java/.../query/validation/SqlValidator.java` | The AST safety gate |
| `backend/src/main/java/.../datasource/adapter/JdbcAdapter.java` | Read-only execution, row caps, type normalization |
| `backend/src/main/java/.../datasource/adapter/profile/PostgresProfile.java` | Real catalog introspection and privilege filtering |
| `backend/src/main/java/.../pipeline/consumer/*.java` | The four pipeline stages |
| `backend/src/main/java/.../jobs/service/JobEventPublisher.java` | Stage topics, DLQ fallback, in-process notifications |
| `backend/src/main/java/.../rag/service/SchemaDocsService.java` | Schema documents and exemplar memory |
| `backend/src/main/java/.../rag/embedding/LexicalEmbeddingModel.java` | The local embedding workaround |
| `backend/src/main/java/.../datasource/service/SsrfGuard.java` | JDBC URL SSRF protection |
| `backend/src/main/java/.../schema/service/SandboxService.java` | Isolated DDL loading |
| `backend/src/main/java/.../auth/service/AuthService.java` | OTP, login, refresh, OAuth |
| `frontend/lib/tokenRefresh.ts` | Single-flight refresh and proactive renewal |
| `frontend/lib/apollo.ts` | HTTP + WebSocket links, auth, error handling |
| `frontend/app/ask/page.tsx` | The main chat workspace and stage timeline |
| `frontend/app/components/ResultView.tsx` | Table/chart rendering and inference |
| `frontend/app/builder/page.tsx` | Six-widget boards |
| `backend/src/test/java/**` | The 286-test suite |

## Appendix B: Glossary

| Term | Meaning |
|---|---|
| **QueryPlan** | The structured intermediate representation returned by the model: primary SQL, explanation, assumptions, clarifying questions, sections |
| **ResultEnvelope** | The stored answer shape: one or more sections, each with a title, size state, row count, and optional table |
| **RAG** | Retrieval-augmented generation: retrieving relevant schema notes and validated exemplars before prompting |
| **Exemplar** | A previously answered question-to-SQL pair, stored only after successful execution, used as a few-shot example |
| **Sandbox** | An isolated `sandbox_<hex>` schema inside the application database where uploaded DDL and seed data are loaded when the opt-in upload path is enabled |
| **SSRF** | Server-side request forgery: tricking the server into connecting to an internal address |
| **DLQ** | Dead-letter queue: a topic that receives events that could not be published to their stage |
| **Modulith** | A Spring module system that enforces bounded contexts inside a single application |
| **Cacheify** | A managed, Redis-compatible store used for OTPs, refresh tokens, and rate limits |
| **pgvector** | A PostgreSQL extension for storing and querying vector embeddings |
| **Job** | The durable unit of work for one question, with a status, owner, plan, result, and timestamps |

## Appendix C: How to read the repository

If you are reviewing this project, the fastest path is:

1. **`README.md`** for the product and stack.
2. **`schema.graphqls`** for the API surface.
3. **`DefaultQueryService` + `PromptBuilder` + `SqlValidator`** for the core engine.
4. **`QueryRequestedConsumer` → `QueryGeneratedConsumer` → `QueryExecutedConsumer` → `AnalysisRequestedConsumer`** for the pipeline.
5. **`JdbcAdapter` + `PostgresProfile`** for real database integration.
6. **`AuthService` + `tokenRefresh.ts`** for the identity and session model.
7. **`ask/page.tsx` + `ResultView.tsx` + `builder/page.tsx`** for the product experience.
8. **`src/test/java`** for the risk-based test strategy.

No environment files or secret values were read while preparing this document. Configuration is described by name and purpose only.

---

*WhyQL is a working full-stack system and an argument: the future of analytics is not a better dashboard, and it is not a chatbot with database credentials. It is a system that can take an ambiguous human question, gather evidence safely, and show its work.*
