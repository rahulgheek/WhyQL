import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Database,
  FileCode,
  Gauge,
  ListTree,
  MessageSquareText,
  Network,
  Play,
  Route,
  ShieldCheck,
} from "lucide-react";
import LiveConsole from "./components/landing/LiveConsole";
import HeroSlider from "./components/landing/HeroSlider";
import BrandLogo from "./components/BrandLogo";

/**
 * Marketing landing page. White paper, ocean ink, blue and sky — an editorial
 * reading experience with real photography, not a neon AI dashboard. The
 * application shell stays dark and untouched; only this page (and the
 * landing-mode header) is light.
 */

function Eyebrow({
  children,
  dark = false,
}: {
  children: ReactNode;
  dark?: boolean;
}) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <span
        aria-hidden
        className={`h-px w-8 ${dark ? "bg-lime/60" : "bg-ink/25"}`}
      />
      <span
        className={`font-code text-[10px] uppercase tracking-[0.18em] ${
          dark ? "text-lime" : "text-ink-soft"
        }`}
      >
        {children}
      </span>
    </div>
  );
}

const INTEGRATIONS = [
  "PostgreSQL",
  "MySQL",
  "Prisma",
  "Liquibase",
  "JPA",
  "GitHub",
  "SQL DDL",
];

const STATS = [
  {
    value: "100%",
    label: "of executed statements are read-only SELECTs",
  },
  {
    value: "200",
    label: "row display cap, so a million-row dump never freezes the page",
  },
  {
    value: "0",
    label: "invented numbers in grounded narratives — answers cite returned rows",
  },
];

const STORY_POINTS = [
  {
    n: "01",
    title: "Evidence before explanation",
    desc: "The narrator sees the returned rows — not the schema, not the SQL — and is told to say plainly when the data cannot answer the why.",
  },
  {
    n: "02",
    title: "Read-only by construction",
    desc: "An AST gate rejects anything that is not a single SELECT against allowlisted tables and columns. Writes never reach your database.",
  },
  {
    n: "03",
    title: "Your schema stays yours",
    desc: "No training on your data. Hidden columns are excluded from generation and stripped from the results before they render.",
  },
];

const STAGES: {
  n: string;
  title: string;
  ms: string;
  desc: string;
  icon: LucideIcon;
}[] = [
  {
    n: "01",
    title: "Route",
    ms: "8ms",
    desc: "Reads the question and picks the path: a data query, a query plus explanation, or a general answer.",
    icon: Route,
  },
  {
    n: "02",
    title: "Generate",
    ms: "42ms",
    desc: "Writes schema-grounded SQL for your dialect, aware of hidden columns and past validated queries.",
    icon: FileCode,
  },
  {
    n: "03",
    title: "Validate",
    ms: "12ms",
    desc: "Parses the SQL and enforces the gate: SELECT only, allowlisted tables and columns, no dangerous functions.",
    icon: ShieldCheck,
  },
  {
    n: "04",
    title: "Execute",
    ms: "28ms",
    desc: "Runs on a short-lived read-only connection with a 30-second timeout and a 1,000-row hard cap.",
    icon: Gauge,
  },
  {
    n: "05",
    title: "Analyze",
    ms: "35ms",
    desc: "Explains the result using only the returned rows — or says plainly when the data cannot answer the why.",
    icon: MessageSquareText,
  },
];

const GUARANTEES: {
  title: string;
  desc: string;
  icon: LucideIcon;
}[] = [
  {
    title: "Read-only SELECT only",
    desc: "DDL, DML, and write-shaped SELECTs are rejected before execution.",
    icon: ShieldCheck,
  },
  {
    title: "Schema allowlist per source",
    desc: "Only the tables, views, and columns you expose can be referenced.",
    icon: ListTree,
  },
  {
    title: "SSRF-guarded connections",
    desc: "User-supplied JDBC URLs are checked against internal and metadata hosts.",
    icon: Network,
  },
  {
    title: "Size-aware results",
    desc: "A 30-second timeout, 1,000-row hard cap, and 200-row display policy.",
    icon: Gauge,
  },
];

