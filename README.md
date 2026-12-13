# WhyQL

**Ask your data why.** WhyQL is a full-stack, AI-powered self-service analytics platform: point it at a database, ask questions in plain English, and get real SQL answers — tables, charts, multi-section results, and an AI narrative explaining *what the data shows and why it matters*.

```
"How did revenue trend after the March pricing change?"      →  [BARS: last 12 weeks revenue]
"Why did orders drop in Q3 but not in August?"               →  [sections + AI analysis]
```

## What it does

| | |
|---|---|
| 🔌 **Connect** | Register a PostgreSQL or MySQL datasource via JDBC URL (credentials stored encrypted). Or ingest a schema from SQL DDL, Prisma, Liquibase XML, Java `@Entity` zips, or a GitHub repo. |
| 💬 **Ask** | Chat-style UI (Next.js 16 + Apollo). Each question becomes an async **job** that runs through a multi-stage pipeline. |
| 🧠 **Generate** | A schema-aware LLM prompt (Groq, temperature 0) with only the *relevant* schema rows, SQL dialect hints, business glossary, RAG-recalled schema docs, and past question→SQL exemplars. Result data never enters prompts — it's untrusted. |
| 🛡️ **Validate & execute** | Generated SQL is validated (jsqlparser), run against the user's actual database through a dialect-aware JDBC adapter with execution limits and sandboxing. |
| 📊 **Answer** | Results stream back live via GraphQL subscriptions. Large results are auto-segmented into sized sections (rows → count fallback), rendered as tables, bars, lines, or pies. |
| 🗂️ **Keep** | Save answers to your dashboard, or build boards (dashboards) whose widgets stay live — each widget can be SQL, a table, or a natural-language *question*. |

## How it works

Every question is an event-driven pipeline. Each stage topic has a symmetric DLQ topic, so failed publishes are never silently dropped. Kafka is the default transport; set `BROKER_ENABLED=true` to use the hosted Rust Event Broker instead (no Kafka cluster needed).

```
askQuestion (GraphQL mutation)
      │
      ▼
 query.requested ──▶ GENERATING ──▶ query.generated ──▶ VALIDATING
      │                  (LLM)          │                    │
      ▼                                     ▼                  ▼
 job created                        QUERY_REQUESTED_DLQ?    executing
      ▼                                     │
 execution ──▶ query.executed ──▶ ANALYZING ──▶ analysis.requested ──▶ COMPLETED
      │
      ▼
 jobUpdates (GraphQL subscription → frontend, live stage + progress streaming)
```

