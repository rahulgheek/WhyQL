"use client";

import { useState } from "react";
import Link from "next/link";
import { useDataSources, useAddDataSource } from "@/lib/graphql";

/** Canonical JDBC prefix each engine's driver requires. */
const ENGINE_SCHEME: Record<string, string> = {
  POSTGRES: "jdbc:postgresql://",
  MYSQL: "jdbc:mysql://",
};

/**
 * URL prefixes users realistically paste from provider dashboards. Plain
 * postgres:// / postgresql:// / mysql:// strings and the jdbc:postgres://
 * shorthand are converted to the canonical JDBC prefix on submit.
 */
const ENGINE_URL_PREFIXES: Record<string, string[]> = {
  POSTGRES: ["jdbc:postgresql://", "jdbc:postgres://", "postgresql://", "postgres://"],
  MYSQL: ["jdbc:mysql://", "mysql://"],
};

const ENGINE_LABEL: Record<string, string> = {
  POSTGRES: "PostgreSQL",
  MYSQL: "MySQL",
};

export interface UrlCheck {
  level: "ok" | "warn" | "error";
  /** Prose shown under the field; '' when nothing to say. */
  message: string;
}

function matchedPrefix(engine: string, url: string): string | undefined {
  const lower = url.toLowerCase();
  return ENGINE_URL_PREFIXES[engine]?.find((prefix) => lower.startsWith(prefix));
}

/**
 * Converts an accepted provider URL into the exact jdbc: prefix the backend
 * accepts. Mismatched engines are left untouched so validation can explain
 * the problem instead of silently rewriting the URL.
 */
export function normalizeJdbcUrl(engine: string, rawUrl: string): string {
  const url = rawUrl.trim();
  const scheme = ENGINE_SCHEME[engine];
  const prefix = matchedPrefix(engine, url);
  if (!scheme || !prefix) {
    return url;
  }
  return scheme + url.slice(prefix.length);
}

/**
 * Client-side mirror of the backend's datasource checks so obviously broken
 * URLs fail on screen — before a network round-trip returns an exception.
 * Still not authoritative: the backend performs the real connection test.
 */