const PERSONAS = [
  {
    role: "Operators",
    image: "/landing/portrait-6.jpg",
    alt: "Portrait of a smiling professional in a striped blazer",
    question: "Why did Q3 orders dip but August recover?",
    desc: "Get the split by region, channel, and status before the stand-up — not after the next ticket cycle.",
  },
  {
    role: "Analysts",
    image: "/landing/portrait-2.jpg",
    alt: "Portrait of a smiling man in a white t-shirt",
    question: "Which cohorts are driving the renewal drag?",
    desc: "Skip the translation queue. Ask the question, inspect the SQL, and keep the thread for the next review.",
  },
  {
    role: "Founders",
    image: "/landing/portrait-4.jpg",
    alt: "Portrait of a woman outdoors at golden hour",
    question: "Where is growth actually coming from this quarter?",
    desc: "One place to ask across every source, pin the answer, and bring the evidence to the board.",
  },
];

const FOOTER_COLS = [
  {
    head: "Product",
    links: [
      { label: "The product", href: "#product" },
      { label: "How it works", href: "#how-it-works" },
      { label: "Security", href: "#security" },
      { label: "Who it’s for", href: "#who" },
    ],
  },
  {
    head: "Workspace",
    links: [
      { label: "Ask", href: "/ask" },
      { label: "Data sources", href: "/datasources" },
      { label: "Dashboards", href: "/dashboard" },
      { label: "Boards", href: "/builder" },
    ],
  },
  {
    head: "Get started",
    links: [
      { label: "Sign in", href: "/login" },
      { label: "Create account", href: "/register" },
      { label: "Start asking", href: "/ask" },
    ],
  },
];

