"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import StageScene from "./StageScene";
import { SpotlightCard } from "./Motion";

/**
 * The guarded-pipeline showcase: an embedded 3D stage visualization with HUD
 * chips, an interactive stage carousel (tabs + prev/next + dots + arrow keys),
 * and the stage cards themselves.
 */

const STAGES = [
  {
    n: "1",
    title: "Route",
    ms: "8ms",
    color: "text-tertiary",
    desc: "Your question decides its own path — pure data query, query + explanation, or general knowledge. No wasted SQL passes on conceptual questions.",
    rows: [
      ["Security layer:", "Intent classifier"],
      ["Fail safe:", "Docs re-route fallback"],
    ],
  },
  {
    n: "2",
    title: "Generate",
    ms: "42ms",
    color: "text-secondary",
    desc: "Schema-grounded SQL for your dialect (Postgres, MySQL and more), aware of today's date and your past validated queries.",
    rows: [
      ["Dialect engine:", "Multi-target AST"],
      ["Context cache:", "Past-query grounding"],
    ],
  },
  {
    n: "3",
    title: "Validate",
    ms: "12ms",
    color: "text-tertiary",
    desc: "A hard parser gate: read-only SELECTs only, strictly against your allowlisted tables, views and columns. Destructive DDL/DML halts here.",
    rows: [
      ["Syntax inspection:", "Strict AST guard"],
      ["DDL/DML block:", "Before execution"],
    ],
  },
  {
    n: "4",
    title: "Execute",
    ms: "28ms",
    color: "text-tertiary",
    desc: "Timeouts, strict limits and a 200-row display policy. Millions of unaggregated rows never overload your database or the browser.",
    rows: [
      ["Display limit:", "Max 200 rows shown"],
      ["Timeout wall:", "Hard per-stage cap"],
    ],
  },
  {
    n: "5",
    title: "Analyze",
    ms: "35ms",
    color: "text-secondary",
    desc: "Why-questions come back as evidence-backed narratives built strictly from the returned rows — no invented numbers.",
    rows: [
      ["Hallucination guard:", "Answers cite rows"],
      ["Lineage audit:", "Question to query"],
    ],
  },
] as const;

const STAGE_DOTS = ["#818cf8", "#a78bfa", "#22d3ee", "#38bdf8", "#34d399"];

