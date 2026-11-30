"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { fetchCurrentUser, logout } from "@/lib/auth";
import BrandLogo from "@/app/components/BrandLogo";

/**
 * Shared auth-aware site header. One dark navy bar spans the whole product:
 * the light-blue and white logo needs a deep ground, and the dark bar frames
 * the light editorial pages below it. The links switch between marketing
 * anchors on the landing page and workspace routes everywhere else.
 */
const LANDING_LINKS = [
  { label: "Product", href: "#product" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Security", href: "#security" },
  { label: "Who it's for", href: "#who" },
];

const APP_LINKS = [
  { label: "Data sources", href: "/datasources" },
  { label: "Ask", href: "/ask" },
  { label: "Dashboards", href: "/dashboard" },
  { label: "Boards", href: "/builder" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const links = isLanding ? LANDING_LINKS : APP_LINKS;

  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    fetchCurrentUser()
      .then((me) => setEmail(me?.email ?? null))
      .catch(() => setEmail(null))
      .finally(() => setChecked(true));
  }, []);

  function handleLogout() {
    logout();
    setEmail(null);
    window.location.href = "/login";
  }

  function isActive(href: string) {
    if (href.startsWith("#")) return false;
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <nav className="sticky top-0 z-50 shrink-0 border-b border-night-line/70 bg-night/95 px-6 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-6">
        <div className="flex min-w-0 items-center gap-9">
          <Link
            href="/"
            className="group flex shrink-0 items-center gap-2.5"
            aria-label="WhyQL home"
          >
            <BrandLogo className="h-9" preload />
            <span className="font-display text-[23px] font-extrabold leading-none tracking-[-0.04em] text-paper">
              WhyQL
            </span>
          </Link>

          <div className="hidden items-center gap-7 md:flex">
            {links.map((link) =>
              link.href.startsWith("#") ? (
                <a
                  key={link.href}
                  href={link.href}
                  className="text-[12px] font-medium text-cream-soft transition-colors hover:text-paper"
                >
                  {link.label}
                </a>
              ) : (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`text-[12px] font-medium transition-colors ${
                    isActive(link.href)
                      ? "text-sage"
                      : "text-cream-soft hover:text-paper"
                  }`}
                >
                  {link.label}
                </Link>
              ),
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {checked ? (
            email ? (
              <>
                <span className="hidden max-w-[180px] truncate text-[12px] text-cream-soft lg:block">
                  {email}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="hidden text-[12px] font-medium text-cream-soft transition-colors hover:text-paper sm:block"
                >
                  Log out
                </button>
                <Link
                  href="/ask"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cream px-4 py-2 text-[12px] font-semibold text-forest transition-colors hover:bg-paper"
                >
                  Open workspace
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden text-[12px] font-medium text-cream-soft transition-colors hover:text-paper sm:block"
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cream px-4 py-2 text-[12px] font-semibold text-forest transition-colors hover:bg-paper"
                >
                  Start asking
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </>
            )
          ) : (
            <span className="h-8 w-24" aria-hidden />
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="rounded-lg p-2 text-cream-soft transition-colors hover:bg-night-soft hover:text-paper md:hidden"
            aria-label="Toggle menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="animate-fade-in border-t border-night-line/70 bg-night px-6 py-4 md:hidden">
          <div className="flex flex-col">
            {links.map((link) =>
              link.href.startsWith("#") ? (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="border-b border-night-line/50 py-3 text-[14px] font-medium text-cream-soft last:border-0 hover:text-paper"
                >
                  {link.label}
                </a>
              ) : (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`border-b border-night-line/50 py-3 text-[14px] font-medium last:border-0 ${
                    isActive(link.href) ? "text-sage" : "text-cream-soft hover:text-paper"
                  }`}
                >
                  {link.label}
                </Link>
              ),
            )}
          </div>

          <div className="mt-4 flex items-center gap-4 border-t border-night-line/60 pt-4">
            {email ? (
              <>
                <Link
                  href="/ask"
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-[13px] font-semibold text-sage"
                >
                  Open workspace
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-[13px] text-cream-soft hover:text-paper"
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-[13px] font-medium text-cream-soft hover:text-paper"
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cream px-4 py-2 text-[13px] font-semibold text-forest"
                >
                  Start asking
                  <ArrowUpRight className="h-4 w-4" aria-hidden />
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