export function checkJdbcUrl(engine: string, rawUrl: string): UrlCheck {
  const url = rawUrl.trim();
  if (!url) return { level: "error", message: "JDBC URL is required." };

  const scheme = ENGINE_SCHEME[engine];
  if (!scheme) {
    return { level: "error", message: `Unknown engine "${engine}".` };
  }

  const ownPrefix = matchedPrefix(engine, url);
  if (!ownPrefix) {
    const otherEngine = Object.keys(ENGINE_SCHEME).find(
      (candidate) => candidate !== engine && matchedPrefix(candidate, url),
    );
    if (otherEngine) {
      const otherLabel = ENGINE_LABEL[otherEngine] ?? otherEngine;
      const ownLabel = ENGINE_LABEL[engine] ?? engine;
      return {
        level: "error",
        message: `This is a ${otherLabel} URL, but ${ownLabel} is selected. Switch the engine to ${otherLabel}, or change the URL prefix to ${scheme}.`,
      };
    }
    if (url.toLowerCase().startsWith("jdbc:")) {
      const schemeEnd = url.indexOf("://");
      const actual = schemeEnd > 0 ? url.slice(5, schemeEnd + 3) : "unknown-driver";
      return {
        level: "error",
        message: `This URL uses ${actual}, which ${ENGINE_LABEL[engine] ?? engine} does not accept. Expected ${scheme}.`,
      };
    }
    const providerExample = scheme.replace("jdbc:", "");
    return {
      level: "error",
      message: `Must start with ${scheme} — or paste a ${ENGINE_LABEL[engine] ?? engine} URL like ${providerExample}host/database and it will be converted.`,
    };
  }

  const rest = url.slice(ownPrefix.length);
  if (url.includes(" ")) {
    return { level: "error", message: "The URL cannot contain spaces." };
  }

  // Optional "user:pass@" is allowed by the backend regex — discourage it.
  const restNoUserInfo = rest.replace(/^[^/@]*@/, "");
  const hostPort = restNoUserInfo.split(/[/?]/)[0];
  if (!hostPort) {
    return {
      level: "error",
      message: `Missing host: write ${scheme}host[:port]/database.`,
    };
  }
  const [host, port = ""] = hostPort.split(":");
  if (!host) {
    return { level: "error", message: "Missing host — expected something like ep-xxx.aws.neon.tech or localhost." };
  }
  if (port && !/^\d+$/.test(port)) {
    return { level: "error", message: `The port "${port}" is not numeric.` };
  }
  if (port && (Number(port) < 1 || Number(port) > 65535)) {
    return { level: "error", message: `The port ${port} is outside 1–65535.` };
  }

  const path = restNoUserInfo.slice(hostPort.length + 1); // after '/' or '?'
  const database = path.split("?")[0];
  const urlParams = restNoUserInfo.includes("?") ? path.slice(path.indexOf("?") + 1) : "";

  if (/[?&](user|username|password)=/i.test(urlParams)) {
    return {
      level: "warn",
      message: "Credentials are inside the URL — put them in the Username/Password fields instead (stored encrypted; URL params are not).",
    };
  }

  if (!database) {
    return {
      level: "warn",
      message: engine === "POSTGRES"
        ? "No database name after the host — most providers need /<databasename> (PostgreSQL default is usually \"postgres\" or your project's db)."
        : "No database name after the host — MySQL URLs normally need /<databasename>.",
    };
  }

  const isLocal = /^(localhost|127\.\d+\.\d+\.\d+|::1|.*\.local)$/.test(host)
    || isLocalIp(host);
  if (isLocal) {
    return {
      level: "warn",
      message: "Local/private address: reachable only when the app runs with cloud mode OFF (WHYQL_CLOUD_MODE=false) or the host is on the allowlist. Cloud databases (Neon, Supabase, RDS…) need a public hostname.",
    };
  }

  const okMessage = ownPrefix === scheme
    ? "Looks structurally valid — the live connection test runs on submit."
    : `Looks valid — it will be saved with the ${scheme} prefix.`;
  return { level: "ok", message: okMessage };
}