export default function PipelineShowcase() {
  const [stage, setStage] = useState(0);
  const [visible, setVisible] = useState(3);
  const trackRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  // Responsive visible-card count drives the clamp on the slider index.
  useEffect(() => {
    const compute = () => {
      if (window.innerWidth >= 1024) setVisible(3);
      else if (window.innerWidth >= 768) setVisible(2);
      else setVisible(1);
    };
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, []);

  useEffect(() => {
    setStage((s) => Math.min(s, Math.max(0, STAGES.length - visible)));
  }, [visible]);

  const goTo = useCallback(
    (index: number) => {
      setStage(Math.max(0, Math.min(STAGES.length - visible, index)));
    },
    [visible],
  );

  // Slide by measuring the real card width (robust to any breakpoint).
  useEffect(() => {
    const track = trackRef.current;
    const frame = frameRef.current;
    if (!track || !frame) return;
    const first = track.querySelector("article");
    if (!first) return;
    const gap = 20; // gap-5
    const x = -(stage * (first.clientWidth + gap));
    track.style.transform = `translateX(${x}px)`;
    track.setAttribute(
      "data-overflow",
      `${Math.max(0, track.scrollWidth - frame.clientWidth)}`,
    );
  }, [stage, visible]);

  return (
    <div className="w-full">
      {/* ── 3D scene frame with HUD overlays ── */}
      <div className="mb-10 w-full rounded-2xl p-[1px] bg-gradient-to-r from-primary/30 via-tertiary/20 to-secondary/30">
        <div ref={frameRef} className="relative overflow-hidden rounded-2xl border border-surface-variant bg-surface-container-lowest/90 backdrop-blur-xl">
          <div className="h-80">
            <StageScene />
          </div>

          <div className="pointer-events-none absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-lg border border-outline-variant/30 bg-surface-container-lowest/80 px-3 py-1.5 font-code text-xs backdrop-blur-md">
              <span className="h-2 w-2 animate-ping rounded-full bg-tertiary" />
              <span className="font-semibold text-tertiary">KAFKA EVENT BUS:</span>
              <span className="text-on-surface">stage hand-offs</span>
            </div>
          </div>

          <div className="absolute bottom-3 left-4 right-4 z-20 hidden items-center justify-between rounded-xl border border-surface-variant/40 bg-surface-container-lowest/70 p-2 font-code text-xs backdrop-blur-md sm:flex">
            {STAGES.map((s, i) => (
              <span key={s.n} className="flex items-center gap-1.5 text-on-surface-variant">
                <span className="h-2 w-2 rounded-full" style={{ background: STAGE_DOTS[i] }} />
                {i + 1}. {s.title}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ── Stage selector tabs ── */}
      <div
        className="no-scrollbar mb-6 flex w-full items-center gap-2 overflow-x-auto rounded-2xl border border-surface-variant bg-surface-container-low/80 p-1.5 backdrop-blur-md"
        role="tablist"
        aria-label="Pipeline stages"
      >
        {STAGES.map((s, i) => (
          <button
            key={s.n}
            type="button"
            role="tab"
            aria-selected={stage === i}
            onClick={() => goTo(i)}
            className={`flex min-w-[110px] flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 font-code text-xs transition-all focus:outline-none focus:ring-2 focus:ring-primary ${
              stage === i
                ? "border border-tertiary/30 bg-surface-container-high font-semibold text-tertiary shadow-sm"
                : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
            }`}
          >
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${
                stage === i ? "bg-secondary-container/80 text-secondary font-bold" : "bg-surface-variant text-on-surface"
              }`}
            >
              {s.n}
            </span>
            {s.title}
          </button>
        ))}
      </div>

      {/* ── Sliding track of stage cards ── */}
      <div className="relative w-full overflow-hidden">
        <div
          ref={trackRef}
          className="flex w-full gap-5 transition-transform duration-500 ease-out"
        >
          {STAGES.map((s, i) => (
            <SpotlightCard
              key={s.n}
              className="relative h-full w-full shrink-0 rounded-2xl border border-surface-variant/80 bg-surface-container-low/90 p-6 backdrop-blur-xl transition-colors hover:border-primary/50 md:w-[calc(50%-10px)] lg:w-[calc(33.333%-14px)]"
            >
              <div className="flex h-full flex-col justify-between">
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-secondary-container font-bold text-secondary shadow-[0_0_12px_rgba(196,171,255,0.4)]">
                        {s.n}
                      </div>
                      <div>
                        <span className={`block font-code text-[11px] font-semibold uppercase tracking-wider ${s.color}`}>
                          Gate stage {s.n}
                        </span>
                        <h3 className="text-headline-sm font-bold text-on-surface">{s.title}</h3>
                      </div>
                    </div>
                    <span className="rounded-md border border-tertiary/20 bg-surface-container-high px-2.5 py-1 font-code text-xs text-tertiary">
                      {s.ms}
                    </span>
                  </div>
                  <p className="mb-4 text-body-sm leading-relaxed text-on-surface-variant">{s.desc}</p>
                  <div className="space-y-2 border-t border-surface-variant/60 py-2 font-code text-xs">
                    {s.rows.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between text-on-surface-variant">
                        <span>{k}</span>
                        <span className="font-medium text-on-surface">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-surface-variant/50 pt-3">
                  <span className="inline-flex items-center gap-1.5 font-code text-code-sm text-tertiary">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-tertiary" /> Stage {s.n} of 5
                  </span>
                  <span className="font-code text-xs text-on-surface-variant">in every answer</span>
                </div>
              </div>
            </SpotlightCard>
          ))}
        </div>
      </div>

      {/* ── Slider controls ── */}
      <div className="mt-8 flex w-full items-center justify-between border-t border-surface-variant/40 pt-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Previous pipeline stage"
            onClick={() => goTo(stage - 1)}
            disabled={stage === 0}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-outline-variant/40 bg-surface-container text-on-surface transition-all hover:bg-surface-container-high focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[20px]">chevron_left</span>
          </button>
          <button
            type="button"
            aria-label="Next pipeline stage"
            onClick={() => goTo(stage + 1)}
            disabled={stage >= STAGES.length - visible}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-outline-variant/40 bg-surface-container text-on-surface transition-all hover:bg-surface-container-high focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[20px]">chevron_right</span>
          </button>
          <span className="ml-2 hidden font-code text-xs text-on-surface-variant sm:inline">
            Stage {stage + 1} of {STAGES.length}
          </span>
        </div>
        <div className="flex items-center gap-2" role="tablist" aria-label="Stage indicator dots">
          {STAGES.map((s, i) => (
            <button
              key={s.n}
              type="button"
              aria-label={`Go to ${s.title}`}
              onClick={() => goTo(i)}
              className={`rounded-full transition-all ${
                stage === i
                  ? "h-2 w-6 bg-tertiary shadow-[0_0_8px_#4cd7f6]"
                  : "h-2 w-2 bg-surface-container-highest hover:bg-outline"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
