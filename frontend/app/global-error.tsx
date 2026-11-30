"use client";

/* eslint-disable @next/next/no-img-element -- the error boundary stays dependency-free */

/**
 * Root error boundary. Next renders this in place of the root layout when a
 * render error escapes, so it must provide its own <html> and <body>.
 * Deliberately dependency-free and inline-styled: it must survive the same
 * failure it is reporting.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          background: "#f5f9fd",
          color: "#0a1f33",
          fontFamily:
            'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
        }}
      >
        <main
          style={{
            minHeight: "100vh",
            display: "grid",
            placeItems: "center",
            padding: "2rem",
          }}
        >
          <div style={{ width: "100%", maxWidth: "34rem" }}>
            <img
              src="/whyqllogo.png"
              alt="WhyQL"
              width={300}
              height={205}
              style={{
                display: "block",
                width: "auto",
                height: "2.5rem",
                marginBottom: "1.5rem",
              }}
            />
            <p
              style={{
                margin: 0,
                fontSize: "0.65rem",
                letterSpacing: "0.18em",
                textTransform: "uppercase",
                color: "#5a7186",
              }}
            >
              WhyQL / Unexpected error
            </p>
            <h1
              style={{
                margin: "0.9rem 0 0",
                fontFamily:
                  'Manrope, Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
                fontSize: "clamp(2.2rem, 6vw, 3.4rem)",
                fontWeight: 800,
                lineHeight: 1.02,
                letterSpacing: "-0.04em",
              }}
            >
              Something went wrong.
            </h1>
            <p
              style={{
                margin: "1rem 0 0",
                fontSize: "0.95rem",
                lineHeight: 1.7,
                color: "#5a7186",
              }}
            >
              The page hit an unexpected error. Your data and connections were
              not changed.
            </p>
            {error.digest ? (
              <p
                style={{
                  margin: "0.75rem 0 0",
                  fontSize: "0.7rem",
                  color: "#7d93a8",
                }}
              >
                Reference: {error.digest}
              </p>
            ) : null}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.75rem",
                marginTop: "1.75rem",
              }}
            >
              <button
                type="button"
                onClick={() => retry()}
                style={{
                  cursor: "pointer",
                  border: "1px solid #0b3b63",
                  borderRadius: "0.5rem",
                  background: "#0b3b63",
                  color: "#ffffff",
                  padding: "0.7rem 1.1rem",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                }}
              >
                Try again
              </button>
              <a
                href="/"
                style={{
                  border: "1px solid rgba(10, 31, 51, 0.18)",
                  borderRadius: "0.5rem",
                  color: "#0a1f33",
                  padding: "0.7rem 1.1rem",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                Back to WhyQL
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
