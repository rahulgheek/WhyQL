"use client";

import { useEffect, useState } from "react";
import { authLogin } from "@/lib/auth";
import { OAuthButton } from "@/app/auth/OAuthButton";
import { VerifyOtpForm } from "@/app/auth/VerifyOtpForm";
import { AuthShell } from "@/app/auth/AuthShell";
import Link from "next/link";

export default function LoginPage() {
  const [step, setStep] = useState<"login" | "verify">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  // Set by app/lib redirect on auth failure — read post-mount to avoid
  // useSearchParams static-render requirements.
  const [expiredBanner, setExpiredBanner] = useState("");

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("expired") === "1") {
      setExpiredBanner("Your session expired — please sign in again.");
    }
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await authLogin(email, password);
      // eslint-disable-next-line no-restricted-globals
      window.location.href = "/";
    } catch (err: any) {
      if (err?.code === "ACCOUNT_NOT_VERIFIED") {
        // Unverified account: the OTP form is the fix, not an error dead-end.
        setStep("verify");
        setError("Your email isn't verified yet — enter the 6-digit code we sent you.");
      } else {
        setError(err.message || "Login failed");
      }
    }
  }

  return (
    <AuthShell
      eyebrow={step === "login" ? "Account access" : "Email verification"}
      title={step === "login" ? "Log in" : "Verify your email"}
      description={
        step === "login"
          ? "Welcome back. Sign in to keep asking questions of your data."
          : `Enter the 6-digit code sent to ${email || "your inbox"}.`
      }
    >
      {step === "login" ? (
        <>
          {expiredBanner && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] text-amber-800">
              {expiredBanner}
            </div>
          )}
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-[12px] font-semibold text-ink">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-refined"
                placeholder="you@company.com"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[12px] font-semibold text-ink">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-refined"
                placeholder="Your password"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:opacity-50"
              disabled={!email || !password}
            >
              Log in
            </button>
          </form>

          <div className="my-6 flex items-center gap-3 text-[11px] uppercase tracking-[0.12em] text-ink-soft">
            <span className="h-px flex-1 bg-rule" />
            or
            <span className="h-px flex-1 bg-rule" />
          </div>

          <div className="space-y-2">
            <OAuthButton provider="github" label="Continue with GitHub" />
            <OAuthButton provider="google" label="Continue with Google" />
          </div>

          <p className="mt-5 text-center text-[12px] text-ink-soft">
            Need to verify your email?{" "}
            <button
              type="button"
              onClick={() => {
                if (!email) {
                  setError("Enter your email above first, then open the verification form.");
                  return;
                }
                setError("");
                setStep("verify");
              }}
              className="font-semibold text-forest hover:underline"
            >
              Enter verification code
            </button>
          </p>

          <p className="mt-4 border-t border-rule pt-4 text-center text-[12px] text-ink-soft">
            Don&apos;t have an account?{" "}
            <Link href="/register" className="font-semibold text-forest hover:underline">
              Create one
            </Link>
          </p>
        </>
      ) : (
        <>
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
              {error}
            </div>
          )}
          <VerifyOtpForm
            email={email}
            onVerified={() => {
              window.location.href = "/";
            }}
          />
          <p className="mt-5 text-center text-[12px] text-ink-soft">
            <button
              type="button"
              onClick={() => setStep("login")}
              className="font-semibold text-forest hover:underline"
            >
              Back to login
            </button>
          </p>
        </>
      )}
    </AuthShell>
  );
}
