"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Pencil,
  Pin,
  Plus,
  Search,
  Send,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  useAskQuestion,
  useChatMessages,
  useChatSessions,
  useCreateChatSession,
  useDataSources,
  useDeleteChatSession,
  useJob,
  useJobUpdates,
  useRenameChatSession,
  useSaveToDashboard,
  type ChatMessagePageView,
  type ChatSessionView,
  type JobView,
  type ResultSectionView,
} from "@/lib/graphql";
import {
  MAX_SESSION_WIDGETS,
  loadSessionWidgets,
  removeSessionWidget,
  saveSessionWidget,
  type SessionWidget,
} from "@/lib/sessionWidgets";
import ResultView, {
  type ChartState,
  resolveChartState,
} from "@/app/components/ResultView";

interface AskQuestionReply {
  askQuestion?: { jobId: string; status: string };
}

export interface DataSourcesReply {
  dataSources: { id: string; name: string; engine: string }[];
}

interface ChatMessage {
  /** Locally unique message id. */
  id: string;
  role: "user" | "assistant";
  /** User: the question. Assistant: the displayed question echo. */
  text: string;
  /** Assistant only: the linked pipeline job. */
  jobId?: string;
}

let localMsgId = 0;
function nextMsgId(): string {
  return `m-${Date.now()}-${localMsgId++}`;
}

const SESSIONS_PAGE_SIZE = 12;

export default function AskPage() {
  return (
    <Suspense
      // Load-bearing during prerender: useSearchParams below opts its tree
      // into client rendering, so removing this boundary would break SSG.
      fallback={
        <div className="flex h-[calc(100dvh-4rem)] items-center justify-center bg-paper-deep text-[13px] text-ink-soft animate-gentle-pulse">
          Loading workspace…
        </div>
      }
    >
      <AskPageContent />
    </Suspense>
  );
}

