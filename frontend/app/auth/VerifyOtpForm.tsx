"use client";

import { useState } from "react";
import { authVerifyOtp, authResendOtp } from "@/lib/auth";

/**
 * Shared OTP verification form: 6-digit code entry plus resend. Used by the
 * login page (unverified-account flow) and inline on the register success
 * screen so a fresh registration can verify without hunting for the form.
 */
export function VerifyOtpForm({
  email,
  onVerified,
}: {
  email: string;
  onVerified: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setBusy(true);
    try {
      await authVerifyOtp(email, code);
      onVerified();
    } catch (err: any) {
      setError(err.message || "Verification failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setError("");
    setInfo("");
    setBusy(true);
    try {
      await authResendOtp(email);
      setInfo("A new code is on its way — check your inbox.");
    } catch (err: any) {
      setError(err.message || "Failed to resend code");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleVerify} className="space-y-4">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}
      {info && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12px] text-emerald-700">
          {info}
        </div>
      )}
      <div>
        <label className="mb-1.5 block text-[12px] font-semibold text-ink">
          6-digit code sent to {email}
        </label>
        <input
          type="text"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className="input-refined text-center text-lg tracking-[0.4em]"
          placeholder="000000"
        />
      </div>
      <button
        type="submit"
        disabled={code.length !== 6 || busy}
        className="w-full rounded-lg bg-forest px-4 py-2.5 text-[13px] font-semibold text-paper shadow-[0_14px_30px_-16px_rgba(11,59,99,0.55)] transition hover:bg-forest-deep disabled:opacity-50"
      >
        {busy ? "Verifying…" : "Verify"}
      </button>
      <p className="text-center text-[12px] text-ink-soft">
        Didn&apos;t get a code?{" "}
        <button
          type="button"
          onClick={handleResend}
          disabled={busy}
          className="font-semibold text-forest hover:underline"
        >
          Resend OTP
        </button>
      </p>
    </form>
  );
}