/** Rough private-IP detection for hostnames entered as raw dotted numbers. */
function isLocalIp(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p) || Number(p) > 255)) {
    return false;
  }
  const [a, b] = parts.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export default function DataSourcesPage() {
  const [name, setName] = useState("");
  const [engine, setEngine] = useState("POSTGRES");
  const [jdbcUrl, setJdbcUrl] = useState("jdbc:postgresql://localhost:5432/");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [publicAccess, setPublicAccess] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const { data, loading, error: queryError } = useDataSources();
  const [addDataSource] = useAddDataSource();

  const check = checkJdbcUrl(engine, jdbcUrl);
  const submitBlocked = check.level === "error" || !name || !jdbcUrl.trim();

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    const normalizedUrl = normalizeJdbcUrl(engine, jdbcUrl);
    setJdbcUrl(normalizedUrl);
    try {
      await addDataSource({
        variables: {
          name,
          engine,
          jdbcUrl: normalizedUrl,
          username: publicAccess ? null : username || null,
          password: publicAccess ? null : password || null,
        },
      });
      setSuccess("Data source added. Connection was tested before saving.");
      setName("");
      setUsername("");
      setPassword("");
      setPublicAccess(false);
    } catch (err: any) {
      setError(err.message || "Failed to add data source");
    }
  }

  return (
    <div className="min-h-screen bg-paper-deep">
      <main className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10 animate-fade-in lg:flex-row lg:py-12">
        <div className="min-w-0 flex-1">
          <header className="mb-8">
            <p className="font-code text-[10px] uppercase tracking-[0.18em] text-ink-soft">
              Workspace / Connections
            </p>
            <h1 className="mt-2 font-display text-[34px] font-bold leading-none tracking-[-0.04em] text-ink">
              Data sources
            </h1>
            <p className="mt-3 max-w-xl text-[13px] leading-6 text-ink-soft">
              Connect a database so you can ask questions against it. WhyQL only
              ever runs read-only queries.
            </p>
          </header>

          <div className="grid gap-6 lg:grid-cols-2 items-start">
            <form
              onSubmit={handleAdd}
              className="space-y-4 rounded-2xl border border-rule bg-paper p-6 shadow-[0_24px_60px_-48px_rgba(10,31,51,0.45)]"
            >
              <div className="flex items-center justify-between border-b border-rule pb-4">
                <h3 className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
                  Add a connection
                </h3>
                <span className="font-code text-[9px] uppercase tracking-[0.14em] text-clay">
                  Read-only
                </span>
              </div>
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-[12px] leading-5 text-red-700">
                  {error}
                </div>
              )}
              {success && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[12px] leading-5 text-emerald-700">
                  {success}
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-ink">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input-refined"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-ink">
                  Engine
                </label>
                <select
                  value={engine}
                  onChange={(e) => setEngine(e.target.value)}
                  className="input-refined"
                >
                  <option value="POSTGRES">PostgreSQL</option>
                  <option value="MYSQL">MySQL</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-ink">
                  JDBC URL
                </label>
                <input
                  type="text"
                  required
                  value={jdbcUrl}
                  onChange={(e) => setJdbcUrl(e.target.value)}
                  placeholder={
                    ENGINE_SCHEME[engine] + "host[:port]/database"
                  }
                  className={`input-refined ${check.level === "error" ? "is-error" : ""}`}
                />
                {check.message && (
                  <p
                    className={`mt-1.5 text-xs ${
                      check.level === "error"
                        ? "text-red-700"
                        : check.level === "warn"
                          ? "text-amber-700"
                          : "text-emerald-700"
                    }`}
                  >
                    {check.message}
                  </p>
                )}
              </div>
              <div className="rounded-lg border border-rule bg-paper-deep/40 px-3 py-2.5">
                <label htmlFor="public-access" className="flex cursor-pointer items-start gap-2.5">
                  <input
                    id="public-access"
                    type="checkbox"
                    checked={publicAccess}
                    onChange={(e) => setPublicAccess(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-forest"
                  />
                  <span className="text-[12px] leading-5 text-ink-soft">
                    <span className="block font-semibold text-ink">
                      Public database — no username or password
                    </span>
                    Check this when the database allows anonymous or
                    unauthenticated read access.
                  </span>
                </label>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <label htmlFor="datasource-username" className="mb-1.5 block text-[12px] font-semibold text-ink">
                    Username <span className="font-normal text-ink-soft">(optional)</span>
                  </label>
                  <input
                    id="datasource-username"
                    type="text"
                    value={username}
                    disabled={publicAccess}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={publicAccess ? "Not required" : ""}
                    className="input-refined disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
                <div>
                  <label htmlFor="datasource-password" className="mb-1.5 block text-[12px] font-semibold text-ink">
                    Password <span className="font-normal text-ink-soft">(optional)</span>
                  </label>
                  <input
                    id="datasource-password"
                    type="password"
                    value={password}
                    disabled={publicAccess}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={publicAccess ? "Not required" : ""}
                    className="input-refined disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:opacity-50"
                disabled={submitBlocked}
              >
                Test &amp; Add
              </button>
              {check.level === "error" && !!name && (
                <p className="text-xs text-ink-soft">
                  Fix the URL problem above to enable testing.
                </p>
              )}
            </form>

            <div className="rounded-2xl border border-rule bg-paper p-6 shadow-[0_24px_60px_-48px_rgba(10,31,51,0.45)]">
              <div className="mb-4 flex items-center justify-between border-b border-rule pb-4">
                <h3 className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
                  Your data sources
                </h3>
                <span className="font-code text-[9px] uppercase tracking-[0.14em] text-ink-soft">
                  {(data as any)?.dataSources?.length ?? 0} connected
                </span>
              </div>
              {loading ? (
                <p className="text-[13px] text-ink-soft animate-gentle-pulse">Loading…</p>
              ) : queryError ? (
                <p className="text-[13px] text-red-700">{queryError.message}</p>
              ) : (data as any)?.dataSources?.length === 0 ? (
                <p className="rounded-lg border border-dashed border-rule bg-paper-deep/40 px-3.5 py-6 text-center text-xs leading-5 text-ink-soft">
                  Nothing yet — the manual on the right shows exactly what to paste.
                </p>
              ) : (
                <ul className="space-y-2">
                  {(data as any)?.dataSources?.map((ds: any) => (
                    <li
                      key={ds.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-rule bg-paper-deep/40 px-3.5 py-3 text-sm transition hover:border-clay/30 hover:bg-cream/50"
                    >
                      <div>
                        <div className="font-medium text-ink">{ds.name}</div>
                        <div className="font-code text-[10px] uppercase tracking-[0.1em] text-ink-soft">
                          {ds.engine} · {ds.sandbox ? "sandbox" : "live"}
                        </div>
                      </div>
                      <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        <ConnectionManual engine={engine} />
      </main>
    </div>
  );
}

const EXAMPLES: { label: string; url: string; note: string }[] = [
  {
    label: "Local MySQL (your machine)",
    url: "jdbc:mysql://localhost:3306/your_db",
    note: "Username root is common locally. Works only with the app in local mode.",
  },
  {
    label: "Neon (cloud PostgreSQL)",
    url: "jdbc:postgresql://ep-xyz123.eu-central-1.aws.neon.tech/neondb",
    note: "Copy the host from the Neon dashboard 'Connection Details' and append /databasename. Username/password from the same page.",
  },
  {
    label: "Supabase (cloud PostgreSQL)",
    url: "jdbc:postgresql://aws-0-<region>.pooler.supabase.com:6543/postgres",
    note: "Use the pooled connection string; database is called 'postgres'. Username looks like postgres.<projectref>.",
  },
  {
    label: "AWS RDS (PostgreSQL)",
    url: "jdbc:postgresql://mydb.abc123xyz.eu-north-1.rds.amazonaws.com:5432/mydb",
    note: "The RDS 'Endpoint' is the host; the 'Database name' you set on creation goes after / (default postgres).",
  },
  {
    label: "Cloud MySQL (generic)",
    url: "jdbc:mysql://mydb.abc123.ap-south-1.rds.amazonaws.com:3306/mydb",
    note: "Same shape as local; only host/port differ. If the provider disables direct connections, allow your IP in their console.",
  },
];

function ConnectionManual({ engine }: { engine: string }) {
  const scheme = ENGINE_SCHEME[engine] ?? "jdbc:postgresql://";
  return (
    <aside className="w-full shrink-0 lg:w-[360px]">
      <div className="sticky top-24 space-y-5 rounded-2xl border border-rule bg-paper p-5 text-sm shadow-[0_24px_60px_-48px_rgba(10,31,51,0.45)]">
        <div className="space-y-1 border-b border-rule pb-4">
          <p className="font-code text-[9px] uppercase tracking-[0.16em] text-clay">
            Reference
          </p>
          <h3 className="mt-1 font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            Connection manual
          </h3>
          <p className="text-xs leading-5 text-ink-soft">
            What actually works — and how to read the error when it does not.
          </p>
        </div>

        <div className="space-y-2">
          <h4 className="mb-1.5 font-code text-[9px] uppercase tracking-[0.16em] text-clay">
            The formula ({engine === "MYSQL" ? "MySQL" : "PostgreSQL"})
          </h4>
          <div className="rounded-lg border border-rule bg-paper-deep/60 p-3">
            <code className="font-mono text-xs text-forest">
              {scheme}HOST[:PORT]/DATABASE
            </code>
          </div>
          <ul className="mt-2 space-y-1 text-xs text-ink-soft list-disc pl-4">
            <li>HOST — the public hostname from your provider, or <code className="font-mono text-ink">localhost</code> for your machine
            </li>
            <li>PORT — optional if standard: 5432 is Postgres default, 3306 is MySQL default
            </li>
            <li>DATABASE — the name after the <code className="font-mono text-ink">/</code>; leaving it empty usually fails
            </li>
            <li>
              Engine selected on the form must match the URL prefix
              ({scheme.startsWith("jdbc:postgresql") ? " jdbc:postgresql://" : " jdbc:mysql://"} here)
            </li>
            <li>
              Plain provider URLs such as <code className="font-mono text-ink">postgres://</code>,
              <code className="font-mono text-ink">postgresql://</code> and
              <code className="font-mono text-ink">mysql://</code> are converted to the JDBC prefix on save
            </li>
            <li>
              Username/Password belong in the two fields below the URL — never attach
              <code className="font-mono text-ink"> user=…</code> or password values into the URL itself
            </li>
            <li>
              Public/anonymous databases: tick <em className="text-ink">Public database</em> and leave
              the credential fields empty
            </li>
          </ul>
        </div>

        <div className="space-y-2">
          <h4 className="mb-1.5 font-code text-[9px] uppercase tracking-[0.16em] text-clay">
            Valid examples
          </h4>
          <ul className="space-y-2.5">
            {EXAMPLES.map((ex) => (
              <li key={ex.label} className="rounded-lg border border-rule bg-paper-deep/30 p-3 transition hover:border-clay/40">
                <p className="mb-1 text-xs font-medium text-ink">{ex.label}</p>
                <p className="break-all rounded-md border border-rule bg-paper px-2.5 py-1.5 font-mono text-[11px] text-clay">
                  {ex.url}
                </p>
                <p className="mt-1.5 text-[11px] leading-5 text-ink-soft">{ex.note}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <h4 className="mb-1.5 font-code text-[9px] uppercase tracking-[0.16em] text-clay">
            Not valid
          </h4>
          <ul className="space-y-1.5 text-xs text-ink-soft">
            <li><code className="font-mono text-red-600">jdbc:sqlserver://host/db</code> — only PostgreSQL and MySQL URLs are supported</li>
            <li><code className="font-mono text-red-600">{scheme}host</code> — no <code className="font-mono text-ink">/database</code> part</li>
            <li><code className="font-mono text-red-600">jdbc:postgresql://host/db</code> chosen while engine = MySQL (scheme must match)</li>
            <li><code className="font-mono text-red-600">{scheme}localhost:3306/db</code> for a <em className="text-ink">cloud</em> database — localhost is your own machine, the app cannot reach its DB until it runs in local mode</li>
          </ul>
        </div>

        <div className="space-y-2">
          <h4 className="mb-1.5 font-code text-[9px] uppercase tracking-[0.16em] text-clay">
            Errors and what they confess
          </h4>
          <ul className="space-y-1.5 text-xs text-ink-soft">
            <li><b className="text-ink">Username or password was rejected</b> — the server answered but refused the login: wrong password, wrong username, or the account does not exist. On Neon/Supabase, reset the password from the dashboard and paste carefully (no quotes, no spaces).</li>
            <li><b className="text-ink">Database does not exist</b> — the host is right but the name after <code className="font-mono text-ink">/</code> is wrong.</li>
            <li><b className="text-ink">Could not reach the database server</b> — wrong host/port, the provider blocks your IP (add it to their IP allowlist), or the database is paused (Neon free tiers scale to zero).</li>
            <li><b className="text-ink">Host name could not be resolved</b> — typo in the host, or you pasted only part of it.</li>
            <li><b className="text-ink">Host resolves to a blocked (internal) address</b> — you pointed at a private/localhost address while the app runs in cloud mode; run locally or allowlist the host.</li>
            <li><b className="text-ink">URL scheme does not match the engine</b> — postgres URL with engine MySQL or vice versa.</li>
          </ul>
        </div>

        <p className="border-t border-rule pt-3 text-xs leading-5 text-ink-soft">
          The database user only needs <b className="text-ink">read</b> access — WhyQL is read-only by design
          ({""}
          <Link href="/ask" className="font-semibold text-forest hover:underline">
            try a question
          </Link>
          ). A read-only role is safer and satisfies the superuser warning.
        </p>
      </div>
    </aside>
  );
}