function AskPageContent() {
  const router = useRouter();

  // ── Thread state ────────────────────────────────────────────────────────────
  // ?session=<id> resumes a saved conversation; the first ask of a fresh page
  // creates one lazily and its id is mirrored back into the URL.
  const searchParams = useSearchParams();
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    searchParams.get("session"),
  );
  // Title override; the fallback derives from the sidebar list (never let the
  // raw session id leak into the UI).
  const [activeSessionTitleOverride, setActiveSessionTitleOverride] = useState<
    string | null
  >(null);
  const [creatingSession, setCreatingSession] = useState(false);
  const [creatingError, setCreatingError] = useState("");

  // ── Chat history (backwards paged, page 0 = newest window) ─────────────────
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [historyPagesLoaded, setHistoryPagesLoaded] = useState(0);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // ── Sidebar sessions (paged; pages accumulate for one scrolling list) ───────
  const [sessionPagesLoaded, setSessionPagesLoaded] = useState(0);
  const [sessions, setSessions] = useState<ChatSessionView[]>([]);
  const [sessionsHasNext, setSessionsHasNext] = useState(false);

  const [input, setInput] = useState("");
  const [dataSourceId, setDataSourceId] = useState("");
  const [sendError, setSendError] = useState("");
  const [widgets, setWidgets] = useState<SessionWidget[]>([]);

  const [askQuestion, askState] = useAskQuestion();
  const [createChatSession] = useCreateChatSession();
  const [renameChatSession] = useRenameChatSession();
  const [deleteChatSession] = useDeleteChatSession();
  const { data: datasourcesData, loading: dsLoading } = useDataSources();
  const { data: sessionsData, loading: sessionsLoading } = useChatSessions(
    sessionPagesLoaded,
    SESSIONS_PAGE_SIZE,
  );
  // Backwards paged server history: page 0 = newest window, ascending order.
  const { data: chatHistoryData, loading: historyLoading } = useChatMessages(
    activeSessionId,
    historyPagesLoaded,
    30,
  );

  const releasingLoadRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const datasources = (datasourcesData as DataSourcesReply | undefined)?.dataSources ?? [];

  useEffect(() => {
    setWidgets(loadSessionWidgets());
  }, []);

  // ── Sidebar: merge each sessions page (dedup by id) ────────────────────────
  const sessionsPage = (sessionsData as
    | { chatSessions?: { items: ChatSessionView[]; hasNext: boolean } }
    | undefined)?.chatSessions;
  useEffect(() => {
    if (!sessionsPage) return;
    setSessionsHasNext(sessionsPage.hasNext);
    setSessions((prev) => {
      const seen = new Set(prev.map((s) => s.id));
      return [...prev, ...sessionsPage.items.filter((s) => !seen.has(s.id))];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsData]);

  // Going back to "New chat" resets the sidebar pagination to the newest page,
  // so a just-created conversation appears at the top.
  function backToPageZero() {
    setSessions([]);
    setSessionsHasNext(false);
    setSessionPagesLoaded(0);
  }

  // Resuming a saved thread auto-selects the data source it was asked on —
  // the composer stays disabled ("Select a data source first") otherwise,
  // which reads as "send is broken" on exactly the reopen-a-thread path.
  useEffect(() => {
    if (!activeSessionId || dataSourceId) return;
    const active = sessions.find((s) => s.id === activeSessionId);
    if (active?.dataSourceId) setDataSourceId(active.dataSourceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, sessions]);

  // ── Transcript: merge pages (dedup by id) ──────────────────────────────────
  // NOTE: activeSessionId also changes during the lazy session creation on
  // the first send — clearing messages on that change wipes the bubbles the
  // user just sent (the "send is broken" bug). Clears therefore happen only
  // in the explicit openSession()/newChat() transitions below.
  const historyPage = (chatHistoryData as { chatMessages?: ChatMessagePageView } | undefined)
    ?.chatMessages;
  useEffect(() => {
    if (!historyPage || !activeSessionId) return;
    if (releasingLoadRef.current === `${activeSessionId}-${historyPage.page}`) return;
    releasingLoadRef.current = `${activeSessionId}-${historyPage.page}`;
    setHasOlderMessages(historyPage.hasNext);
    const mapped = historyPage.items.map((m) => ({
      id: m.id,
      role: m.role === "USER" ? ("user" as const) : ("assistant" as const),
      text: m.text ?? "",
      jobId: m.jobId ?? undefined,
    }));
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      return [...mapped.filter((m) => !seen.has(m.id)), ...prev];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatHistoryData, activeSessionId]);

  async function loadOlder() {
    if (!activeSessionId || loadingOlder) return;
    setLoadingOlder(true);
    setHistoryPagesLoaded((p) => p + 1);
    // The effect above prepends; release the button on the next data tick.
    setTimeout(() => setLoadingOlder(false), 800);
  }

  async function loadOlderSessions() {
    if (!sessionsHasNext || sessionsLoading) return;
    setSessionPagesLoaded((p) => p + 1);
  }

  // ── Sidebar actions ─────────────────────────────────────────────────────────
  function openSession(id: string) {
    if (id === activeSessionId) return;
    setActiveSessionId(id);
    const known = sessions.find((s) => s.id === id);
    setActiveSessionTitleOverride(known?.title ?? null);
    setMessages([]);
    setHistoryPagesLoaded(0);
    setHasOlderMessages(false);
    // Facets of the page above read ?session= — keep the URL shareable.
    router.replace(`/ask?session=${id}`, { scroll: false });
  }

  function newChat() {
    setActiveSessionId(null);
    setActiveSessionTitleOverride(null);
    setMessages([]);
    setHistoryPagesLoaded(0);
    setHasOlderMessages(false);
    setSendError("");
    setCreatingError("");
    backToPageZero();
    router.replace("/ask", { scroll: false });
  }

  async function handleRename(id: string, title: string) {
    const current = sessions.find((s) => s.id === id)?.title ?? "";
    const next = (title || "").trim();
    if (!next || next === current) return;
    try {
      await renameChatSession({ variables: { id, title: next } });
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: next } : s)));
      if (id === activeSessionId) setActiveSessionTitleOverride(next);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Renaming the thread failed");
    }
  }

  async function handleDelete(id: string) {
    try {
      await deleteChatSession({ variables: { id } });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Deleting the thread failed");
      return;
    }
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (id === activeSessionId) newChat();
  }

  // Follow the newest message like a chat.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  // ── Sending ─────────────────────────────────────────────────────────────────
  async function send(questionText: string) {
    const text = questionText.trim();
    if (!text || !dataSourceId) return;
    setSendError("");
    setInput("");

    const pendingId = nextMsgId();
    setMessages((prev) => [
      ...prev,
      { id: nextMsgId(), role: "user", text },
      { id: pendingId, role: "assistant", text },
    ]);

    try {
      // Lazy session: the first ask of a fresh page opens one and every ask
      // of this thread rides the same id into the pipeline.
      let sessionId = activeSessionId;
      if (!sessionId) {
        setCreatingSession(true);
        const created = await createChatSession({
          variables: { title: text.slice(0, 60), dataSourceId },
        });
        sessionId =
          (created.data as
            | { createChatSession?: { id?: string } }
            | null)?.createChatSession?.id ?? null;
        setCreatingSession(false);
        if (!sessionId) {
          setCreatingError("Couldn't create a chat session — asking anyway.");
        } else {
          setActiveSessionId(sessionId);
          setActiveSessionTitleOverride(text.slice(0, 60));
          router.replace(`/ask?session=${sessionId}`, { scroll: false });
        }
      }

      const res = await askQuestion({
        variables: {
          input: {
            dataSourceId,
            question: text,
            ...(sessionId ? { chatSessionId: sessionId } : {}),
          },
        },
      });
      const jobId =
        (res.data as AskQuestionReply | null)?.askQuestion?.jobId ?? null;
      setMessages((prev) =>
        prev.map((m) => (m.id === pendingId ? { ...m, jobId: jobId ?? undefined } : m)),
      );
      if (!jobId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingId
              ? { ...m, jobId: undefined, text }
              : m,
          ),
        );
      }
    } catch (err) {
      // Remove the pending bubble and surface the failure inline.
      setMessages((prev) => prev.filter((m) => m.id !== pendingId));
      setSendError(err instanceof Error ? err.message : "Failed to submit question");
    }
  }

  function handlePin(saved: SessionWidget[]) {
    setWidgets(saved);
  }

  const showEmptyState = messages.length === 0;

  return (
    <div className="h-[calc(100dvh-4rem)] overflow-hidden bg-paper-deep px-4 py-4 lg:px-6 lg:py-5">
      <div className="mx-auto flex h-full max-w-[1400px] items-stretch gap-4 lg:gap-5">
        {/* ── Left sidebar: sessions ── */}
        <Sidebar
          sessions={sessions}
          loading={sessionsLoading && sessions.length === 0}
          hasNext={sessionsHasNext}
          activeSessionId={activeSessionId}
          hasUnsavedDraft={activeSessionId === null && (creatingSession || messages.length > 0)}
          onNewChat={newChat}
          onOpen={openSession}
          onRename={handleRename}
          onDelete={handleDelete}
          onLoadOlder={loadOlderSessions}
        />

        {/* ── Center: the chat ── */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-rule bg-paper shadow-[0_30px_80px_-60px_rgba(10,31,51,0.6)]">
          <div className="flex flex-shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-3.5 lg:px-5">
            <div className="min-w-0 flex-1">
              <p className="font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft">
                Thread
              </p>
              <h1 className="mt-0.5 truncate font-display text-[17px] font-semibold tracking-[-0.02em] text-ink">
                {activeSessionId
                  ? activeSessionTitleOverride
                    ? activeSessionTitleOverride
                    : (sessions.find((s) => s.id === activeSessionId)?.title ?? "Untitled thread")
                  : creatingSession
                    ? "Starting a new thread…"
                    : "New conversation"}
              </h1>
              <p className="truncate text-[11px] text-ink-soft">
                {activeSessionId
                  ? "Auto-saved — reopen anytime from the sidebar or dashboard."
                  : "Answers auto-save to a thread after your first ask."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Data source"
                value={dataSourceId}
                onChange={(e) => setDataSourceId(e.target.value)}
                className="input-refined w-[160px] text-xs sm:w-auto sm:max-w-[220px]"
              >
                <option value="" disabled>
                  {dsLoading ? "Loading…" : "Data source"}
                </option>
                {datasources.map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {ds.name} ({ds.engine})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={newChat}
                disabled={activeSessionId === null && (creatingSession || messages.length > 0)}
                className="inline-flex items-center gap-1 rounded-lg border border-rule bg-paper px-2.5 py-2 text-[11px] font-medium text-ink-soft transition hover:border-ink/20 hover:bg-cream hover:text-ink disabled:opacity-40 md:hidden"
                aria-label="New chat"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                New
              </button>
            </div>
          </div>

          {showEmptyState ? (
            historyLoading && activeSessionId ? (
              <div className="flex flex-1 items-center justify-center text-[13px] text-ink-soft animate-gentle-pulse">
                Loading conversation…
              </div>
            ) : (
              <EmptyState onPick={send} disabled={!dataSourceId} />
            )
          ) : (
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 lg:px-6">
              {hasOlderMessages && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={loadOlder}
                    disabled={loadingOlder}
                    className="rounded-full border border-rule bg-paper px-4 py-1.5 text-[11px] font-medium text-ink-soft transition hover:border-ink/20 hover:bg-cream hover:text-ink disabled:opacity-50"
                  >
                    {loadingOlder ? "Loading…" : "Load older messages"}
                  </button>
                </div>
              )}
              {messages.map((m) =>
                m.role === "user" ? (
                  <UserBubble key={m.id} text={m.text} />
                ) : (
                  <AssistantBubble
                    key={m.id}
                    message={m}
                    onPin={handlePin}
                    pinDisabled={widgets.length >= MAX_SESSION_WIDGETS}
                    onReAsk={send}
                  />
                ),
              )}
              <div ref={bottomRef} />
            </div>
          )}

          {sendError && (
            <div className="mx-4 mb-2 flex-shrink-0 rounded-lg border border-red-200 bg-red-50 p-3 text-[13px] text-red-700 lg:mx-5">
              {sendError}
            </div>
          )}

          {creatingError && (
            <div className="mx-4 mb-2 flex-shrink-0 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 lg:mx-5">
              {creatingError}
            </div>
          )}

          {widgets.length > 0 && (
            <PinnedStrip widgets={widgets} onRemove={(id) => setWidgets(removeSessionWidget(id))} />
          )}

          <div className="flex-shrink-0 border-t border-rule bg-paper px-4 py-4 lg:px-5">
            <Composer
              value={input}
              onChange={setInput}
              onSend={send}
              disabled={!dataSourceId || askState.loading}
              disabledHint={!dataSourceId ? "Select a data source first" : undefined}
            />
          </div>
        </main>
      </div>
    </div>
  );
}

// ─── Left sidebar ────────────────────────────────────────────────────────────

function Sidebar({
  sessions,
  loading,
  hasNext,
  hasUnsavedDraft,
  activeSessionId,
  onNewChat,
  onOpen,
  onRename,
  onDelete,
  onLoadOlder,
}: {
  sessions: ChatSessionView[];
  loading: boolean;
  hasNext: boolean;
  activeSessionId: string | null;
  hasUnsavedDraft: boolean;
  onNewChat: () => void;
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  onLoadOlder: () => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = query.trim()
    ? sessions.filter((s) =>
        (s.title ?? "").toLowerCase().includes(query.trim().toLowerCase()),
      )
    : sessions;

  return (
    <aside className="hidden w-[280px] shrink-0 flex-col overflow-hidden rounded-2xl border border-rule bg-paper shadow-[0_30px_80px_-60px_rgba(10,31,51,0.6)] md:flex">
      <div className="flex-shrink-0 space-y-3 border-b border-rule px-4 pb-4 pt-5">
        <div className="flex items-center justify-between">
          <p className="font-code text-[9px] uppercase tracking-[0.18em] text-ink-soft">
            Threads
          </p>
          <span className="font-code text-[9px] text-clay">
            {sessions.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onNewChat}
          disabled={hasUnsavedDraft}
          title={hasUnsavedDraft ? "Finish or clear this draft first" : undefined}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-forest px-3 py-2.5 text-[12px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          New chat
        </button>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft/60"
            aria-hidden
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search threads…"
            className="input-refined pl-8 text-xs"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-ink-soft animate-gentle-pulse">
            Loading threads…
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-4 py-10 text-center text-[11px] leading-relaxed text-ink-soft/80">
            {query.trim() ? "No thread matches." : "No saved threads yet. Your first ask starts one."}
          </p>
        ) : (
          <nav className="space-y-0.5">
            {filtered.map((session) => {
              const isActive = session.id === activeSessionId;
              const label = session.title || "Untitled thread";
              return (
                <div
                  key={session.id}
                  className={`group flex items-center rounded-lg transition ${
                    isActive ? "bg-cream" : "hover:bg-paper-deep/70"
                  }`}
                >
                  {isActive && (
                    <span className="ml-1.5 h-5 w-0.5 rounded-full bg-clay" aria-hidden />
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen(session.id)}
                    className={`min-w-0 flex-1 px-3 py-2 text-left ${isActive ? "" : "pl-3.5"}`}
                    title={label}
                  >
                    <p
                      className={`truncate text-[12.5px] ${
                        isActive ? "font-medium text-ink" : "text-ink-soft"
                      }`}
                    >
                      {label}
                    </p>
                    <p className="truncate font-code text-[9px] uppercase tracking-[0.08em] text-ink-soft/70">
                      {session.messageCount} message{session.messageCount === 1 ? "" : "s"}
                    </p>
                  </button>
                  <span className="flex items-center pr-1.5">
                    <button
                      type="button"
                      aria-label={`Rename "${label}"`}
                      onClick={() => {
                        const next = window.prompt("Rename thread", label);
                        if (next !== null) void onRename(session.id, next);
                      }}
                      className="rounded-md p-1 text-ink-soft/70 opacity-0 transition hover:bg-cream hover:text-ink group-hover:opacity-100"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete "${label}"`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete "${label}"? This permanently removes its messages.`,
                          )
                        ) {
                          void onDelete(session.id);
                        }
                      }}
                      className="rounded-md p-1 text-ink-soft/70 opacity-0 transition hover:bg-red-50 hover:text-red-700 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </span>
                </div>
              );
            })}
            {hasNext && !query.trim() && (
              <button
                type="button"
                onClick={onLoadOlder}
                className="w-full py-2.5 text-center text-[11px] text-ink-soft transition hover:text-ink"
              >
                Load older threads
              </button>
            )}
          </nav>
        )}
      </div>

      <Link
        href="/dashboard"
        className="flex flex-shrink-0 items-center gap-2 border-t border-rule px-4 py-3.5 text-[11px] font-medium text-ink-soft transition hover:bg-paper-deep/60 hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        Back to dashboard
      </Link>
    </aside>
  );
}

