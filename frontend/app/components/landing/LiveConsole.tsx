"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Check,
  ChevronDown,
  Code2,
  Lightbulb,
  ShieldCheck,
  Table2,
} from "lucide-react";

/**
 * A snapshot of one completed ask, styled like the actual workspace rather
 * than a sci-fi HUD. Interactive: chart/table views, bar/line/share
 * projections, and the guarded SQL accordion.
 */
export default function LiveConsole() {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [chartType, setChartType] = useState<"bar" | "line" | "share">("bar");
  const [sqlOpen, setSqlOpen] = useState(true);

  return (
    <div className="overflow-hidden rounded-[22px] border border-rule bg-paper text-ink shadow-sm">
      {/* Window bar */}
      <div className="flex flex-col gap-3 border-b border-rule bg-paper-deep/60 px-5 py-3.5 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div aria-hidden className="flex shrink-0 items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#0b3b63]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#6aa7cf]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#c3dcec]" />
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-rule bg-paper px-3 py-1.5">
            <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-ink-soft/60" aria-hidden />
            <span className="truncate text-[12px] text-ink/75">
              why did revenue drop in March and how are our top regions doing?
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3 self-end md:self-auto">
          <span className="flex items-center gap-1.5 rounded-md border border-rule bg-paper px-2.5 py-1 font-code text-[10px] text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-clay" />
            postgres · read-only
          </span>
          <Link
            href="/ask"
            aria-label="Run this ask for real"
            title="Run this ask for real"
            className="rounded-md p-1.5 text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
          >
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* Stage strip */}
      <div
        className="flex items-center gap-3 overflow-x-auto border-b border-rule bg-paper px-5 py-2.5 font-code text-[10px]"
      >
        {[
          { label: "Route", state: "done" },
          { label: "Generate", state: "done" },
          { label: "Validate", state: "done" },
          { label: "Execute · 28ms", state: "active" },
          { label: "Analyze · verified", state: "last" },
        ].map((s, i) => (
          <span key={s.label} className="flex shrink-0 items-center gap-3">
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              {s.state === "done" && <Check className="h-3 w-3 text-clay" aria-hidden />}
              {s.state === "active" && (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-clay" aria-hidden />
              )}
              {s.state === "last" && <BadgeCheck className="h-3 w-3 text-forest" aria-hidden />}
              <span
                className={
                  s.state === "last"
                    ? "font-semibold text-forest"
                    : s.state === "active"
                      ? "font-medium text-forest"
                      : "text-ink-soft"
                }
              >
                {s.label}
              </span>
            </span>
            {i < 4 && <span className="h-px w-5 bg-rule" aria-hidden />}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-12">
        {/* Visualizer */}
        <div className="flex flex-col gap-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex items-center gap-1 rounded-lg border border-rule bg-paper-deep/70 p-1"
              role="group"
              aria-label="View formats"
            >
              <button
                type="button"
                aria-pressed={view === "chart"}
                onClick={() => setView("chart")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] transition-colors ${
                  view === "chart"
                    ? "bg-paper font-semibold text-ink shadow-sm"
                    : "text-ink-soft hover:text-ink"
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden />
                Chart
              </button>
              <button
                type="button"
                aria-pressed={view === "table"}
                onClick={() => setView("table")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] transition-colors ${
                  view === "table"
                    ? "bg-paper font-semibold text-ink shadow-sm"
                    : "text-ink-soft hover:text-ink"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" aria-hidden />
                Table
              </button>
            </div>

            {view === "chart" && (
              <div
                role="group"
                aria-label="Chart projection"
                className="flex items-center gap-1 rounded-lg border border-rule bg-paper-deep/70 px-1.5 py-1"
              >
                {(["bar", "line", "share"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={chartType === t}
                    onClick={() => setChartType(t)}
                    className={`rounded px-2 py-1 font-code text-[10px] transition-colors ${
                      chartType === t
                        ? "bg-paper font-medium text-forest shadow-sm"
                        : "text-ink-soft/70 hover:text-ink"
                    }`}
                  >
                    {t === "bar" ? "Bar" : t === "line" ? "Line" : "Share"}
                  </button>
                ))}
              </div>
            )}
          </div>

          {view === "chart" ? (
            <div
              data-chart-card
              className="relative flex h-[300px] w-full flex-col gap-3 overflow-hidden rounded-lg border border-rule bg-[#f8fbfe] p-4 sm:h-[280px]"
            >
              <div className="relative min-h-0 flex-1">
                <ChartSvg type={chartType} />
              </div>
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="flex items-center gap-1.5 font-code text-[10px] text-ink-soft">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#2f88c4]" /> US West
                  </span>
                  <span className="flex items-center gap-1.5 font-code text-[10px] text-ink-soft">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#a7cde6]" /> EU Central
                  </span>
                </div>
                <span className="hidden rounded border border-rule bg-paper px-2 py-1 font-code text-[10px] text-ink-soft sm:inline-block">
                  Monthly total
                </span>
              </div>
            </div>
          ) : (
            <div
              className="h-[280px] w-full overflow-auto rounded-lg border border-rule bg-paper p-4 font-code text-[11px]"
              aria-label="Structured result tabular dataset"
            >
              <table className="w-full min-w-[520px] text-left">
                <thead>
                  <tr className="text-ink-soft">
                    <th className="pb-2 font-normal">region</th>
                    <th className="pb-2 font-normal">order_month</th>
                    <th className="pb-2 font-normal">revenue</th>
                    <th className="pb-2 font-normal">variance_mom</th>
                    <th className="pb-2 font-normal">active_accounts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-ink/80">
                  <tr>
                    <td className="py-2.5 text-forest">US West</td>
                    <td>2025-03-01</td>
                    <td>$1,842,900</td>
                    <td className="text-forest">+8.4%</td>
                    <td>1,420</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-clay">EU Central</td>
                    <td>2025-03-01</td>
                    <td>$1,120,400</td>
                    <td className="text-clay">-14.2%</td>
                    <td>980</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-forest">APAC South</td>
                    <td>2025-03-01</td>
                    <td>$842,150</td>
                    <td className="text-forest">+3.1%</td>
                    <td>640</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-forest">US East</td>
                    <td>2025-03-01</td>
                    <td>$1,430,000</td>
                    <td className="text-ink-soft">+0.2%</td>
                    <td>1,105</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {/* Guarded SQL */}
          <div className="rounded-lg border border-rule bg-paper-deep/50">
            <button
              type="button"
              onClick={() => setSqlOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              aria-expanded={sqlOpen}
            >
              <span className="flex items-center gap-2 text-[11px] font-medium text-ink-soft">
                <Code2 className="h-3.5 w-3.5 text-clay" aria-hidden />
                Guarded SQL
              </span>
              <span className="flex items-center gap-2 font-code text-[10px] text-ink-soft/70">
                200-row cap · 28ms
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${sqlOpen ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </span>
            </button>
            {sqlOpen && (
              <pre className="overflow-x-auto border-t border-rule bg-[#f8fbfe] px-4 py-3 font-code text-[11px] leading-6 text-ink-soft">
                {`SELECT region, DATE_TRUNC('month', order_date) AS month,
       SUM(net_amount) AS total_revenue,
       COUNT(DISTINCT account_id) AS active_accounts
FROM analytics_core.orders_partitioned
WHERE order_date >= '2025-01-01' AND status = 'settled'
GROUP BY 1, 2 ORDER BY 2 ASC LIMIT 200;`}
              </pre>
            )}
          </div>
        </div>

        {/* Evidence narrative */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          <div className="flex flex-1 flex-col justify-between rounded-lg border border-rule bg-paper-deep/50 p-5">
            <div>
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-md border border-rule bg-paper">
                    <Lightbulb className="h-3.5 w-3.5 text-clay" aria-hidden />
                  </span>
                  <span className="text-[13px] font-semibold text-ink">
                    Synthesis &amp; cause
                  </span>
                </div>
                <span className="font-code text-[9px] uppercase tracking-widest text-ink-soft/60">
                  6 rows
                </span>
              </div>

              <div className="mb-4 rounded-md border border-rule bg-paper p-3.5">
                <p className="text-[12px] leading-6 text-ink/75">
                  March dip was concentrated in{" "}
                  <strong className="font-semibold text-clay">
                    EU Central (−14.2%)
                  </strong>{" "}
                  from delayed annual renewals in enterprise cohorts.{" "}
                  <strong className="font-semibold text-forest">US West grew +8.4%</strong>,
                  offsetting the broader contraction.
                </p>
              </div>

              <div className="divide-y divide-rule border-y border-rule font-code text-[10px]">
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-soft">Total Q1 net revenue</span>
                  <span className="font-semibold text-ink">$12,419,000</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-soft">EU retention drag</span>
                  <span className="font-semibold text-clay">−$412,800</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-soft">Traced to returned rows</span>
                  <span className="font-semibold text-forest">100%</span>
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-rule pt-3 text-[11px]">
              <span className="flex items-center gap-1.5 text-forest">
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
                Stage 5 verified
              </span>
              <Link
                href="/ask"
                className="flex items-center gap-1 text-ink-soft transition-colors hover:text-forest"
              >
                Ask follow-ups
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-lg border border-rule bg-paper/70 p-4">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-clay" aria-hidden />
            <div>
              <span className="block text-[11px] font-semibold text-ink">Validated AST</span>
              <span className="mt-0.5 block font-code text-[10px] leading-5 text-ink-soft">
                Mutations and DDL are blocked before execution.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The three projections of the same result, as compact SVGs. */
function ChartSvg({ type }: { type: "bar" | "line" | "share" }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(680);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(Math.max(180, el.clientWidth - 32));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [type]);

  if (type === "bar") {
    const groups = [
      { month: "JAN", heights: [130, 145] },
      { month: "FEB", heights: [145, 130] },
      { month: "MAR", heights: [85, 70], highlight: true },
      { month: "APR", heights: [140, 125] },
      { month: "MAY", heights: [160, 145] },
    ];
    const groupWidth = width / groups.length;
    const barWidth = Math.min(18, groupWidth * 0.22);
    const barGap = Math.max(3, barWidth * 0.35);
    const baseline = 190;
    const marchCenter = groupWidth * 2.5;
    const marchBarX =
      marchCenter - (barWidth * 2 + barGap) / 2 + barWidth + barGap;
    const marchBarCenter = marchBarX + barWidth / 2;
    const marchTop = baseline - groups[2].heights[1];
    const tooltipWidth = Math.min(160, groupWidth * 2.4);

    return (
      <div ref={wrapRef} className="absolute inset-0 px-4 pt-5">
        <svg
          className="h-full w-full overflow-visible"
          viewBox={`0 0 ${width} 200`}
          aria-hidden
        >
          {[40, 90, 140].map((y) => (
            <line
              key={y}
              stroke="#d9e6f2"
              strokeDasharray="3 5"
              strokeWidth="1"
              x1="0"
              x2={width}
              y1={y}
              y2={y}
            />
          ))}
          {groups.map((group, i) => {
            const center = groupWidth * (i + 0.5);
            const totalWidth = barWidth * 2 + barGap;
            const firstX = center - totalWidth / 2;
            const secondX = firstX + barWidth + barGap;
            return (
              <g key={group.month}>
                <rect
                  fill="#2f88c4"
                  height={group.heights[0]}
                  rx="3"
                  width={barWidth}
                  x={firstX}
                  y={baseline - group.heights[0]}
                />
                <rect
                  fill={group.highlight ? "#0b3b63" : "#a7cde6"}
                  height={group.heights[1]}
                  rx="3"
                  width={barWidth}
                  x={secondX}
                  y={baseline - group.heights[1]}
                />
                <text
                  fill="#8aa2b6"
                  fontSize="10"
                  textAnchor="middle"
                  x={center}
                  y="198"
                  fontFamily="var(--font-jetbrains-mono), monospace"
                >
                  {group.month}
                </text>
              </g>
            );
          })}
          <line
            stroke="#2f6f9e"
            strokeDasharray="2 3"
            strokeWidth="1.5"
            x1={marchBarCenter}
            x2={marchBarCenter}
            y1={marchTop}
            y2="26"
          />
          <circle
            cx={marchBarCenter}
            cy={marchTop}
            fill="#2f6f9e"
            r="4"
          />
          <rect
            fill="#0b3b63"
            height="20"
            rx="3"
            width={tooltipWidth}
            x={marchBarCenter - tooltipWidth / 2}
            y="10"
          />
          <text
            fill="#eaf4fd"
            fontSize="9"
            fontWeight="600"
            textAnchor="middle"
            x={marchBarCenter}
            y="23"
            fontFamily="var(--font-jetbrains-mono), monospace"
          >
            −14.2% EU renewals
          </text>
        </svg>
      </div>
    );
  }
  if (type === "line") {
    const points = [0.09, 0.28, 0.47, 0.66, 0.82].map((fraction, i) => ({
      x: width * fraction,
      y: [60, 45, 115, 55, 35][i],
    }));
    const linePath = `M ${points.map((point) => `${point.x} ${point.y}`).join(" L ")}`;
    const areaPath = `${linePath} L ${points[4].x} 190 L ${points[0].x} 190 Z`;

    return (
      <div ref={wrapRef} className="absolute inset-0 px-4 pt-5">
        <svg
          className="h-full w-full overflow-visible"
          viewBox={`0 0 ${width} 200`}
          aria-hidden
        >
          <defs>
            <linearGradient id="lc-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#2f88c4" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#2f88c4" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[40, 90, 140].map((y) => (
            <line
              key={y}
              stroke="#d9e6f2"
              strokeDasharray="3 5"
              strokeWidth="1"
              x1="0"
              x2={width}
              y1={y}
              y2={y}
            />
          ))}
          <path d={areaPath} fill="url(#lc-area)" />
          <path
            d={linePath}
            fill="none"
            stroke="#2f88c4"
            strokeLinecap="round"
            strokeWidth="2.5"
          />
          {points.map((point, i) => (
            <circle
              key={i}
              cx={point.x}
              cy={point.y}
              fill="#ffffff"
              r="3.5"
              stroke="#0b3b63"
              strokeWidth="2"
            />
          ))}
          {["JAN", "FEB", "MAR", "APR", "MAY"].map((month, i) => (
            <text
              key={month}
              fill="#8aa2b6"
              fontSize="10"
              textAnchor="middle"
              x={points[i].x}
              y="198"
              fontFamily="var(--font-jetbrains-mono), monospace"
            >
              {month}
            </text>
          ))}
          <text
            fill="#2f6f9e"
            fontSize="9"
            fontWeight="600"
            x={width * 0.47 - 40}
            y="100"
            fontFamily="var(--font-jetbrains-mono), monospace"
          >
            March dip
          </text>
        </svg>
      </div>
    );
  }
  const total = 360;
  return (
    <div className="absolute inset-0 flex items-center justify-center px-4 pt-4">
      <svg className="h-full max-h-[190px]" viewBox="0 0 220 120" aria-hidden>
        <circle cx="110" cy="60" r="38" fill="none" stroke="#e3eef7" strokeWidth="10" />
        <circle
          cx="110"
          cy="60"
          r="38"
          fill="none"
          stroke="#2f88c4"
          strokeWidth="10"
          strokeDasharray={`${total * 0.44} ${total}`}
          strokeDashoffset="0"
          transform="rotate(-90 110 60)"
          strokeLinecap="round"
        />
        <circle
          cx="110"
          cy="60"
          r="38"
          fill="none"
          stroke="#a7cde6"
          strokeWidth="10"
          strokeDasharray={`${total * 0.27} ${total}`}
          strokeDashoffset={-total * 0.44}
          transform="rotate(-90 110 60)"
          strokeLinecap="round"
        />
        <circle
          cx="110"
          cy="60"
          r="38"
          fill="none"
          stroke="#0b3b63"
          strokeWidth="10"
          strokeDasharray={`${total * 0.18} ${total}`}
          strokeDashoffset={-total * 0.71}
          transform="rotate(-90 110 60)"
          strokeLinecap="round"
        />
        <circle
          cx="110"
          cy="60"
          r="38"
          fill="none"
          stroke="#c8dfee"
          strokeWidth="10"
          strokeDasharray={`${total * 0.11} ${total}`}
          strokeDashoffset={-total * 0.89}
          transform="rotate(-90 110 60)"
          strokeLinecap="round"
        />
        <text
          fill="#0a1f33"
          fontSize="13"
          fontWeight="700"
          textAnchor="middle"
          x="110"
          y="64"
          fontFamily="var(--font-jetbrains-mono), monospace"
        >
          $5.2M
        </text>
        <text
          fill="#5a7186"
          fontSize="8"
          textAnchor="middle"
          x="110"
          y="78"
          fontFamily="var(--font-jetbrains-mono), monospace"
        >
          Q1 SETTLED
        </text>
      </svg>
    </div>
  );
}
