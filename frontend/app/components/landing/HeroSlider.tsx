"use client";

import Image from "next/image";
import { useEffect, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Pause, Play, ShieldCheck } from "lucide-react";

type Slide = {
  kicker: string;
  image: string;
  alt: string;
  position: string;
  metaLabel: string;
  metaTime: string;
  question: string;
  bars: number[];
  dip: number | null;
  stats: { value: string; label: string; tone: "up" | "down" }[];
  footer: string;
};

const SLIDES: Slide[] = [
  {
    kicker: "The Monday question",
    image: "/landing/hero-conversation.jpg",
    alt: "Two colleagues working through a data question together at a laptop",
    position: "object-[center_42%]",
    metaLabel: "Live answer",
    metaTime: "2.4s",
    question: "Why did Q3 orders dip in EU Central?",
    bars: [45, 60, 34, 72, 52],
    dip: 2,
    stats: [
      { value: "−14.2%", label: "EU Central", tone: "down" },
      { value: "+8.4%", label: "US West", tone: "up" },
    ],
    footer: "Grounded in 6 rows · read-only SQL",
  },
  {
    kicker: "The evidence",
    image: "/landing/analytics-laptop.jpg",
    alt: "A laptop displaying a detailed analytics dashboard",
    position: "object-[center_20%]",
    metaLabel: "Guarded query",
    metaTime: "28ms",
    question: "Which cohorts are driving the renewal drag?",
    bars: [38, 66, 48, 58, 30],
    dip: 4,
    stats: [
      { value: "−$412.8k", label: "Enterprise", tone: "down" },
      { value: "+3.1%", label: "SMB", tone: "up" },
    ],
    footer: "AST validated · SELECT only",
  },
  {
    kicker: "The place",
    image: "/landing/office.jpg",
    alt: "A quiet modern office corridor with glass meeting rooms",
    position: "object-center",
    metaLabel: "Grounded answer",
    metaTime: "1.9s",
    question: "Where is growth coming from this quarter?",
    bars: [32, 48, 56, 68, 84],
    dip: null,
    stats: [
      { value: "+18.6%", label: "US West", tone: "up" },
      { value: "+9.2%", label: "APAC", tone: "up" },
    ],
    footer: "4 sources · one question",
  },
];

const AUTOPLAY_MS = 6000;

/**
 * Hero carousel. Auto-advances slowly, pauses on hover/focus, stops after a
 * manual change, and never auto-advances for reduced-motion visitors. The
 * answer card is the same component on every slide, so the numbers stay in
 * sync with the photo without duplicating markup.
 */
