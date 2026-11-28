"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { fetchCurrentUser, logout } from "@/lib/auth";

/**
 * Shared auth-aware site header. The marketing landing page gets a light,
 * editorial header; every application surface keeps the dark workspace chrome.
 */
export default function SiteHeader() {
  const pathname = usePathname();
  const isLanding = pathname === "/";

  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hovered, setHovered] = useState<
    "dashboard" | "ask" | "builder" | "datasources" | null
  >(null);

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

  if (isLanding) {
    return (
      <nav className="sticky top-0 z-50 border-b border-rule/70 bg-paper/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between px-6 lg:px-10">
          <Link href="/" className="flex items-baseline gap-1.5" aria-label="WhyQL home">
            <span className="font-display text-[26px] font-extrabold leading-none tracking-[-0.04em] text-ink">
              WhyQL
            </span>
            <span className="mb-0.5 h-1.5 w-1.5 rounded-full bg-clay" aria-hidden />
          </Link>

          <div className="hidden items-center gap-8 md:flex">
            <a href="#product" className="text-[13px] font-medium text-ink-soft transition-colors hover:text-ink">
              Product
            </a>
            <a href="#how-it-works" className="text-[13px] font-medium text-ink-soft transition-colors hover:text-ink">
              How it works
            </a>
            <a href="#security" className="text-[13px] font-medium text-ink-soft transition-colors hover:text-ink">
              Security
            </a>
            <a href="#who" className="text-[13px] font-medium text-ink-soft transition-colors hover:text-ink">
              Who it&apos;s for
            </a>
          </div>

          <div className="flex items-center gap-3">
            {checked ? (
              email ? (
                <>
                  <span className="hidden max-w-[180px] truncate text-[12px] text-ink-soft lg:block">
                    {email}
                  </span>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="hidden text-[13px] font-medium text-ink-soft transition-colors hover:text-ink sm:block"
                  >
                    Log out
                  </button>
                  <Link
                    href="/ask"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-[13px] font-semibold text-paper transition-colors hover:bg-forest-deep"
                  >
                    Open workspace
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="hidden text-[13px] font-medium text-ink-soft transition-colors hover:text-ink sm:block"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-[13px] font-semibold text-paper transition-colors hover:bg-forest-deep"
                  >
                    Start asking
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </>
              )
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden text-[13px] font-medium text-ink-soft transition-colors hover:text-ink sm:block"
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-[13px] font-semibold text-paper transition-colors hover:bg-forest-deep"
                >
                  Start asking
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="rounded-md p-2 text-ink transition-colors hover:bg-ink/5 md:hidden"
              aria-label="Toggle menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-rule bg-paper px-6 py-5 md:hidden">
            <div className="flex flex-col">
              {[
                ["Product", "#product"],
                ["How it works", "#how-it-works"],
                ["Security", "#security"],
                ["Who it's for", "#who"],
              ].map(([label, href]) => (
                <a
                  key={href}
                  href={href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="border-b border-rule/60 py-3 text-[15px] font-medium text-ink last:border-0"
                >
                  {label}
                </a>
              ))}
            </div>
            <div className="mt-4 flex items-center gap-4 pt-1">
              {email ? (
                <>
                  <Link
                    href="/ask"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-[14px] font-semibold text-forest"
                  >
                    Open workspace
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="text-[14px] text-ink-soft"
                  >
                    Log out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-[14px] font-medium text-ink-soft"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-[14px] font-semibold text-paper"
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

  const navLinks = (
    <div className="hidden items-center space-x-6 md:flex">
      <NavLink href="/" label="Home" active={false} />
      <NavLink
        href="/datasources"
        label="Data Sources"
        active={hovered === "datasources"}
        onMouseEnter={() => setHovered("datasources")}
        onMouseLeave={() => setHovered(null)}
      />
      <NavLink
        href="/ask"
        label="Ask"
        active={hovered === "ask"}
        onMouseEnter={() => setHovered("ask")}
        onMouseLeave={() => setHovered(null)}
      />
      <NavLink
        href="/dashboard"
        label="Dashboards"
        active={hovered === "dashboard"}
        onMouseEnter={() => setHovered("dashboard")}
        onMouseLeave={() => setHovered(null)}
      />
      <NavLink
        href="/builder"
        label="Boards"
        active={hovered === "builder"}
        onMouseEnter={() => setHovered("builder")}
        onMouseLeave={() => setHovered(null)}
      />
    </div>
  );

  return (
    <nav className="sticky top-0 z-40 shrink-0 border-b border-white/10 bg-[#0a0b12]/80 px-6 py-4 backdrop-blur">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="flex items-center gap-2 font-semibold tracking-tight text-white"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-indigo-500 text-sm font-bold text-white">
              Q
            </span>
            <span>WhyQL</span>
          </Link>
          {navLinks}
        </div>
        <div className="flex items-center gap-3">
          {checked ? (
            email ? (
              <div className="hidden items-center gap-3 md:flex">
                <span className="text-sm font-medium text-slate-300">{email}</span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded border border-white/20 px-3 py-1.5 text-sm font-medium text-slate-300 transition hover:border-white/30 hover:bg-white/10"
                >
                  Log out
                </button>
              </div>
            ) : (
              <div className="hidden space-x-3 md:flex">
                <Link href="/login" className="text-sm font-medium text-slate-400 transition hover:text-white">
                  Login
                </Link>
                <Link
                  href="/register"
                  className="rounded border border-white/20 px-3 py-1.5 text-sm font-medium text-slate-400 transition hover:border-white/30 hover:bg-white/10 hover:text-white"
                >
                  Register
                </Link>
              </div>
            )
          ) : null}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="rounded p-2 text-slate-300 transition hover:bg-white/10 hover:text-white md:hidden"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="animate-fade-in border-t border-white/10 bg-[#0a0b12]/95 p-4 backdrop-blur md:hidden">
          <div className="space-y-4">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-slate-300 transition hover:text-white"
            >
              Home
            </Link>
            <Link
              href="/datasources"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-slate-300 transition hover:text-white"
            >
              Data Sources
            </Link>
            <Link
              href="/ask"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-slate-300 transition hover:text-white"
            >
              Ask
            </Link>
            <Link
              href="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-slate-300 transition hover:text-white"
            >
              Dashboards
            </Link>
            <Link
              href="/builder"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-slate-300 transition hover:text-white"
            >
              Boards
            </Link>
            {checked ? (
              email ? (
                <div className="border-t border-white/10 pt-4">
                  <span className="mb-2 block text-xs font-medium text-slate-500">
                    {email}
                  </span>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full rounded border border-white/20 py-2 text-left text-sm font-medium text-slate-300 transition hover:border-white/30 hover:bg-white/10"
                  >
                    Log out
                  </button>
                </div>
              ) : (
                <div className="space-y-3 border-t border-white/10 pt-4">
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block py-2 text-sm font-medium text-slate-300 transition hover:text-white"
                  >
                    Login
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block rounded border border-white/20 py-2 text-sm font-medium text-slate-300 transition hover:text-white"
                  >
                    Register
                  </Link>
                </div>
              )
            ) : null}
          </div>
        </div>
      )}
    </nav>
  );
}

function NavLink({
  href,
  label,
  active,
  onMouseEnter,
  onMouseLeave,
}: {
  href: string;
  label: string;
  active: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}) {
  return (
    <Link
      href={href}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`text-sm font-medium transition-colors ${
        active ? "text-indigo-400" : "text-slate-400 hover:text-white"
      }`}
    >
      {label}
    </Link>
  );
}