// ─── Chat primitives (unchanged behavior, restyled pane) ─────────────────────

function EmptyState({ onPick, disabled }: { onPick: (q: string) => void; disabled: boolean }) {
  const suggestions = [
    "How many tables are there?",
    "What tables do I have?",
    "Top 5 products by total sales",
    "Monthly revenue for the last 12 months",
  ];
  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center animate-fade-in">
      <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-cream text-clay">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </div>
      <p className="font-code text-[9px] uppercase tracking-[0.18em] text-ink-soft">
        New thread
      </p>
      <h2 className="mt-2 max-w-md font-display text-[30px] font-bold leading-[1.1] tracking-[-0.04em] text-ink">
        What do you want to know?
      </h2>
      <p className="mt-3 max-w-sm text-[13px] leading-6 text-ink-soft">
        Ask in plain English — answers render as a chart when the data allows,
        otherwise as a table.
      </p>
      <div className="mt-8 grid w-full max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            disabled={disabled}
            onClick={() => onPick(s)}
            className="rounded-xl border border-rule bg-paper px-4 py-3 text-left text-[12px] leading-5 text-ink-soft transition hover:border-clay/40 hover:bg-cream/40 hover:text-ink disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>
      {disabled && (
        <p className="mt-5 text-xs leading-relaxed text-ink-soft">
          Select a data source above first — or{" "}
          <Link href="/datasources" className="font-semibold text-forest hover:underline">
            add one
          </Link>
          .
        </p>
      )}
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end animate-slide-in-up" style={{ animationDelay: "60ms" }}>
      <div className="max-w-[82%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-forest px-4 py-3 text-[13px] font-medium leading-6 text-paper shadow-[0_18px_40px_-24px_rgba(11,59,99,0.7)]">
        {text}
      </div>
    </div>
  );
}

