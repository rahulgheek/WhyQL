"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useDashboard,
  useRemoveDashboardCard,
  useDataSources,
  useChatSessions,
  useDeleteChatSession,
  useRenameChatSession,
} from "@/lib/graphql";
import {
  revealCredentials,
  updateCredentials,
  testConnection,
  DatasourceApiError,
} from "@/lib/datasourceApi";
import { adoptPassword, adoptPasswordInit, AuthApiError } from "@/lib/auth";
import ResultView from "@/app/components/ResultView";

interface DashboardReply {
  dashboard: {
    id: string;
    jobId: string;
    question: string;
    engine: string;
    createdAt: string;
    result: {
      columns: { name: string; typeName: string }[];
      rows: unknown[];
      truncated: boolean;
    } | null;
  }[];
}

interface DataSourcesReply {
  dataSources: {
    id: string;
    name: string;
    engine: string;
    sandbox: boolean;
    createdAt: string;
  }[];
}

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "chats", label: "Chats" },
  { key: "connections", label: "Connections" },
  { key: "saved", label: "Saved" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const SESSIONS_PAGE_SIZE = 10;

export default function DashboardPage() {
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("overview");
  const [sessionPage, setSessionPage] = useState(0);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [busySessionId, setBusySessionId] = useState<string | null>(null);

  // Shared data: counts serve the overview, lists serve the tabs.
  const { data: cardsReply, loading: cardsLoading, refetch: refetchCards } = useDashboard();
  const { data: sourcesReply } = useDataSources();
  const { data: sessionsReply, loading: sessionsLoading, refetch: refetchSessions } =
    useChatSessions(sessionPage, SESSIONS_PAGE_SIZE);

  const [removeCard] = useRemoveDashboardCard();
  const [removeSession] = useDeleteChatSession();
  const [renameSession] = useRenameChatSession();

  const cards = (cardsReply as DashboardReply | undefined)?.dashboard ?? [];
  const sources = (sourcesReply as DataSourcesReply | undefined)?.dataSources ?? [];
  const sessionsPageData = (sessionsReply as
    | {
        chatSessions?: {
          items: {
            id: string;
            title?: string | null;
            dataSourceId?: string | null;
            messageCount: number;
            updatedAt: string;
          }[];
          total: number;
          size: number;
          hasNext: boolean;
        };
      }
    | undefined)?.chatSessions;
  const sessions = sessionsPageData?.items ?? [];

  async function handleRemove(cardId: string) {
    setRemovingId(cardId);
    try {
      await removeCard({ variables: { id: cardId } });
      await refetchCards();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Failed to remove card");
    } finally {
      setRemovingId(null);
    }
  }

  async function handleDeleteSession(id: string) {
    if (!window.confirm("Delete this chat and all of its messages?")) return;
    setBusySessionId(id);
    try {
      await removeSession({ variables: { id } });
      await refetchSessions();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Failed to delete chat");
    } finally {
      setBusySessionId(null);
    }
  }

  async function handleRename(id: string) {
    const title = renameTitle.trim();
    if (!title) {
      setRenamingId(null);
      return;
    }
    setBusySessionId(id);
    try {
      await renameSession({ variables: { id, title } });
      await refetchSessions();
      setRenamingId(null);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Failed to rename chat");
    } finally {
      setBusySessionId(null);
    }
  }

  function openSession(sessionId: string) {
    router.push(`/ask?session=${sessionId}`);
  }

  return (
    <div className="min-h-screen bg-paper-deep">
      <main className="mx-auto max-w-6xl px-6 py-10 animate-fade-in">
        <header className="mb-7">
          <p className="font-code text-[10px] uppercase tracking-[0.18em] text-ink-soft">
            Workspace / Overview
          </p>
          <h1 className="mt-2 font-display text-[34px] font-bold leading-none tracking-[-0.04em] text-ink">
            Dashboard
          </h1>
          <p className="mt-3 text-[13px] leading-6 text-ink-soft">
            Your workspace at a glance — chats, connections and pinned answers.
          </p>
        </header>

        {/* ── Tab bar ── */}
        <div className="mb-7 inline-flex rounded-xl border border-rule bg-paper p-1 shadow-sm">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={
                "rounded-lg px-4 py-1.5 text-[12px] font-semibold transition " +
                (tab === t.key
                  ? "bg-forest text-paper shadow-sm shadow-forest/20"
                  : "text-ink-soft hover:text-ink")
              }
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "overview" && (
          <OverviewTab
            cards={cards}
            sources={sources}
            sessions={sessions}
            sessionsTotal={sessionsPageData?.total ?? 0}
            sessionsLoading={sessionsLoading}
            openSession={openSession}
          />
        )}

        {tab === "chats" && (
          <ChatsTab
            sessions={sessions}
            sessionsPageData={sessionsPageData}
            loading={sessionsLoading}
            page={sessionPage}
            onPage={setSessionPage}
            renamingId={renamingId}
            renameTitle={renameTitle}
            setRenameTitle={setRenameTitle}
            startRename={(s) => {
              setRenamingId(s.id);
              setRenameTitle(s.title ?? "");
            }}
            cancelRename={() => setRenamingId(null)}
            submitRename={handleRename}
            deleteSession={handleDeleteSession}
            openSession={openSession}
            busySessionId={busySessionId}
          />
        )}

        {tab === "connections" && <ConnectionsTab sources={sources} />}

        {tab === "saved" && (
          <SavedTab
            cards={cards}
            loading={cardsLoading}
            onHide={handleRemove}
            removingId={removingId}
          />
        )}
      </main>
    </div>
  );
}