export default function LandingPage() {
  return (
    <div className="landing landing-grain min-h-screen overflow-x-hidden bg-paper text-ink">
      {/* ── HERO ─────────────────────────────────────────────────────────── */}
      <section
        aria-labelledby="hero-heading"
        className="mx-auto w-full max-w-[1280px] px-6 pb-24 pt-14 lg:px-10 lg:pb-28 lg:pt-20"
      >
        <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
          <div className="animate-rise lg:col-span-7">
            <Eyebrow>Conversational analytics for the questions dashboards miss</Eyebrow>
            <h1
              id="hero-heading"
              className="font-display text-[clamp(3.4rem,7.8vw,7rem)] font-extrabold leading-[0.9] tracking-[-0.05em] text-ink"
            >
              Ask your data{" "}
              <span className="relative inline-block text-forest">
                why.
                <svg
                  aria-hidden
                  viewBox="0 0 200 12"
                  preserveAspectRatio="none"
                  className="absolute -bottom-1.5 left-0 h-2.5 w-full text-clay"
                >
                  <path
                    d="M2 8C50 2 150 2 198 7"
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeWidth="5"
                  />
                </svg>
              </span>
            </h1>
          </div>

          <div
            className="animate-rise lg:col-span-5 lg:pb-2"
            style={{ animationDelay: "90ms" }}
          >
            <p className="max-w-md text-[17px] leading-7 text-ink-soft">
              Plain-English questions become validated, read-only SQL — and come
              back with the chart, the query, and a narrative grounded in the
              rows that answered it.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/ask"
                className="group inline-flex items-center justify-center gap-2 rounded-lg bg-forest px-6 py-3.5 text-[14px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-forest-deep"
              >
                Start asking
                <ArrowUpRight
                  className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
              <a
                href="#product"
                className="group inline-flex items-center justify-center gap-2 rounded-lg border border-ink/15 px-5 py-3.5 text-[14px] font-semibold text-ink transition-colors hover:bg-ink/5"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-ink/15">
                  <Play className="ml-0.5 h-2.5 w-2.5 fill-current" aria-hidden />
                </span>
                See a real answer
              </a>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-ink-soft">
              <span className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-forest" aria-hidden />
                Read-only by design
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-forest" aria-hidden />
                Postgres &amp; MySQL
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-forest" aria-hidden />
                No credit card
              </span>
            </div>
          </div>
        </div>

        {/* Hero slider: real photography, a live answer card, and manual
            controls. Auto-advance pauses on hover/focus. */}
        <div
          className="animate-rise mt-12 lg:mt-16"
          style={{ animationDelay: "180ms" }}
        >
          <HeroSlider />
        </div>
      </section>

      {/* ── INTEGRATIONS ─────────────────────────────────────────────────── */}
      <section aria-label="Supported data sources" className="border-y border-rule bg-paper-deep/50">
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-3 px-6 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-10">
          <span className="font-code text-[9px] uppercase tracking-[0.18em] text-ink-soft">
            Connects to the stack you already run
          </span>
          <p className="font-code text-[10px] uppercase tracking-[0.1em] text-ink/55">
            {INTEGRATIONS.join("  ·  ")}
          </p>
        </div>
      </section>

      {/* ── PRODUCT ──────────────────────────────────────────────────────── */}
      <section
        id="product"
        aria-labelledby="product-heading"
        className="mx-auto w-full max-w-[1280px] scroll-mt-24 px-6 py-20 lg:px-10 lg:py-28"
      >
        <div className="grid gap-6 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <Eyebrow>The product</Eyebrow>
            <h2
              id="product-heading"
              className="font-display text-[clamp(2.4rem,4.4vw,4.2rem)] font-bold leading-[0.98] tracking-[-0.04em] text-ink"
            >
              Every answer comes with its receipts.
            </h2>
          </div>
          <p className="max-w-md text-[15px] leading-7 text-ink-soft lg:col-span-5 lg:pb-2">
            Not just a chart. The exact SQL that ran, the rows behind it, and a
            narrative that cites them — so the number survives the meeting.
          </p>
        </div>

        <div className="mt-10 rounded-[28px] border border-rule bg-paper-deep/70 p-2 shadow-[0_30px_80px_-50px_rgba(10,31,51,0.4)] lg:p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-1 font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft">
            <span>WhyQL workspace / demo</span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-clay" />
              Live snapshot
            </span>
          </div>
          <LiveConsole />
        </div>

        <div className="mt-8 grid grid-cols-1 border-y border-rule sm:grid-cols-3 sm:divide-x sm:divide-rule">
          {STATS.map((s) => (
            <div key={s.value} className="py-6 sm:px-7 sm:first:pl-0 sm:last:pr-0">
              <span className="font-display text-[42px] font-extrabold leading-none tracking-[-0.04em] text-forest">
                {s.value}
              </span>
              <p className="mt-2 max-w-[280px] text-[12px] leading-5 text-ink-soft">
                {s.label}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ── THE GAP ──────────────────────────────────────────────────────── */}
      <section
        aria-labelledby="gap-heading"
        className="border-y border-rule bg-paper-deep/60"
      >
        <div className="mx-auto grid w-full max-w-[1280px] gap-10 px-6 py-20 lg:grid-cols-12 lg:gap-14 lg:px-10 lg:py-28">
          <div className="lg:col-span-6">
            <figure className="lg:sticky lg:top-24">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[24px] border border-rule bg-ink">
                <Image
                  src="/landing/analytics-laptop.jpg"
                  alt="A laptop displaying a detailed analytics dashboard"
                  fill
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  className="object-cover"
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-t from-ink/35 via-transparent to-transparent"
                />
                <span className="absolute left-4 top-4 rounded-md border border-paper/15 bg-ink/50 px-2.5 py-1 font-code text-[9px] uppercase tracking-[0.14em] text-paper backdrop-blur-md">
                  Read-only · 28ms · 6 rows
                </span>
              </div>
              <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft">
                <span>Every answer is a query you can read.</span>
                <span>Demo data</span>
              </figcaption>
            </figure>
          </div>

          <div className="lg:col-span-6 lg:py-2">
            <Eyebrow>The gap</Eyebrow>
            <h2
              id="gap-heading"
              className="font-display text-[clamp(2.4rem,4.3vw,4.1rem)] font-bold leading-[0.98] tracking-[-0.04em] text-ink"
            >
              Dashboards answer yesterday’s questions.
            </h2>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-ink-soft">
              The questions that matter arrive on Monday morning, not in last
              quarter’s dashboard. WhyQL is built for the long tail — the why,
              which, and what-changed questions that never make it onto a chart.
            </p>

            <div className="mt-8">
              {STORY_POINTS.map((p) => (
                <div key={p.n} className="border-t border-rule py-5">
                  <div className="flex gap-4">
                    <span className="pt-0.5 font-code text-[10px] tracking-[0.12em] text-clay">
                      {p.n}
                    </span>
                    <div>
                      <h3 className="text-[15px] font-semibold text-ink">{p.title}</h3>
                      <p className="mt-1.5 max-w-lg text-[13px] leading-6 text-ink-soft">
                        {p.desc}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <a
              href="#security"
              className="group mt-2 inline-flex items-center gap-2 text-[13px] font-semibold text-forest"
            >
              See the guardrails
              <ArrowRight
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </a>
          </div>
        </div>
      </section>

      {/* ── PIPELINE ─────────────────────────────────────────────────────── */}
      <section
        id="how-it-works"
        aria-labelledby="pipeline-heading"
        className="relative scroll-mt-24 overflow-hidden bg-forest text-paper"
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 dark-grid opacity-60" />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-lime/10 blur-[120px]"
        />
        <div className="relative mx-auto w-full max-w-[1280px] px-6 py-20 lg:px-10 lg:py-28">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-7">
              <Eyebrow dark>How it works</Eyebrow>
              <h2
                id="pipeline-heading"
                className="font-display text-[clamp(2.4rem,4.4vw,4.2rem)] font-bold leading-[0.98] tracking-[-0.04em] text-paper"
              >
                One question. Five guarded stages.
              </h2>
            </div>
            <p className="max-w-md text-[14px] leading-7 text-cream/65 lg:col-span-5 lg:pb-2">
              The model proposes. The system disposes. Each stage has one job,
              hands off an event, and can be trusted alone.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 lg:grid-cols-5">
            {STAGES.map((s, i) => (
              <div
                key={s.n}
                className={`relative border-l border-white/15 pb-10 pl-6 last:pb-0 lg:border-l-0 lg:border-t lg:pb-0 lg:pt-7 ${
                  i === 0 ? "lg:pl-0" : "lg:pl-6"
                }`}
              >
                <span
                  aria-hidden
                  className={`absolute -left-[4.5px] top-1.5 h-2 w-2 rounded-full bg-lime lg:-top-[4.5px] ${
                    i === 0 ? "lg:left-0" : "lg:left-6"
                  }`}
                />
                <div className="flex items-center gap-2.5">
                  <span className="font-code text-[10px] tracking-[0.12em] text-lime">
                    {s.n}
                  </span>
                  <s.icon className="h-3.5 w-3.5 text-cream/45" aria-hidden />
                </div>
                <h3 className="mt-3 font-display text-[24px] font-semibold leading-none tracking-[-0.02em] text-paper">
                  {s.title}
                </h3>
                <span className="mt-2 block font-code text-[9px] uppercase tracking-[0.16em] text-cream/35">
                  {s.ms}
                </span>
                <p className="mt-3 max-w-[230px] text-[12px] leading-6 text-cream/60">
                  {s.desc}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-12 flex flex-col gap-4 border-t border-white/15 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-code text-[9px] uppercase tracking-[0.18em] text-cream/45">
              The hand-off is an event, not a hope
            </p>
            <Link
              href="/ask"
              className="group inline-flex items-center gap-2 text-[13px] font-semibold text-lime"
            >
              See it run
              <ArrowRight
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </Link>
          </div>
        </div>
      </section>

      {/* ── SECURITY ─────────────────────────────────────────────────────── */}
      <section
        id="security"
        aria-labelledby="security-heading"
        className="mx-auto w-full max-w-[1280px] scroll-mt-24 px-6 py-20 lg:px-10 lg:py-28"
      >
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-4">
            <Eyebrow>Security</Eyebrow>
            <h2
              id="security-heading"
              className="font-display text-[clamp(2.2rem,3.8vw,3.5rem)] font-bold leading-[1] tracking-[-0.04em] text-ink"
            >
              Safe enough to point at production.
            </h2>
            <p className="mt-5 max-w-sm text-[14px] leading-7 text-ink-soft">
              Read-only isn’t a prompt instruction here. It’s the shape of the
              system — the connection, the parser, and the executor all agree.
            </p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-lg border border-rule bg-paper-deep/60 px-3 py-2">
              <BadgeCheck className="h-4 w-4 text-forest" aria-hidden />
              <span className="font-code text-[9px] uppercase tracking-[0.14em] text-ink-soft">
                No training on your schema
              </span>
            </div>
          </div>

          <div className="grid gap-x-10 gap-y-0 sm:grid-cols-2 lg:col-span-8">
            {GUARANTEES.map((g) => (
              <div key={g.title} className="border-t border-rule py-6">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rule bg-paper-deep/60">
                    <g.icon className="h-4 w-4 text-forest" aria-hidden />
                  </span>
                  <div>
                    <h3 className="text-[14px] font-semibold text-ink">{g.title}</h3>
                    <p className="mt-1.5 text-[12px] leading-6 text-ink-soft">{g.desc}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── WHO IT'S FOR ─────────────────────────────────────────────────── */}
      <section
        id="who"
        aria-labelledby="who-heading"
        className="scroll-mt-24 border-t border-rule bg-paper-deep/40"
      >
        <div className="mx-auto w-full max-w-[1280px] px-6 py-20 lg:px-10 lg:py-28">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-7">
              <Eyebrow>Who it’s for</Eyebrow>
              <h2
                id="who-heading"
                className="font-display text-[clamp(2.4rem,4.4vw,4.2rem)] font-bold leading-[0.98] tracking-[-0.04em] text-ink"
              >
                Built for the people who ask why.
              </h2>
            </div>
            <p className="max-w-md text-[14px] leading-7 text-ink-soft lg:col-span-5 lg:pb-2">
              Operators, analysts, and founders who need the answer before the
              next meeting — not a ticket in the queue.
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {PERSONAS.map((p) => (
              <Link
                key={p.role}
                href="/ask"
                className="group overflow-hidden rounded-[24px] border border-rule bg-paper transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-30px_rgba(10,31,51,0.3)]"
              >
                <div className="relative aspect-[4/5] overflow-hidden bg-paper-deep">
                  <Image
                    src={p.image}
                    alt={p.alt}
                    fill
                    sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
                    className="object-cover object-top transition-transform duration-700 group-hover:scale-[1.03]"
                  />
                  <span className="absolute left-4 top-4 rounded-full border border-paper/30 bg-paper/90 px-3 py-1 font-code text-[9px] uppercase tracking-[0.14em] text-ink backdrop-blur">
                    {p.role}
                  </span>
                </div>
                <div className="p-6">
                  <p className="font-display text-[23px] font-semibold leading-[1.2] tracking-[-0.02em] text-ink">
                    “{p.question}”
                  </p>
                  <p className="mt-3 text-[13px] leading-6 text-ink-soft">{p.desc}</p>
                  <div className="mt-5 flex items-center justify-between border-t border-rule pt-3">
                    <span className="text-[11px] font-semibold text-forest">
                      Ask this question
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 text-forest transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                      aria-hidden
                    />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ── FINAL CTA ────────────────────────────────────────────────────── */}
      <section aria-labelledby="cta-heading" className="mx-auto w-full max-w-[1280px] px-6 pb-20 pt-6 lg:px-10 lg:pb-28">
        <div className="grid overflow-hidden rounded-[28px] border border-forest/20 bg-forest text-paper lg:grid-cols-2">
          <div className="flex flex-col justify-between p-8 lg:p-14">
            <div>
              <Eyebrow dark>Start here</Eyebrow>
              <h2
                id="cta-heading"
                className="font-display text-[clamp(2.4rem,4.2vw,4rem)] font-bold leading-[0.98] tracking-[-0.04em] text-paper"
              >
                Your data already has the answer.
              </h2>
              <p className="mt-5 max-w-md text-[14px] leading-7 text-cream/65">
                All that was missing was someone to translate the question. That
                part takes two seconds now.
              </p>
            </div>
            <div>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/ask"
                  className="group inline-flex items-center justify-center gap-2 rounded-lg bg-lime px-6 py-3.5 text-[14px] font-semibold text-forest transition-colors hover:bg-lime-soft"
                >
                  Start asking
                  <ArrowRight
                    className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>
                <Link
                  href="/datasources"
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/20 px-5 py-3.5 text-[14px] font-semibold text-paper transition-colors hover:bg-white/5"
                >
                  <Database className="h-4 w-4 text-cream/60" aria-hidden />
                  Connect your data
                </Link>
              </div>
              <p className="mt-5 font-code text-[9px] uppercase tracking-[0.16em] text-cream/40">
                2 minutes to your first answer
              </p>
            </div>
          </div>

          <div className="relative min-h-[280px] lg:min-h-[420px]">
            <Image
              src="/landing/office.jpg"
              alt="A quiet modern office corridor with glass meeting rooms"
              fill
              sizes="(min-width: 1024px) 50vw, 100vw"
              className="object-cover"
            />
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-t from-forest/70 via-forest/10 to-transparent lg:bg-gradient-to-r lg:from-forest lg:via-forest/10 lg:to-transparent"
            />
            <div className="absolute bottom-5 left-5 rounded-xl border border-paper/20 bg-paper/90 px-4 py-3 backdrop-blur">
              <span className="font-code text-[8px] uppercase tracking-[0.16em] text-ink-soft">
                The place
              </span>
              <p className="mt-1 text-[12px] font-medium text-ink">
                Built for the Monday morning question.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ───────────────────────────────────────────────────────── */}
      <footer className="border-t border-rule bg-paper-deep/40">
        <div className="mx-auto w-full max-w-[1280px] px-6 py-14 lg:px-10">
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <Link href="/" className="flex items-center gap-2.5" aria-label="WhyQL home">
                <BrandLogo className="h-10" />
                <span className="font-display text-[28px] font-extrabold leading-none tracking-[-0.04em] text-ink">
                  WhyQL
                </span>
              </Link>
              <p className="mt-3 max-w-xs text-[13px] leading-6 text-ink-soft">
                Verified computation for your own database — question in, proof
                out.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 rounded-lg border border-rule bg-paper px-3 py-2">
                <span className="h-1.5 w-1.5 rounded-full bg-forest" />
                <span className="font-code text-[9px] uppercase tracking-[0.14em] text-ink-soft">
                  Read-only · Postgres &amp; MySQL
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-8">
              {FOOTER_COLS.map((col) => (
                <div key={col.head}>
                  <span className="font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft">
                    {col.head}
                  </span>
                  <div className="mt-3 flex flex-col gap-2.5">
                    {col.links.map((l) => (
                      <Link
                        key={l.label}
                        href={l.href}
                        className="text-[13px] text-ink/75 transition-colors hover:text-forest"
                      >
                        {l.label}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-12 flex flex-col gap-3 border-t border-rule pt-6 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[11px] text-ink-soft">
              © 2026 WhyQL. Built for people who ask why.
            </span>
            <span className="font-code text-[9px] uppercase tracking-[0.14em] text-ink-soft">
              Photography via Unsplash
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