export default function HeroSlider() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setReducedMotion(query.matches);
      if (query.matches) setPlaying(false);
    };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!playing || hovering || focusWithin || reducedMotion) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % SLIDES.length);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [playing, hovering, focusWithin, reducedMotion]);

  function selectSlide(next: number) {
    setIndex((next + SLIDES.length) % SLIDES.length);
    setPlaying(false);
  }

  function step(direction: 1 | -1) {
    setIndex((current) => (current + direction + SLIDES.length) % SLIDES.length);
    setPlaying(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      step(1);
    }
  }

  const slide = SLIDES[index];

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="WhyQL in practice"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setFocusWithin(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocusWithin(false);
        }
      }}
      onKeyDown={handleKeyDown}
    >
      <figure className="rounded-[28px] border border-rule bg-paper p-2 shadow-[0_40px_90px_-60px_rgba(10,31,51,0.45)]">
        <div className="relative aspect-[4/3] overflow-hidden rounded-[22px] bg-paper-deep sm:aspect-[16/10] lg:aspect-[21/9]">
          {SLIDES.map((item, i) => (
            <div
              key={item.image}
              aria-hidden={i !== index}
              className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                i === index ? "opacity-100" : "opacity-0"
              }`}
            >
              <Image
                src={item.image}
                alt={item.alt}
                fill
                loading="eager"
                fetchPriority={i === 0 ? "high" : "auto"}
                sizes="(min-width: 1280px) 1200px, 100vw"
                className={`object-cover ${item.position} transition-transform duration-[7000ms] ease-out ${
                  i === index ? "scale-[1.03]" : "scale-100"
                }`}
              />
            </div>
          ))}

          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-t from-[#06192b]/45 via-transparent to-[#06192b]/10"
          />

          <span className="absolute left-4 top-4 rounded-full border border-white/40 bg-white/85 px-3 py-1 font-code text-[9px] uppercase tracking-[0.16em] text-ink shadow-sm backdrop-blur-md">
            {slide.kicker}
          </span>
          <span className="absolute right-4 top-4 rounded-full border border-white/20 bg-ink/35 px-3 py-1 font-code text-[10px] tracking-[0.14em] text-white backdrop-blur-md">
            {String(index + 1).padStart(2, "0")}
            <span className="opacity-60"> / {String(SLIDES.length).padStart(2, "0")}</span>
          </span>

          <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2">
            {!reducedMotion && (
              <button
                type="button"
                onClick={() => setPlaying((value) => !value)}
                aria-label={playing ? "Pause slideshow" : "Play slideshow"}
                title={playing ? "Pause slideshow" : "Play slideshow"}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/50 bg-white/90 text-ink shadow-sm backdrop-blur-md transition-colors hover:bg-white"
              >
                {playing ? (
                  <Pause className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous slide"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/50 bg-white/90 text-ink shadow-sm backdrop-blur-md transition-colors hover:bg-white"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next slide"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/50 bg-white/90 text-ink shadow-sm backdrop-blur-md transition-colors hover:bg-white"
            >
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      </figure>

      {/* Answer card: below the photo on small screens, overlapping its
          bottom-left corner on large ones. */}
      <div className="relative z-10 mt-5 w-full rounded-2xl border border-rule bg-paper p-5 shadow-[0_28px_70px_-36px_rgba(10,31,51,0.4)] lg:-mt-32 lg:ml-8 lg:w-[380px]">
        <div key={index} className="animate-slide-in-up">
          <div className="flex items-center gap-2 font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-clay" />
            {slide.metaLabel}
            <span className="ml-auto normal-case tracking-normal">{slide.metaTime}</span>
          </div>
          <p className="mt-2.5 font-display text-[21px] font-semibold leading-[1.2] tracking-[-0.02em] text-ink">
            “{slide.question}”
          </p>
          <div className="mt-4 flex items-end justify-between gap-4">
            <div className="flex h-10 items-end gap-1" aria-hidden>
              {slide.bars.map((height, i) => (
                <span
                  key={i}
                  className={`w-2.5 rounded-sm ${
                    i === slide.dip ? "bg-clay" : "bg-forest/80"
                  }`}
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>
            {slide.stats.map((stat) => (
              <div key={stat.label} className="text-right">
                <span
                  className={`block font-code text-[15px] font-semibold ${
                    stat.tone === "down" ? "text-clay" : "text-forest"
                  }`}
                >
                  {stat.value}
                </span>
                <span className="block text-[10px] text-ink-soft">{stat.label}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center gap-1.5 border-t border-rule pt-3 text-[10px] text-ink-soft">
            <ShieldCheck className="h-3.5 w-3.5 text-forest" aria-hidden />
            {slide.footer}
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-1" role="group" aria-label="Choose a slide">
          {SLIDES.map((item, i) => (
            <button
              key={item.kicker}
              type="button"
              onClick={() => selectSlide(i)}
              aria-label={`Show slide ${i + 1}: ${item.kicker}`}
              aria-current={i === index ? "true" : undefined}
              className="group flex h-8 items-center px-1.5"
            >
              <span
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === index
                    ? "w-8 bg-forest"
                    : "w-3 bg-rule group-hover:bg-clay/60"
                }`}
              />
            </button>
          ))}
          <span
            className="ml-2 hidden font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft sm:block"
            aria-hidden
          >
            {String(index + 1).padStart(2, "0")} / {String(SLIDES.length).padStart(2, "0")} ·{" "}
            {slide.kicker}
          </span>
        </div>
        <span
          className="hidden font-code text-[9px] uppercase tracking-[0.16em] text-ink-soft sm:block"
          aria-hidden
        >
          Use ← → to browse
        </span>
      </div>

      <p className="sr-only" aria-live={playing ? "off" : "polite"}>
        Slide {index + 1} of {SLIDES.length}: {slide.kicker}. {slide.question}
      </p>
    </div>
  );
}