The backend is a [Spring Modulith](https://docs.spring.io/spring-modulith/) with 15 bounded contexts (`auth`, `datasource`, `schema`, `rag`, `query`, `jobs`, `pipeline`, `chat`, `board`, `dashboard`, `analysis`, `visualization`, `audit`, `integration`, `shared`); stage events travel between modules over Kafka, or over the hosted Rust Event Broker when `BROKER_ENABLED=true`.

## Stack

**Backend** — Java 21 · Spring Boot 4 · Spring Modulith · Spring AI (Groq / OpenAI-compatible) · Spring GraphQL (queries, mutations, `graphql-transport-ws` subscriptions) · Kafka (KRaft) or the hosted Rust Event Broker (HTTP + SSE) · PostgreSQL + Flyway · Redis-compatible Cacheify memory (OTP + refresh tokens + rate limiting) · pgvector (RAG embeddings) · Resilience4j (circuit breaker / retry / rate limiter on all LLM calls) · Micrometer + Prometheus

**Frontend** — Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Apollo Client (HTTP + graphql-ws) · ECharts · Three.js (landing visuals)

**Testing** — Testcontainers (PostgreSQL, MySQL, Kafka) · JUnit 5

## Security model

- **JWT access tokens** + opaque refresh tokens in Redis; OTP email verification (Brevo SMTP / MailHog in dev); Redis-backed rate limiting on auth flows
- **OAuth2 login** (Google / GitHub) with a strict `return-to-` URL allowlist; token pair returned in the URL fragment
- **SSRF guard** on user-supplied JDBC URLs (blocklist of internal/metadata hosts in cloud mode, plus an allowlist override)
- **Credentials encrypted at rest**; datasources expose an "unmask" action that is itself rate-limited
- **Prompt injection surface minimized**: only schema text enters prompts; result rows are treated as untrusted and rendered, never re-fed to the LLM
- Generated SQL validated before execution, with per-datasource execution limits and sandbox introspection

## Getting started

Prereqs: **Docker** (Compose is auto-started by Spring Boot), **Java 21**, **Node 20+**.

```bash
# 1. Backend
cd backend
# create backend/.env with GROQ_API_KEY, MAIL_*, OAuth client ids (see table below)
./mvnw spring-boot:run      # Postgres+pgvector, Kafka, MailHog via compose; Cacheify via .env
                            # (Kafka container is unused when BROKER_ENABLED=true)

# 2. Frontend
cd frontend
npm install
npm run dev                 # http://localhost:3000
```

Backend GraphQL endpoint: `http://localhost:8081/graphql` · GraphiQL: `/graphiql` · MailHog UI: `http://localhost:8025` · Prometheus metrics: `/actuator/prometheus`

### Production runtime

`./mvnw spring-boot:run` is the development path: it keeps Maven and Spring
Boot DevTools in the process tree, which can add several hundred MB of
resident memory. On a server, build the jar and run it directly:

```bash
cd backend
./mvnw -DskipTests package
java -Xms256m -Xmx512m \
  -XX:MaxMetaspaceSize=192m -XX:ReservedCodeCacheSize=64m -Xss512k \
  -XX:+UseG1GC -XX:MaxGCPauseMillis=200 -XX:+ExitOnOutOfMemoryError \
  -jar target/whyql-0.0.1-SNAPSHOT.jar
```

Use roughly half of the container/host RAM for `-Xmx` (512m on a 1 GB
server, 1g on 2 GB) and leave the rest for metaspace, code cache, threads,
and native buffers. Set `SPRING_DOCKER_COMPOSE_ENABLED=false` on the server
so Spring Boot never starts the development Postgres/Kafka/MailHog
containers.

The backend reads `.env` from the process working directory (`backend/`).
`springdotenv.directory` in `application.yaml` pins that to `${user.dir}`;
override it with `SPRINGDOTENV_DIRECTORY` if the jar is launched elsewhere.
A missing `.env` fails startup with the resolved directory instead of a
confusing missing-`JWT_SECRET` error. Set
`SPRINGDOTENV_IGNORE_IF_MISSING=true` only when every value comes from real
environment variables.

The Actuator health endpoint is deliberately local-only: database, Redis,
and mail probes are disabled, and Boot 4.1 has no Kafka health indicator, so
a platform health check does not open connections to managed services.
Kafka topic creation is a one-time startup action.

### Pipeline transport: Kafka or hosted Rust Event Broker

Kafka remains the default. To run the stage pipeline over the
[hosted Rust Event Broker](https://rust-event-broker.bot-keep.xyz) instead, set:

```bash
BROKER_ENABLED=true
BROKER_URL=https://rust-event-broker.bot-keep.xyz
BROKER_API_KEY=eb_live_...
```

`BROKER_API_KEY` is sent only as an `Authorization: Bearer ...` header — never
as a query parameter, and never logged. Keep it in the gitignored `backend/.env`.
Request a WhyQL-scoped key with create, publish, and consume rights on the
`whyql.*` topics; rotate any key that has been pasted into chat or shared.

Logical stage names are namespaced on the broker:

| Logical stage | Broker topic | DLQ | Consumer group |
|---|---|---|---|
| `query.requested` | `whyql.query.requested` | `whyql.query.requested.dlq` | `whyql-query-requested` |
| `query.generated` | `whyql.query.generated` | `whyql.query.generated.dlq` | `whyql-query-generated` |
| `query.executed` | `whyql.query.executed` | `whyql.query.executed.dlq` | `whyql-query-executed` |
| `analysis.requested` | `whyql.analysis.requested` | `whyql.analysis.requested.dlq` | `whyql-analysis-requested` |
| `schema.ingestion.requested` | `whyql.schema.ingestion.requested` | `whyql.schema.ingestion.requested.dlq` | — (provisioned, not consumed yet) |

Startup creates these topics idempotently (a `409 already exists` is success)
and fails fast when the key is rejected. Publish failures retry network errors,
`429`, and `5xx` with exponential backoff and jitter, then fall back to the
stage DLQ; `400`, `401`, `403`, `404`, and `413` are not retried.

`BROKER_CONSUMER_MODE=group` (default) joins one consumer group per stage, so
several backend instances split the work and each event is acked only after its
handler succeeds. The lease defaults to five minutes so a slow LLM or query
stage is not redelivered mid-flight; raise `BROKER_ACK_TIMEOUT_MS` if your
slowest stage can exceed it. `stream` uses SSE for a single subscriber and is
intended for one instance only. `BROKER_CONSUMER_ID` pins the worker id;
otherwise a host + random suffix is used.

Run the backend normally — it is both producer and consumer:

```bash
cd backend
./mvnw spring-boot:run
```

The live broker smoke test is opt-in and skips when the key is absent:

```bash
cd backend
BROKER_API_KEY=eb_live_... ./mvnw -Dtest=BrokerLiveIntegrationTest test
```

The broker caps event payloads at about 1 MiB. WhyQL result sections are
size-limited, but very wide results can approach that cap; a `413` is not
retried and falls back to the DLQ for inspection.

### Environment variables (backend/.env)

| Variable | Purpose |
|---|---|
| `GROQ_API_KEY` | LLM chat model (OpenAI-compatible endpoint) |
| `MAIL_HOST` / `MAIL_PORT` / `MAIL_USERNAME` / `MAIL_PASSWORD` / `MAIL_FROM` | SMTP for OTP mails (MailHog defaults in dev) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth2 login |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | OAuth2 login |
| `WHYQL_CLOUD_MODE` | `true` (default) enables the SSRF guard on user JDBC URLs |
| `WHYQL_ALLOWLIST` | Extra hosts the SSRF guard may permit |
| `DB_NAME` / `DB_USER` / `DB_PASSWORD` | App database for Compose (use `SPRING_DATASOURCE_*` outside Compose) |
| `SPRING_DATASOURCE_URL` / `..._USERNAME` / `..._PASSWORD` | App database outside Compose; use `sslmode=verify-ca` on Aiven (CA auto-appended) |
| `SPRING_DATA_REDIS_URL` / `CACHEIFY_ENABLED` / `CACHEIFY_NAMESPACE` | Cacheify Redis-compatible connection (RESP URL with the `rk_` key as password) |
| `KAFKA_BOOTSTRAP`, `SERVER_PORT` | Kafka broker / backend port (defaults `localhost:9092`, `8081`) |
| `SPRING_KAFKA_SECURITY_PROTOCOL` / `SPRING_KAFKA_PROPERTIES_SASL_*` | Kafka SASL/TLS for managed brokers (CA auto-injected from `certificate/`) |
| `BROKER_ENABLED` / `BROKER_URL` / `BROKER_API_KEY` | `true` sends the stage pipeline over the hosted Rust Event Broker instead of Kafka (key required) |
| `BROKER_TOPIC_PREFIX` / `BROKER_CONSUMER_GROUP_PREFIX` / `BROKER_CONSUMER_MODE` | Broker namespacing (default `whyql`) and consumer mode (`group`; `stream` = single instance) |
| `BROKER_CONSUMER_ID` / `BROKER_ACK_TIMEOUT_MS` / `BROKER_POLL_*` / `BROKER_MAX_RETRIES` / `BROKER_RETRY_BASE_DELAY_MS` | Optional broker worker id, lease, polling, and retry tuning |
| `SPRING_DOCKER_COMPOSE_ENABLED` | `true` starts `compose.yaml`; `false` for cloud-only deployments |
| `DB_POOL_MAX` / `DB_POOL_MIN` | Hikari connection-pool cap (defaults `8` / `2`) |
| `SPRING_GRAPHQL_GRAPHIQL_ENABLED` | `false` disables the GraphiQL schema explorer in production |
| `WHYQL_CORS_ALLOWED_ORIGINS` / `WHYQL_OAUTH_RETURN_TO` | Frontend origin and OAuth callback allowlist |
| `WHYQL_SANDBOX_UPLOAD_ENABLED` | Opt-in SQL-file upload (default `false`) |

Frontend overrides (see `frontend/.env.example`): `NEXT_PUBLIC_API_URL` (defaults to `http://localhost:8081`) and `FRONTEND_CORS_ALLOWED_ORIGINS` (origins allowed to call the Next.js app itself; the backend's API allowlist remains `WHYQL_CORS_ALLOWED_ORIGINS`).

## Testing

```bash
cd backend && ./mvnw test    # Testcontainers-based integration suites (no .env leakage: dotenv is disabled under Surefire)
```

Tests pin their own secrets with `@DynamicPropertySource` and prove the JDBC adapter works on **both** PostgreSQL and MySQL, plus Kafka pipeline behavior. The hosted-broker smoke test is skipped unless `BROKER_API_KEY` is set:

```bash
cd backend && BROKER_API_KEY=eb_live_... ./mvnw -Dtest=BrokerLiveIntegrationTest test
```

## Project layout

```
backend/
  src/main/java/com/whyql/whyql/     Spring Modulith — 15 bounded-context modules
  src/main/java/com/whyql/whyql/shared/broker/  Rust Event Broker HTTP/SSE client
  src/main/resources/graphql/        schema.graphqls (canonical API contract)
  src/main/resources/db/migration/   Flyway migrations (schema owner; Hibernate only validates)
  compose.yaml                       dev infra: pgvector, Kafka, MailHog (Cacheify provides Redis)
frontend/
  app/                               Next.js App Router pages + components
  lib/                               Apollo, auth/token refresh, GraphQL client
```

## Roadmap

- Local ONNX embeddings model (Groq exposes no embeddings endpoint; currently lexical embeddings over pgvector)
- Expanded generated-SQL validation
- More engines behind the `EngineProfile` dialect abstraction