function AssistantBubble({
  message,
  onPin,
  pinDisabled,
  onReAsk,
}: {
  message: ChatMessage;
  onPin: (saved: SessionWidget[]) => void;
  pinDisabled: boolean;
  onReAsk: (question: string) => void;
}) {
  if (!message.jobId) {
    // History text answers (general/meta) carry prose, not a job.
    if (message.text) {
      return (
        <div className="max-w-3xl rounded-2xl rounded-bl-sm border border-rule bg-paper-deep/50 p-4 animate-fade-in">
          <p className="whitespace-pre-wrap text-[13px] leading-6 text-ink">
            {message.text}
          </p>
        </div>
      );
    }
    return (
      <div className="max-w-3xl rounded-2xl rounded-bl-sm border border-rule bg-paper-deep/50 p-4 animate-fade-in">
        <div className="flex items-center gap-3 py-1">
          <span className="inline-block h-2 w-2 rounded-full bg-clay animate-pulse" />
          <span className="text-[13px] text-ink-soft">Working on it…</span>
        </div>
      </div>
    );
  }
  return (
    <JobAnswer
      key={message.jobId}
      jobId={message.jobId}
      question={message.text}
      onPin={onPin}
      pinDisabled={pinDisabled}
      onReAsk={onReAsk}
    />
  );
}

