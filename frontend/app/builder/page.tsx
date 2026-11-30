"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import {
  useBoards,
  useBoard,
  useCreateBoard,
  useDataSources,
  useRemoveBoardWidget,
  useSaveBoardWidget,
  useSchemaTables,
} from "@/lib/graphql";
import type { BoardWidgetReply, BoardsReply, BoardReply } from "@/lib/graphql";
import { DataSourcesReply } from "@/app/ask/page";
import ResultView from "@/app/components/ResultView";

/** A presentation board: up to 6 widgets, one per slot, each re-runnable. */
const MAX_WIDGETS = 6;

type Mode = "MANUAL" | "SQL" | "QUESTION";
type ChartKind = "TABLE" | "BAR" | "LINE" | "PIE";

interface EditorState {
  /** Slot being filled (a concrete slot number when the editor is open). */
  slot: number;
  /** Existing widget being edited, null when creating. */
  widget: BoardWidgetReply | null;
}

export default function BuilderPage() {
  const [boardId, setBoardId] = useState<string | null>(null);
  const boardsData = (useBoards().data as BoardsReply | undefined)?.boards ?? [];
  const { data: boardData, refetch: refetchBoard } = useBoard(boardId);
  const board = (boardData as BoardReply | undefined)?.board ?? null;

  // Adopt the newest board on first load; the builder can stay empty until
  // the user creates one deliberately.
  useEffect(() => {
    if (boardId === null && boardsData.length > 0) {
      setBoardId(boardsData[0].id);
    }
  }, [boardId, boardsData]);

  const [editor, setEditor] = useState<EditorState | null>(null);

  const slots = useMemo(() => {
    const byOrdinal = new Map<number, BoardWidgetReply>();
    for (const widget of board?.widgets ?? []) {
      byOrdinal.set(widget.ordinal, widget);
    }
    return Array.from({ length: MAX_WIDGETS }, (_, i) => byOrdinal.get(i) ?? null);
  }, [board]);

  return (
    <div className="min-h-screen bg-paper-deep">
      <main className="mx-auto max-w-7xl px-6 py-10 animate-fade-in">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="font-code text-[10px] uppercase tracking-[0.18em] text-ink-soft">
              Workspace / Boards
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="font-display text-[34px] font-bold leading-none tracking-[-0.04em] text-ink">
                Board builder
              </h1>
              <div className="flex items-center gap-2">
                <Link
                  href="/dashboard"
                  className="rounded-full border border-rule bg-paper px-3 py-1 text-[11px] font-medium text-ink-soft transition hover:border-clay/40 hover:text-ink"
                >
                  Dashboard
                </Link>
                <Link
                  href="/ask"
                  className="rounded-full border border-rule bg-paper px-3 py-1 text-[11px] font-medium text-ink-soft transition hover:border-clay/40 hover:text-ink"
                >
                  Ask
                </Link>
              </div>
            </div>
            <p className="mt-3 max-w-2xl text-[13px] leading-6 text-ink-soft">
              Compose up to {MAX_WIDGETS} widgets — a table pick, a SQL query, or a
              plain-English prompt — each rendered as its own chart.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <BoardSelect
              boards={boardsData}
              value={boardId}
              onChange={setBoardId}
              onCreated={setBoardId}
            />
          </div>
        </header>

        {!board && boardId === null ? (
          <BoardWelcome />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 animate-fade-in" style={{ animationDelay: "100ms" }}>
            {slots.map((widget, ordinal) =>
              widget ? (
                <WidgetCard
                  key={widget.id}
                  widget={widget}
                  boardId={boardId!}
                  onEdit={() => setEditor({ slot: ordinal, widget })}
                  onRemoved={refetchBoard}
                />
              ) : (
                <EmptySlot key={ordinal} onAdd={() => setEditor({ slot: ordinal, widget: null })} />
              ),
            )}
          </div>
        )}

        {editor && boardId !== null && (
          <WidgetEditor
            boardId={boardId}
            editor={editor}
            onClose={() => setEditor(null)}
            onSaved={async () => {
              setEditor(null);
              await refetchBoard();
            }}
          />
        )}
      </main>
    </div>
  );
}

function BoardWelcome() {
  return (
    <div className="animate-fade-in rounded-2xl border-2 border-dashed border-rule bg-paper px-8 py-16 text-center">
      <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-cream text-clay">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="3" width="20" height="14" rx="2" ry="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" />
        </svg>
      </div>
      <h2 className="mb-2 font-display text-xl font-bold tracking-[-0.02em] text-ink">
        No board open
      </h2>
      <p className="mx-auto max-w-sm text-[13px] leading-6 text-ink-soft">
        Pick a board in the selector above, or create a new one and start adding widgets.
      </p>
    </div>
  );
}

