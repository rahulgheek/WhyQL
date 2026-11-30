"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { storeTokens } from "@/lib/tokenRefresh";
import BrandLogo from "@/app/components/BrandLogo";
import { AuthShell } from "@/app/auth/AuthShell";

/**
 * Target of the backend's OAuth 303 redirect: the token pair rides in the URL
 * fragment (#accessToken=...), which browsers never send to servers. Copies it
 * into localStorage exactly like the password login does, then continues home.
 */
type Step = "loading" | "error";

export default function OAuthCallbackPage() {
  const [step, setStep] = useState<Step>("loading");
  const [message, setMessage] = useState("");

  function setDescription(detail: string | null) {
    setStep("error");
    setMessage(detail ? `OAuth login failed: ${detail}` : "OAuth login returned no tokens");
  }

  useEffect(() => {
    const fragment = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(fragment);
    const accessToken = params.get("accessToken");
    const refreshToken = params.get("refreshToken");

    if (!accessToken || !refreshToken) {
      // Async dispatch: the fragment is only present client-side, and the
      // compiler warns on synchronous setState inside effects.
      const detail = params.get("errorDescription") ?? params.get("error");
      queueMicrotask(() => setDescription(detail));
      return;
    }

    const expiresInSeconds = Number(params.get("expiresInSeconds"));
    storeTokens({
      accessToken,
      refreshToken,
      expiresInSeconds: Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
        ? expiresInSeconds
        : 15 * 60,
    });
    // Scrub the tokens out of the address bar and continue.
    window.location.replace("/");
  }, []);

  if (step === "error") {
    return (
      <AuthShell
        eyebrow="OAuth sign-in"
        title="Sign-in failed"
        description={message}
      >
        <Link
          href="/login"
          className="inline-flex items-center gap-2 rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper transition hover:bg-forest-deep"
        >
          Back to login
        </Link>
      </AuthShell>
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] items-center justify-center bg-paper-deep px-4">
      <div className="flex flex-col items-center gap-4">
        <BrandLogo className="h-10 animate-gentle-pulse" />
        <p className="font-code text-[10px] uppercase tracking-[0.18em] text-ink-soft">
          Finishing sign-in…
        </p>
      </div>
    </div>
  );
}