// ─── Overview ────────────────────────────────────────────────────────────────

function OverviewTab({
  cards,
  sources,
  sessions,
  sessionsTotal,
  sessionsLoading,
  openSession,
}: {
  cards: DashboardReply["dashboard"];
  sources: DataSourcesReply["dataSources"];
  sessions: { id: string; title?: string | null; messageCount: number; updatedAt: string }[];
  sessionsTotal: number;
  sessionsLoading: boolean;
  openSession: (id: string) => void;
}) {
  const stats = [
    {
      label: "Data sources",
      value: sources.length,
      hint: "connected databases",
    },
    {
      label: "Chats",
      value: sessionsTotal,
      hint: "saved conversations",
    },
    {
      label: "Saved cards",
      value: cards.length,
      hint: "pinned answers",
    },
  ];

  return (
    <div className="space-y-7">
      <div className="grid gap-4 md:grid-cols-3">
        {stats.map((s) => (
          <div
            key={s.label}
            className="rounded-2xl border border-rule bg-paper p-5 shadow-[0_20px_50px_-44px_rgba(10,31,51,0.5)] transition hover:border-clay/40"
          >
            <p className="font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft">
              {s.label}
            </p>
            <p className="mt-2 font-display text-[38px] font-extrabold leading-none tracking-[-0.04em] text-forest">
              {s.value}
            </p>
            <p className="mt-2 text-xs text-ink-soft">{s.hint}</p>
          </div>
        ))}
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            Recent chats
          </h2>
          <Link href="/ask" className="text-xs font-semibold text-forest hover:underline">
            Start a new one →
          </Link>
        </div>
        {sessionsLoading ? (
          <div className="h-16 flex items-center text-ink-soft text-sm animate-gentle-pulse">
            Loading chats…
          </div>
        ) : sessions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-rule bg-paper p-5 text-sm text-ink-soft">
            No conversations yet — ask your first question from{" "}
            <Link href="/ask" className="font-semibold text-forest hover:underline">
              Ask
            </Link>
            .
          </p>
        ) : (
          <ul className="space-y-2">
            {sessions.slice(0, 3).map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => openSession(s.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-rule bg-paper px-4 py-3 text-left transition hover:border-clay/40 hover:bg-cream/40"
                >
                  <span className="truncate text-sm font-medium text-ink">
                    {s.title || "Untitled chat"}
                  </span>
                  <span className="shrink-0 font-code text-[10px] text-ink-soft">
                    {s.messageCount} messages • {formatWhen(s.updatedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            Connections
          </h2>
          <Link
            href="/datasources"
            className="text-xs font-semibold text-forest hover:underline"
          >
            Manage credentials →
          </Link>
        </div>
        {sources.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-rule bg-paper p-5 text-sm text-ink-soft">
            No databases yet.{" "}
            <Link href="/datasources" className="font-semibold text-forest hover:underline">
              Add a data source
            </Link>
            .
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {sources.map((ds) => (
              <span
                key={ds.id}
                className="rounded-full border border-rule bg-paper px-3 py-1.5 text-xs text-ink shadow-sm"
              >
                {ds.name}
                <span className="ml-1.5 font-code text-[10px] text-ink-soft">({ds.engine})</span>
                {ds.sandbox && (
                  <span className="text-emerald-700 ml-1.5">sandbox</span>
                )}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ─── Chats ───────────────────────────────────────────────────────────────────

function ChatsTab({
  sessions,
  sessionsPageData,
  loading,
  page,
  onPage,
  renamingId,
  renameTitle,
  setRenameTitle,
  startRename,
  cancelRename,
  submitRename,
  deleteSession,
  openSession,
  busySessionId,
}: {
  sessions: { id: string; title?: string | null; dataSourceId?: string | null; messageCount: number; updatedAt: string }[];
  sessionsPageData?: { hasNext: boolean; total: number; size: number } | null;
  loading: boolean;
  page: number;
  onPage: (p: number) => void;
  renamingId: string | null;
  renameTitle: string;
  setRenameTitle: (t: string) => void;
  startRename: (s: { id: string; title?: string | null }) => void;
  cancelRename: () => void;
  submitRename: (id: string) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  openSession: (id: string) => void;
  busySessionId: string | null;
}) {
  const total = sessionsPageData?.total ?? 0;
  const size = sessionsPageData?.size ?? SESSIONS_PAGE_SIZE;
  const lastPage = size > 0 ? Math.max(0, Math.ceil(total / size) - 1) : 0;

  return (
    <div className="space-y-4">
      {loading ? (
        <div className="h-40 flex items-center justify-center text-ink-soft animate-gentle-pulse">
          Loading chats…
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-rule bg-paper p-10 text-center">
          <p className="mb-5 text-sm text-ink-soft">
            Nothing saved yet. Every conversation continues automatically — even
            after a refresh or restart.
          </p>
          <Link
            href="/ask"
            className="inline-flex items-center gap-2 rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep"
          >
            Start your first chat
          </Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {sessions.map((s) => (
            <li
              key={s.id}
              className="rounded-xl border border-rule bg-paper px-4 py-3 transition hover:border-clay/40 hover:bg-cream/30"
            >
              {renamingId === s.id ? (
                <div className="flex items-center gap-2">
                  <input
                    autoFocus
                    value={renameTitle}
                    onChange={(e) => setRenameTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void submitRename(s.id);
                      if (e.key === "Escape") cancelRename();
                    }}
                    className="input-refined text-sm flex-1"
                    placeholder="Chat name"
                  />
                  <button
                    type="button"
                    onClick={() => void submitRename(s.id)}
                    className="rounded-md bg-forest px-3 py-1.5 text-xs font-semibold text-paper transition hover:bg-forest-deep"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={cancelRename}
                    className="text-xs text-ink-soft hover:text-ink px-2"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => openSession(s.id)}
                    className="min-w-0 text-left flex-1"
                  >
                    <p className="text-sm font-medium text-ink truncate">
                      {s.title || "Untitled chat"}
                    </p>
                    <p className="text-xs text-ink-soft mt-0.5">
                      {s.messageCount} messages • {formatWhen(s.updatedAt)}
                    </p>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openSession(s.id)}
                      className="rounded-md border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink transition hover:border-ink/20 hover:bg-cream"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => startRename(s)}
                      className="rounded-md border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink transition hover:border-ink/20 hover:bg-cream"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSession(s.id)}
                      disabled={busySessionId === s.id}
                      className="rounded-md border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink-soft transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                    >
                      {busySessionId === s.id ? "…" : "Delete"}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Paging controls — one bounded window per request. */}
      {total > size && (
        <div className="flex items-center justify-center gap-4 text-xs text-ink-soft">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
            className="rounded-lg border border-rule bg-paper px-3 py-1.5 transition hover:border-ink/20 hover:bg-cream disabled:opacity-40"
          >
            ← Newer
          </button>
          <span>
            Page {page + 1} of {lastPage + 1}
          </span>
          <button
            type="button"
            disabled={page >= lastPage || !(sessionsPageData?.hasNext ?? false)}
            onClick={() => onPage(page + 1)}
            className="rounded-lg border border-rule bg-paper px-3 py-1.5 transition hover:border-ink/20 hover:bg-cream disabled:opacity-40"
          >
            Older →
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Connections: password manager ──────────────────────────────────────────

function ConnectionsTab({ sources }: { sources: DataSourcesReply["dataSources"] }) {
  if (sources.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-rule bg-paper p-10 text-center">
        <p className="mb-5 text-sm text-ink-soft">
          No connections yet — add one from the data sources page.
        </p>
        <Link
          href="/datasources"
          className="inline-flex items-center gap-2 rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep"
        >
          Add a data source
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="mb-3 rounded-xl border border-rule bg-paper px-4 py-3 text-xs leading-5 text-ink-soft">
        Passwords are stored encrypted (AES-GCM) and stay hidden behind
        <span className="font-mono text-ink"> ••••••••</span>. Revealing one requires
        re-entering your account password.
      </p>
      {sources.map((ds) => (
        <ConnectionRow key={ds.id} ds={ds} />
      ))}
    </div>
  );
}

type ConnectionPanel = null | "edit" | "reveal";

function ConnectionRow({ ds }: { ds: DataSourcesReply["dataSources"][number] }) {
  const [panel, setPanel] = useState<ConnectionPanel>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [jdbcUrl, setJdbcUrl] = useState("");
  const [updateAccountPassword, setUpdateAccountPassword] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [revealed, setRevealed] = useState<{
    jdbcUrl: string;
    username: string;
    password: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  // Adopt flow: OAuth-only accounts must set a local password (email OTP)
  // before the reveal gate can ever match one. After adoption we reveal
  // immediately with the freshly chosen password.
  const [adoptPhase, setAdoptPhase] = useState<"none" | "ready" | "sent">("none");
  const [adoptCode, setAdoptCode] = useState("");
  const [adoptNewPassword, setAdoptNewPassword] = useState("");
  const [adoptConfirm, setAdoptConfirm] = useState("");

  const isSandbox = ds.sandbox;

  async function runTest() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await testConnection(ds.id);
      setFeedback({
        ok: true,
        text:
          res.warnings.length > 0
            ? `Connection OK — ${res.warnings.join(" ")}`
            : "Connection OK",
      });
    } catch (err) {
      setFeedback({ ok: false, text: errorText(err, "Connection test failed") });
    } finally {
      setBusy(false);
    }
  }

  async function runUpdate() {
    if (!updateAccountPassword) {
      setFeedback({ ok: false, text: "Enter your account password to confirm." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await updateCredentials(
        ds.id,
        {
          username: username.trim() || null,
          password: password.trim() || null,
          jdbcUrl: jdbcUrl.trim() || null,
        },
        updateAccountPassword,
      );
      setFeedback({
        ok: true,
        text:
          res.warnings.length > 0
            ? `Credentials updated — ${res.warnings.join(" ")}`
            : "Credentials updated and connection re-tested OK",
      });
      setPanel(null);
      setUsername("");
      setPassword("");
      setJdbcUrl("");
      setUpdateAccountPassword("");
    } catch (err) {
      setFeedback({ ok: false, text: errorText(err, "Credential update failed") });
    } finally {
      setBusy(false);
    }
  }

  async function runReveal() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await revealCredentials(ds.id, accountPassword);
      setRevealed({
        jdbcUrl: res.jdbcUrl ?? "—",
        username: res.username ?? "—",
        password: res.password ?? "(none stored)",
      });
      setAccountPassword("");
      setAdoptPhase("none");
    } catch (err) {
      if (err instanceof DatasourceApiError && err.code === "NO_ACCOUNT_PASSWORD") {
        // OAuth-only account: offer the adopt-a-password flow right here.
        setAdoptPhase("ready");
        setFeedback({
          ok: false,
          text: "Your account signs in via Google/GitHub — set a local password below, then reveal works.",
        });
      } else {
        setFeedback({ ok: false, text: errorText(err, "Reveal failed") });
      }
      setRevealed(null);
    } finally {
      setBusy(false);
    }
  }

  async function runAdoptInit() {
    setBusy(true);
    setFeedback(null);
    try {
      await adoptPasswordInit();
      setAdoptPhase("sent");
      setFeedback(null);
    } catch (err) {
      setFeedback({ ok: false, text: errorText(err, "Could not send the code") });
    } finally {
      setBusy(false);
    }
  }

  async function runAdoptSubmit() {
    if (adoptNewPassword.length < 8) {
      setFeedback({ ok: false, text: "Password must be at least 8 characters." });
      return;
    }
    if (adoptNewPassword !== adoptConfirm) {
      setFeedback({ ok: false, text: "Passwords don't match." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await adoptPassword(adoptCode.trim(), adoptNewPassword);
      // Adopted! Reveal right away with the fresh password.
      const res = await revealCredentials(ds.id, adoptNewPassword);
      setRevealed({
        jdbcUrl: res.jdbcUrl ?? "—",
        username: res.username ?? "—",
        password: res.password ?? "(none stored)",
      });
      setAdoptPhase("none");
      setAdoptCode("");
      setAdoptNewPassword("");
      setAdoptConfirm("");
      setAccountPassword("");
      setFeedback({ ok: true, text: "Password set — revealed below." });
    } catch (err) {
      const msg =
        err instanceof AuthApiError && err.code === "PASSWORD_ALREADY_SET"
          ? "You already have a password — use Reveal directly."
          : err instanceof AuthApiError && err.code === "RESEND_LIMIT_EXCEEDED"
            ? "Too many code requests — try again later."
            : err instanceof AuthApiError && err.code === "INVALID_OTP"
              ? "The code doesn't match — check the email."
              : err instanceof AuthApiError && err.code === "OTP_EXPIRED"
                ? "Code expired — request a new one."
                : errorText(err, "Could not set the password");
      setFeedback({ ok: false, text: msg });
    } finally {
      setBusy(false);
    }
  }

  function switchPanel(target: ConnectionPanel) {
    setPanel((prev) => (prev === target ? null : target));
    setRevealed(null);
    setFeedback(null);
    setAccountPassword("");
    setUpdateAccountPassword("");
    setAdoptPhase("none");
    setAdoptCode("");
    setAdoptNewPassword("");
    setAdoptConfirm("");
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-rule bg-paper shadow-[0_20px_50px_-44px_rgba(10,31,51,0.5)]">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-paper-deep/30 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">
            {ds.name}
            <span className="ml-2 font-code text-[10px] uppercase tracking-[0.1em] text-ink-soft">
              ({ds.engine})
            </span>
            {isSandbox && (
              <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                sandbox
              </span>
            )}
          </p>
          <p className="mt-0.5 font-mono text-xs text-ink-soft">
            password: <span className="tracking-widest">••••••••</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => void runTest()}
            disabled={busy}
            className="rounded-md border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink transition hover:border-ink/20 hover:bg-cream disabled:opacity-50"
          >
            {busy ? "…" : "Test"}
          </button>
          <button
            type="button"
            onClick={() => switchPanel("edit")}
            disabled={isSandbox}
            title={isSandbox ? "Sandbox sources have no stored credentials" : undefined}
            className="rounded-md border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink transition hover:border-ink/20 hover:bg-cream disabled:opacity-40"
          >
            Update
          </button>
          <button
            type="button"
            onClick={() => switchPanel("reveal")}
            disabled={isSandbox}
            title={isSandbox ? "Sandbox sources have no stored credentials" : undefined}
            className="rounded-md border border-amber-300 bg-paper px-3 py-1.5 text-xs font-medium text-amber-700 transition hover:bg-amber-50 disabled:opacity-40"
          >
            Reveal
          </button>
        </div>
      </div>

      {panel === "edit" && (
        <div className="space-y-2 border-t border-rule bg-paper-deep/20 px-4 pb-4 pt-3">
          <p className="text-xs leading-5 text-ink-soft">
            Confirm with your WhyQL account password, then edit what should
            change — blanks keep the stored values, and the merged connection
            is tested before anything is saved.
          </p>
          <input
            type="password"
            value={updateAccountPassword}
            onChange={(e) => setUpdateAccountPassword(e.target.value)}
            className="input-refined text-sm"
            placeholder="Account password (required)"
          />
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="input-refined text-sm"
            placeholder="Username (optional)"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input-refined text-sm"
            placeholder="New database password (optional, stored encrypted)"
          />
          <input
            value={jdbcUrl}
            onChange={(e) => setJdbcUrl(e.target.value)}
            className="input-refined text-sm font-mono"
            placeholder="JDBC URL (optional)"
          />
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => void runUpdate()}
              disabled={busy || !updateAccountPassword}
              className="rounded-lg bg-forest px-4 py-2 text-xs font-semibold text-paper transition hover:bg-forest-deep disabled:opacity-50"
            >
              {busy ? "Testing & saving…" : "Save credentials"}
            </button>
            <button
              type="button"
              onClick={() => switchPanel(null)}
              className="text-xs text-ink-soft hover:text-ink px-3 py-2"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {panel === "reveal" && (
        <div className="space-y-2 border-t border-rule bg-paper-deep/20 px-4 pb-4 pt-3">
          {adoptPhase === "none" && (
            <>
              <p className="text-xs leading-5 text-ink-soft">
                Confirm it&apos;s you — enter your WhyQL account password.
              </p>
              <input
                type="password"
                autoFocus
                value={accountPassword}
                onChange={(e) => setAccountPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void runReveal()}
                className="input-refined text-sm"
                placeholder="Account password"
              />
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void runReveal()}
                  disabled={busy || !accountPassword}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {busy ? "Verifying…" : "Reveal"}
                </button>
                <button
                  type="button"
                  onClick={() => switchPanel(null)}
                  className="text-xs text-ink-soft hover:text-ink px-3 py-2"
                >
                  Cancel
                </button>
              </div>
            </>
          )}

          {adoptPhase === "ready" && (
            <div className="space-y-2">
              <p className="text-xs leading-5 text-ink-soft">
                We&apos;ll email a 6-digit code to your account address. Verify
                it below to choose a local password — after that, reveal works
                with it (and you can also sign in with email + password).
              </p>
              <button
                type="button"
                onClick={() => void runAdoptInit()}
                disabled={busy}
                className="rounded-lg bg-forest px-4 py-2 text-xs font-semibold text-paper transition hover:bg-forest-deep disabled:opacity-50"
              >
                {busy ? "Sending…" : "Email me a code"}
              </button>
            </div>
          )}

          {adoptPhase === "sent" && (
            <div className="space-y-2">
              <p className="text-xs leading-5 text-ink-soft">
                Code sent to your email. Enter it with the password you want to
                adopt.
              </p>
              <input
                inputMode="numeric"
                maxLength={6}
                value={adoptCode}
                onChange={(e) => setAdoptCode(e.target.value.replace(/\D/g, ""))}
                className="input-refined text-sm tracking-widest"
                placeholder="6-digit code"
              />
              <input
                type="password"
                value={adoptNewPassword}
                onChange={(e) => setAdoptNewPassword(e.target.value)}
                className="input-refined text-sm"
                placeholder="New password (min 8 characters)"
              />
              <input
                type="password"
                value={adoptConfirm}
                onChange={(e) => setAdoptConfirm(e.target.value)}
                className="input-refined text-sm"
                placeholder="Confirm new password"
              />
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void runAdoptSubmit()}
                  disabled={busy || adoptCode.length !== 6 || !adoptNewPassword}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {busy ? "Setting…" : "Set password & reveal"}
                </button>
                <button
                  type="button"
                  onClick={() => switchPanel("reveal")}
                  className="text-xs text-ink-soft hover:text-ink px-3 py-2"
                >
                  Back
                </button>
              </div>
            </div>
          )}
          {revealed && (
            <div className="mt-2 p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs font-mono space-y-1">
              <p>
                <span className="text-amber-700">url:</span>{" "}
                <span className="break-all text-ink">{revealed.jdbcUrl}</span>
              </p>
              <p>
                <span className="text-amber-700">username:</span>{" "}
                <span className="text-ink">{revealed.username}</span>
              </p>
              <p className="flex items-center gap-2 flex-wrap">
                <span className="text-amber-700">password:</span>{" "}
                <span className="text-ink break-all">{revealed.password}</span>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(revealed.password)}
                  className="text-clay hover:text-forest font-sans"
                >
                  copy
                </button>
              </p>
            </div>
          )}
        </div>
      )}

      {feedback && (
        <div
          className={
            "border-t border-rule px-4 pb-3 pt-2 text-xs " +
            (feedback.ok ? "bg-emerald-50/60 text-emerald-700" : "bg-red-50/60 text-red-700")
          }
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}

function errorText(err: unknown, fallback: string): string {
  if (err instanceof DatasourceApiError) {
    if (err.code === "WRONG_ACCOUNT_PASSWORD") return "Account password is incorrect.";
    if (err.code === "REVEAL_RATE_LIMITED")
      return "Too many reveal attempts — wait a few minutes.";
    if (err.code === "NO_ACCOUNT_PASSWORD")
      return "Your account signs in via OAuth and has no local password yet.";
    return err.message;
  }
  return err instanceof Error ? err.message : fallback;
}

// ─── Saved cards ─────────────────────────────────────────────────────────────

function SavedTab({
  cards,
  loading,
  onHide,
  removingId,
}: {
  cards: DashboardReply["dashboard"];
  loading: boolean;
  onHide: (cardId: string) => Promise<void>;
  removingId: string | null;
}) {
  if (loading) {
    return (
      <div className="h-64 flex items-center justify-center text-ink-soft animate-gentle-pulse">
        Loading your cards…
      </div>
    );
  }
  if (cards.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-rule bg-paper p-12 text-center">
        <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-cream text-clay">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><rect x="7" y="7" width="10" height="10" rx="1" ry="1" />
          </svg>
        </div>
        <p className="mx-auto mb-5 max-w-xs text-sm leading-6 text-ink-soft">
          No saved cards yet. Ask a question and hit
          <span className="mx-1 font-medium text-ink">Save to dashboard</span>
          on a completed result to pin it here.
        </p>
        <Link
          href="/ask"
          className="inline-flex items-center gap-2 rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 12h-4l3 3 4-4-8-9-8 9 3 4 4-4" />
          </svg>
          Ask a question
        </Link>
      </div>
    );
  }
  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {cards.map((card) => (
        <div
          key={card.id}
          className="flex flex-col overflow-hidden rounded-2xl border border-rule bg-paper shadow-[0_20px_50px_-44px_rgba(10,31,51,0.5)] transition hover:border-clay/40"
        >
          <div className="flex items-start justify-between gap-3 border-b border-rule bg-paper-deep/30 p-4">
            <div>
              <p className="text-sm font-medium text-ink leading-snug">
                {card.question}
              </p>
              <p className="text-xs text-ink-soft mt-1.5">
                {card.engine ? `${card.engine} • ` : ""}
                {card.createdAt
                  ? new Date(card.createdAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onHide(card.id)}
              disabled={removingId === card.id}
              className="rounded-md border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink-soft transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
              title="Remove from dashboard"
            >
              {removingId === card.id ? "…" : "Remove"}
            </button>
          </div>
          <div className="p-4 flex-1">
            <ResultView result={card.result} defaultView="table" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Shared bits ─────────────────────────────────────────────────────────────

function formatWhen(iso: string): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor((Date.now() - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
