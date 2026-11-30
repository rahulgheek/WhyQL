import type { ReactNode } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import BrandLogo from "@/app/components/BrandLogo";

/**
 * Shared frame for the sign-in, registration and verification screens. The
 * left panel carries the landing page's deep-blue voice; the right panel is a
 * white sheet for the form, so auth feels like the rest of the product.
 */
export function AuthShell({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[calc(100dvh-4rem)] items-center bg-paper-deep px-4 py-10 sm:py-14">
      <div className="mx-auto grid w-full max-w-4xl overflow-hidden rounded-[26px] border border-rule bg-paper shadow-[0_40px_100px_-60px_rgba(10,31,51,0.55)] lg:grid-cols-[0.85fr_1fr]">
        <aside className="relative hidden overflow-hidden bg-forest p-10 text-paper lg:flex lg:flex-col lg:justify-between">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 dark-grid opacity-50"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-lime/10 blur-[90px]"
          />

          <div className="relative">
            <Link href="/" className="flex items-center gap-2.5" aria-label="WhyQL home">
              <BrandLogo className="h-9" preload />
              <span className="font-display text-[23px] font-extrabold leading-none tracking-[-0.04em] text-paper">
                WhyQL
              </span>
            </Link>

            <p className="mt-12 font-code text-[10px] uppercase tracking-[0.18em] text-lime">
              WhyQL workspace
            </p>
            <h2 className="mt-4 font-display text-[34px] font-bold leading-[1.02] tracking-[-0.04em] text-paper">
              Ask your data why.
            </h2>
            <p className="mt-4 text-[13px] leading-6 text-cream/65">
              Plain-English questions become validated, read-only SQL — with the
              chart, the query, and a narrative grounded in the rows that
              answered it.
            </p>
          </div>

          <ul className="relative mt-10 space-y-3 text-[12px] text-cream/70">
            {[
              "Read-only SELECTs, enforced before execution",
              "Answers cite the rows that produced them",
              "Your schema and credentials stay yours",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lime" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
        </aside>

        <div className="p-7 sm:p-10">
          <Link
            href="/"
            className="mb-8 flex items-center gap-2.5 lg:hidden"
            aria-label="WhyQL home"
          >
            <BrandLogo className="h-8" />
            <span className="font-display text-[20px] font-extrabold leading-none tracking-[-0.04em] text-ink">
              WhyQL
            </span>
          </Link>

          <p className="font-code text-[10px] uppercase tracking-[0.18em] text-ink-soft">
            {eyebrow}
          </p>
          <h1 className="mt-2 font-display text-[30px] font-bold leading-tight tracking-[-0.035em] text-ink">
            {title}
          </h1>
          <p className="mt-2 text-[13px] leading-6 text-ink-soft">{description}</p>

          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  );
}