/** Renders one pipeline job as an assistant answer — parallel-safe: every
 * bubble owns its own query + subscription. */
function JobAnswer({
  jobId,
  question,
  onPin,
  pinDisabled,
  onReAsk,
}: {
  jobId: string;
  question: string;
  onPin: (saved: SessionWidget[]) => void;
  pinDisabled: boolean;
  onReAsk: (question: string) => void;
}) {
  const { data: jobQueryData } = useJob(jobId);
  const [stalled, setStalled] = useState(false);
  const updatesRef = useRef<JobView | null>(null);

  // Live stage updates — until the answer turns terminal or the bubble gives
  // up (stalled). Skipping afterwards guarantees no stream can spin forever.
  const { data: jobUpdatesData } = useJobUpdates(stalled ? null : jobId);
  const updates = (jobUpdatesData as { jobUpdates?: JobView } | undefined)?.jobUpdates;
  // The last live snapshot survives unsubscribing.
  if (updates) {
    updatesRef.current = updates;
  }
  const liveJob = updates ?? updatesRef.current;
  const polledJob = (jobQueryData as { job?: JobView } | undefined)?.job ?? null;

  // Safety net: whatever happens on the backend, a bubble waits at most three
  // minutes, then stops and shows prose instead of thinking forever.
  const jobForClock = liveJob ?? polledJob;
  useEffect(() => {
    if (stalled) {
      return;
    }
    if (jobForClock && isTerminal(jobForClock.status)) {
      return;
    }
    const timer = setTimeout(() => setStalled(true), 180_000);
    return () => clearTimeout(timer);
  }, [stalled, jobForClock]);

  const job = stalled && !jobForClock ? null : jobForClock;
  const [saveToDashboard, saveState] = useSaveToDashboard();
  const [dashSaved, setDashSaved] = useState(false);
  const [pinHint, setPinHint] = useState("");
  // Chart settings per answer section (a question may render several views);
  // seeded from what the question asked for.
  const [chartStates, setChartStates] = useState<Record<number, ChartState>>(
    () => ({ 0: { view: "auto", kind: inferChartHint(question) ?? "AUTO" } }),
  );
  const chartStateFor = (index: number): ChartState =>
    chartStates[index] ?? { view: "auto", kind: inferChartHint(question) ?? "AUTO" };
  const setChartStateFor = (index: number, value: ChartState) =>
    setChartStates((prev) => ({ ...prev, [index]: value }));

  // Subscription first (live), polled query as fallback.
  const hasData = (job?.status === "COMPLETED") && (
    (job?.resultSections?.length ?? 0) > 0 || job?.result != null);
  // New backends ship sections (multi-view + size policy); older snapshots
  // had only the flat result.
  const sections: ResultSectionView[] =
    job?.status === "COMPLETED"
      ? (job?.resultSections?.length
          ? job.resultSections
          : job?.result
            ? [{ sizeCategory: "OK", result: job.result }]
            : [])
      : [];

  return (
    <div className="max-w-3xl space-y-3 rounded-2xl rounded-bl-sm border border-rule bg-paper-deep/50 p-4 animate-slide-in-up" style={{ animationDelay: "100ms" }}>
      <p className="truncate font-code text-[9px] uppercase tracking-[0.14em] text-ink-soft" title={question}>
        re: {question}
      </p>

      {!job && !stalled && <ThinkingFallback />}
      {job && !isTerminal(job.status) && !stalled && <ThinkingTimeline status={job.status} />}
      {stalled && !(job && isTerminal(job.status)) && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
          Stopped waiting after three minutes — this question didn&apos;t finish. Try asking again,
          or rephrase it.
        </div>
      )}

      {job?.status === "NEEDS_CLARIFICATION" && (
        <ClarificationView questions={job?.clarifyingQuestions ?? []} />
      )}

      {job?.status === "COMPLETED" && job?.analysis && (
        <div
          className={
            hasData
              ? "space-y-1 rounded-xl border border-clay/20 bg-cream p-3.5 text-ink"
              : "space-y-1 rounded-xl border border-rule bg-paper p-3.5 text-ink"
          }
        >
          <p className="font-code text-[9px] uppercase tracking-[0.14em] text-clay">
            {hasData ? "Why — from the evidence" : "Answer"}
          </p>
          <p className="text-[13px] leading-6 text-ink">{job.analysis}</p>
        </div>
      )}

      {job?.status === "COMPLETED" && (
        <>
          {sections.map((section, index) =>
            section.sizeCategory === "TOO_LARGE" ? (
              <TooLargeView
                key={`section-${index}`}
                title={section.title}
                totalRows={section.totalRows}
                question={question}
                onReAsk={onReAsk}
              />
            ) : (
              section.result && (
                <div key={`section-${index}`} className="space-y-1">
                  {sections.length > 1 && (
                    <p className="font-code text-[9px] uppercase tracking-[0.14em] text-ink-soft">
                      {section.title || "Main result"}
                    </p>
                  )}
                  <ResultView
                    result={section.result}
                    value={chartStateFor(index)}
                    onValueChange={(value) => setChartStateFor(index, value)}
                  />
                  <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!section.result) return;
                        const state = chartStateFor(index);
                        const resolved = resolveChartState(section.result, state);
                        const res = saveSessionWidget({
                          title: section.title
                            ? `${question} — ${section.title}`
                            : question,
                          result: section.result,
                          // Pinned widgets keep the exact shape you were looking at;
                          // "auto" stays auto.
                          chartKind:
                            state.kind === "AUTO"
                              ? resolved.view === "chart"
                                ? resolved.kind
                                : undefined
                              : state.kind,
                        });
                        if (res.ok) {
                          onPin(res.widgets);
                          setPinHint("Pinned");
                        } else {
                          setPinHint(res.reason);
                        }
                      }}
                      disabled={pinDisabled}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-paper px-3 py-1.5 text-[11px] font-medium text-ink transition hover:border-ink/20 hover:bg-cream disabled:opacity-50"
                      title="Pin to the strip below (max 4)"
                    >
                      <Pin className="h-3 w-3" aria-hidden />
                      {pinDisabled ? "Strip full (4)" : "Pin for this session"}
                    </button>
                    {pinHint && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-ink-soft">
                        {pinHint === "Pinned" && <Check className="h-3 w-3 text-emerald-600" aria-hidden />}
                        {pinHint}
                      </span>
                    )}
                    {index === sections.length - 1 && (
                      <button
                        type="button"
                        disabled={dashSaved || saveState.loading}
                        onClick={async () => {
                          try {
                            await saveToDashboard({ variables: { jobId } });
                            setDashSaved(true);
                          } catch {
                            /* dashboard save errors surface in the dashboard page */
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-3 py-1.5 text-[11px] font-semibold text-paper shadow-[0_12px_26px_-16px_rgba(11,59,99,0.6)] transition hover:bg-forest-deep disabled:opacity-50"
                      >
                        {dashSaved ? (
                          <>
                            <Check className="h-3 w-3" aria-hidden />
                            On dashboard
                          </>
                        ) : saveState.loading ? (
                          "Saving…"
                        ) : (
                          "Save to dashboard"
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )
            )
          )}
        </>
      )}

      {job?.status === "FAILED" && (
        <div className="whitespace-pre-wrap rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
          {job.errorMessage ?? "The query failed."}
        </div>
      )}
    </div>
  );
}

/**
 * Chart shape the user's question asks for, seeding the result's default:
 * "pie chart" → pie, trends/over-time phrasing → line, "bar" → bar.
 */
function inferChartHint(question: string): "BAR" | "LINE" | "PIE" | undefined {
  const q = question.toLowerCase();
  if (/\bpie\b/.test(q)) return "PIE";
  if (/\bbar\b/.test(q)) return "BAR";
  if (/\bline\b|\btrend\b|\bover time\b|\bmonthly\b|\bweekly\b|\bdaily\b|\byearly\b|\bby month\b|\bby day\b/.test(q)) {
    return "LINE";
  }
  return undefined;
}

function isTerminal(status: string): boolean {
  return status === "COMPLETED" || status === "FAILED" || status === "NEEDS_CLARIFICATION";
}

/**
 * The honest answer for "load everything": the rows exist but are far too many
 * to hand over raw — say so with the real count, and offer the two escapes the
 * pipeline is actually good at (an aggregate/chart or a narrower ask).
 */
function TooLargeView({
  title,
  totalRows,
  question,
  onReAsk,
}: {
  title?: string | null;
  totalRows?: number | null;
  question: string;
  onReAsk: (question: string) => void;
}) {
  const count = totalRows != null
    ? new Intl.NumberFormat("en-US").format(totalRows)
    : "many";
  return (
    <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-800">
      <p className="font-code text-[9px] uppercase tracking-[0.14em] text-amber-700">
        {title ? `Too large — ${title}` : "Result too large"}
      </p>
      <p className="text-[13px] leading-6 text-ink">
        This result has {count} row{totalRows === 1 ? "" : "s"} — far too many to show as
        raw data, so the rows were withheld to keep the page fast. Ask for the{" "}
        <span className="font-medium">shape</span> instead: totals, monthly breakdowns,
        top-N lists and groups return small results that chart beautifully.
      </p>
      <button
        type="button"
        onClick={() =>
          onReAsk(
            `${question} — aggregate it for a chart (group, count or sum, then order and limit to the top 30 rows)`,
          )
        }
        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-paper px-3 py-1.5 text-[11px] font-medium text-amber-800 transition hover:border-amber-400 hover:bg-amber-50"
        title="Rephrase the question as an aggregate that charts well"
      >
        <Zap className="h-3 w-3" aria-hidden />
        Re-ask as a chart
      </button>
    </div>
  );
}

function ThinkingFallback() {
  return (
    <div className="space-y-3 py-1 animate-fade-in">
      <div className="flex items-center gap-2">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-clay animate-pulse" />
        <p className="text-sm font-medium text-ink-soft">Working on it</p>
      </div>
      <div className="space-y-1.5">
        <div className="h-1.5 w-3/4 rounded-full bg-cream animate-gentle-pulse" />
        <div className="h-1.5 w-2/3 rounded-full bg-cream animate-gentle-pulse" style={{ animationDelay: "150ms" }} />
        <div className="h-1.5 w-1/2 rounded-full bg-cream animate-gentle-pulse" style={{ animationDelay: "300ms" }} />
      </div>
    </div>
  );
}

const STAGES: { status: string; label: string }[] = [
  { status: "QUEUED", label: "Reading the schema" },
  { status: "GENERATING", label: "Understanding + writing the query" },
  { status: "VALIDATING", label: "Checking the query" },
  { status: "EXECUTING", label: "Running it against your data" },
  { status: "ANALYZING", label: "Summarizing results" },
];

/** GPT-style "thinking" indicator: live stage timeline from the subscription. */
function ThinkingTimeline({ status }: { status: string }) {
  const activeIdx = Math.max(
    0,
    STAGES.findIndex((s) => s.status === status),
  );
  return (
    <div className="space-y-2.5 animate-fade-in">
      <p className="text-sm font-medium text-ink-soft flex items-center gap-2">
        <span className="inline-block h-2 w-2 rounded-full bg-clay animate-pulse" />
        Working through the pipeline
      </p>
      <ol className="space-y-2 pl-2 border-l border-rule">
        {STAGES.map((stage, idx) => (
          <li
            key={stage.status}
            className={`flex items-center gap-3 relative ${
              idx < activeIdx
                ? "text-ink-soft"
                : idx === activeIdx
                  ? "text-ink font-medium"
                  : "text-ink-soft/70"
            }`}
          >
            <span
              className={`absolute -left-[1.5px] top-1/2 -translate-y-1/2 w-2 h-2 rounded-full border-2 ${
                idx < activeIdx
                  ? "bg-rule border-rule"
                  : idx === activeIdx
                    ? "bg-clay border-clay animate-pulse"
                    : "bg-transparent border-rule"
              }`}
            />
            <span className="px-1">{stage.label}</span>
            {idx < activeIdx && (
              <Check className="ml-1 h-3 w-3 text-emerald-600" aria-hidden />
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ClarificationView({ questions }: { questions: string[] }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-ink">
        I can answer this more accurately with a bit more detail:
      </p>
      {questions.length > 0 ? (
        <ul className="list-disc pl-5 text-sm text-ink-soft space-y-1">
          {questions.map((q, i) => (
            <li key={i}>{q}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-soft">
          The request was too ambiguous to write a safe query.
        </p>
      )}
      <p className="text-xs text-ink-soft">
        Rephrase with those details and ask again.
      </p>
    </div>
  );
}

function Composer({
  value,
  onChange,
  onSend,
  disabled,
  disabledHint,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: (q: string) => void;
  disabled: boolean;
  disabledHint?: string;
}) {
  return (
    <div className="flex items-end gap-2 rounded-xl border border-rule bg-paper-deep/40 p-2.5 transition focus-within:border-clay/50 focus-within:bg-paper focus-within:ring-2 focus-within:ring-clay/15">
      <textarea
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (!disabled && value.trim()) onSend(value);
          }
        }}
        placeholder={disabledHint ?? "Ask a question… (Enter to send, Shift+Enter for a new line)"}
        className="flex-1 resize-none bg-transparent px-1.5 py-1 text-[13px] leading-6 text-ink outline-none placeholder:text-ink-soft/60"
        style={{ maxHeight: 120 }}
      />
      <button
        type="button"
        disabled={disabled || !value.trim()}
        onClick={() => onSend(value)}
        aria-label="Send"
        className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2.5 text-[12px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:opacity-40"
      >
        <Send className="h-3.5 w-3.5" aria-hidden />
        Send
      </button>
    </div>
  );
}

/** Pinned widgets live in a horizontal strip under the transcript (Zyricon
 * shows supplementary panels under the chat; the rail keeps its slots). */
function PinnedStrip({
  widgets,
  onRemove,
}: {
  widgets: SessionWidget[];
  onRemove: (id: string) => void;
}) {
  return (
    <div className="flex-shrink-0 border-t border-rule bg-paper-deep/30 px-4 pb-2.5 pt-2.5 lg:px-5">
      <p className="mb-2 font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft">
        Pinned this session
      </p>
      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {widgets.map((w) => (
          <div
            key={w.id}
            className="group relative h-36 w-56 shrink-0 overflow-hidden rounded-xl border border-rule bg-paper"
          >
            <p className="truncate px-3 pb-1 pr-7 pt-2 text-[10px] font-medium text-ink-soft" title={w.title}>
              {w.title}
            </p>
            <div className="h-[calc(9rem-1.75rem)] overflow-hidden">
              <ResultView result={w.result} defaultView="auto" chartKind={w.chartKind} />
            </div>
            <button
              type="button"
              onClick={() => onRemove(w.id)}
              aria-label={`Remove "${w.title}" from the strip`}
              className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md border border-rule bg-paper/90 text-ink-soft opacity-0 transition hover:text-red-700 group-hover:opacity-100"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
