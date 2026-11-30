"use client";

import { useState } from "react";
import { authRegister } from "@/lib/auth";
import { OAuthButton } from "@/app/auth/OAuthButton";
import { VerifyOtpForm } from "@/app/auth/VerifyOtpForm";
import { AuthShell } from "@/app/auth/AuthShell";
import Link from "next/link";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await authRegister(email, password);
      setSent(true);
    } catch (err: any) {
      setError(err.message || "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <AuthShell
        eyebrow="Check your inbox"
        title="Verify your email"
        description={`We sent a 6-digit verification code to ${email}. Enter it below to activate your account.`}
      >
        <VerifyOtpForm
          email={email}
          onVerified={() => {
            window.location.href = "/";
          }}
        />
        <p className="mt-5 text-center text-[12px] text-ink-soft">
          <Link href="/login" className="font-semibold text-forest hover:underline">
            Back to login
          </Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow="Create account"
      title="Start asking"
      description="Create your WhyQL account to start asking questions about your data."
    >
      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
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
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input-refined"
            placeholder="At least 8 characters"
          />
        </div>
        <button
          type="submit"
          className="w-full rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:opacity-50"
          disabled={!email || !password || busy}
        >
          {busy ? "Sending code…" : "Register & send OTP"}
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

      <p className="mt-5 border-t border-rule pt-4 text-center text-[12px] text-ink-soft">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-forest hover:underline">
          Log in
        </Link>
      </p>
    </AuthShell>
  );
}