function BoardSelect({
  boards,
  value,
  onChange,
  onCreated,
}: {
  boards: { id: string; title: string }[];
  value: string | null;
  onChange: (id: string | null) => void;
  onCreated: (id: string) => void;
}) {
  const [createBoard, { loading }] = useCreateBoard();

  return (
    <>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="input-refined w-auto max-w-[220px] text-sm"
      >
        <option value="">— no board —</option>
        {boards.map((board) => (
          <option key={board.id} value={board.id}>
            {board.title}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={loading}
        onClick={async () => {
          const res = await createBoard({
            variables: { title: `Presentation ${boards.length + 1}` },
          });
          const id = (res.data as any)?.createBoard?.id as string | undefined;
          if (id) {
            onChange(id);
            onCreated(id);
          }
        }}
        className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:opacity-50"
      >
        <Plus className="h-4 w-4" aria-hidden />
        {loading ? "Creating…" : "New board"}
      </button>
    </>
  );
}

function EmptySlot({ onAdd }: { onAdd: () => void }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className="group flex min-h-48 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-rule bg-paper p-8 text-center transition hover:border-clay/50 hover:bg-cream/40"
    >
      <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl border border-dashed border-rule text-ink-soft transition group-hover:border-clay group-hover:text-clay">
        <Plus className="h-4 w-4" aria-hidden />
      </div>
      <span className="text-sm font-medium text-ink">Add widget</span>
      <span className="mt-1 text-xs text-ink-soft">Pick data, SQL, or a prompt</span>
    </button>
  );
}

function WidgetCard({
  widget,
  boardId,
  onEdit,
  onRemoved,
}: {
  widget: BoardWidgetReply;
  boardId: string;
  onEdit: () => void;
  onRemoved: () => Promise<unknown>;
}) {
  const [removeWidget] = useRemoveBoardWidget();
  const [removing, setRemoving] = useState(false);

  return (
    <div className="flex min-h-64 flex-col rounded-2xl border border-rule bg-paper shadow-[0_20px_50px_-40px_rgba(10,31,51,0.5)] transition hover:border-clay/40">
      <div className="flex items-start justify-between gap-2 rounded-t-2xl border-b border-rule bg-paper-deep/40 p-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink" title={widget.title}>
            {widget.title}
          </p>
          <p className="mt-1 flex gap-2 text-xs text-ink-soft">
            <span className="rounded bg-cream px-2 py-0.5 font-code text-[9px] uppercase tracking-[0.1em] text-clay">
              {widget.mode}
            </span>
            <span className="rounded bg-cream px-2 py-0.5 font-code text-[9px] uppercase tracking-[0.1em] text-clay">
              {widget.chartKind}
            </span>
            {widget.status !== "OK" && (
              <span className="rounded bg-red-100 px-2 py-0.5 font-code text-[9px] uppercase tracking-[0.08em] text-red-700">
                {widget.status}
              </span>
            )}
          </p>
        </div>
        <div className="flex gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md border border-rule bg-paper px-2.5 py-1.5 text-[11px] font-medium text-ink transition hover:border-ink/20 hover:bg-cream"
            title="Edit widget"
          >
            Edit
          </button>
          <button
            type="button"
            disabled={removing}
            onClick={async () => {
              setRemoving(true);
              try {
                await removeWidget({ variables: { boardId, widgetId: widget.id } });
                await onRemoved();
              } finally {
                setRemoving(false);
              }
            }}
            className="rounded-md border border-rule bg-paper px-2.5 py-1.5 text-[11px] font-medium text-ink-soft transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
            title="Remove widget"
          >
            {removing ? "…" : "Delete"}
          </button>
        </div>
      </div>

      <div className="p-4 flex-1">
        {widget.status !== "OK" ? (
          <div className="whitespace-pre-wrap rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700">
            {widget.status === "NEEDS_CLARIFICATION" ? "Needs clarification: " : "Failed: "}
            {widget.errorMessage ?? "unknown error"}
          </div>
        ) : widget.result ? (
          <div className="h-48 overflow-hidden rounded-xl border border-rule bg-paper p-2">
            <ResultView
              result={widget.result}
              defaultView="auto"
              chartKind={widget.chartKind}
            />
          </div>
        ) : (
          <p className="text-[13px] text-ink-soft">No result snapshot.</p>
        )}
      </div>
    </div>
  );
}

function WidgetEditor({
  boardId,
  editor,
  onClose,
  onSaved,
}: {
  boardId: string;
  editor: EditorState;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const existing = editor.widget;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [dataSourceId, setDataSourceId] = useState(existing?.dataSourceId ?? "");
  const [mode, setMode] = useState<Mode>(existing?.mode ?? "MANUAL");
  const [tableName, setTableName] = useState(existing?.tableName ?? "");
  const [sqlText, setSqlText] = useState(existing?.sqlText ?? "");
  const [question, setQuestion] = useState(existing?.question ?? "");
  const [chartKind, setChartKind] = useState<ChartKind>(existing?.chartKind ?? "BAR");
  const [formError, setFormError] = useState("");

  const { data: dsData, loading: dsLoading } = useDataSources();
  const datasources = (dsData as DataSourcesReply | undefined)?.dataSources ?? [];
  const { data: tablesData } = useSchemaTables(mode === "MANUAL" ? dataSourceId : null);
  const tables = (tablesData as { schemaTables?: string[] } | undefined)?.schemaTables ?? [];

  const [saveBoardWidget, { loading: saving }] = useSaveBoardWidget();

  const canSave = Boolean(title.trim()) && Boolean(dataSourceId) && (
    mode === "MANUAL" ? Boolean(tableName) : mode === "SQL" ? Boolean(sqlText.trim()) : Boolean(question.trim())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-night/60 p-4 backdrop-blur-sm animate-fade-in">
      <div className="max-h-[90vh] w-full max-w-lg space-y-5 overflow-y-auto rounded-2xl border border-rule bg-paper p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-rule pb-4">
          <div>
            <p className="font-code text-[9px] uppercase tracking-[0.16em] text-clay">
              {existing ? "Edit widget" : `Slot ${editor.slot + 1}`}
            </p>
            <h3 className="mt-1 font-display text-xl font-bold tracking-[-0.02em] text-ink">
              {existing ? "Edit widget" : "New widget"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="rounded-lg p-1.5 text-ink-soft transition hover:bg-cream hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        {formError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-[12px] leading-5 text-red-700">{formError}</div>
        )}

        <div>
          <label className="mb-1 block text-[12px] font-semibold text-ink">Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Top products"
            className="input-refined text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-semibold text-ink">Data source</label>
          <select
            required
            value={dataSourceId}
            onChange={(e) => setDataSourceId(e.target.value)}
            className="input-refined text-sm"
          >
            <option value="" disabled>
              {dsLoading ? "Loading…" : "Select a data source"}
            </option>
            {datasources.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name} ({ds.engine})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-semibold text-ink">Input</label>
          <div className="grid grid-cols-3 gap-2">
            <ModeButton active={mode === "MANUAL"} label="Pick a table" onClick={() => setMode("MANUAL")} />
            <ModeButton active={mode === "SQL"} label="Write SQL" onClick={() => setMode("SQL")} />
            <ModeButton active={mode === "QUESTION"} label="Ask a prompt" onClick={() => setMode("QUESTION")} />
          </div>
          <div className="mt-2">
            {mode === "MANUAL" && (
              <select
                required
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                className="input-refined text-sm"
              >
                <option value="" disabled>
                  Select a table
                </option>
                {tables.map((table) => (
                  <option key={table} value={table}>
                    {table}
                  </option>
                ))}
              </select>
            )}
            {mode === "SQL" && (
              <textarea
                required
                rows={4}
                value={sqlText}
                onChange={(e) => setSqlText(e.target.value)}
                placeholder="SELECT * FROM users LIMIT 100"
                className="input-refined font-mono text-sm"
              />
            )}
            {mode === "QUESTION" && (
              <textarea
                required
                rows={3}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. Monthly revenue for the last 12 months"
                className="input-refined text-sm"
              />
            )}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-semibold text-ink">Render as</label>
          <div className="grid grid-cols-4 gap-2">
            {(["TABLE", "BAR", "LINE", "PIE"] as const).map((kind) => (
              <ModeButton
                key={kind}
                active={chartKind === kind}
                label={kind.charAt(0) + kind.slice(1).toLowerCase()}
                onClick={() => setChartKind(kind)}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          {mode === "QUESTION" && (
            <span className="text-xs text-ink-soft">
              Runs the AI pipeline — may take a few seconds.
            </span>
          )}
          <div className="flex gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-rule bg-paper px-4 py-2.5 text-[13px] font-medium text-ink transition hover:border-ink/25 hover:bg-cream"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSave || saving}
              onClick={async () => {
                setFormError("");
                try {
                  await saveBoardWidget({
                    variables: {
                      boardId,
                      input: {
                        id: existing?.id ?? null,
                        title: title.trim(),
                        dataSourceId,
                        mode,
                        tableName: mode === "MANUAL" ? tableName : null,
                        sqlText: mode === "SQL" ? sqlText : null,
                        question: mode === "QUESTION" ? question : null,
                        chartKind,
                        ordinal: editor.slot,
                      },
                    },
                  });
                  await onSaved();
                } catch (err) {
                  setFormError(
                    err instanceof Error
                      ? err.message.replace(/^GraphQL execution error: /, "")
                      : "Failed to save widget",
                  );
                }
              }}
              className="rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:opacity-50"
            >
              {saving ? "Running…" : existing ? "Update & run" : "Save & run"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ModeButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg px-3 py-1.5 text-[11px] font-medium transition ${
        active
          ? "bg-forest text-paper shadow-sm shadow-forest/20"
          : "border border-rule bg-paper text-ink-soft hover:border-ink/20 hover:bg-cream hover:text-ink"
      }`}
    >
      {label}
    </button>
  );
}
