import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Frontend CORS.
 *
 * The backend owns the allowlist for browser calls to the API
 * (`WHYQL_CORS_ALLOWED_ORIGINS`). This file only governs responses served by
 * Next.js itself, so a deployment can expose the frontend to a trusted origin
 * without touching the backend config.
 *
 * `FRONTEND_CORS_ALLOWED_ORIGINS` is a comma-separated list of exact origins.
 * `*` is supported for public, credential-free access. An empty or missing
 * value disables cross-origin reads (same-origin requests are unaffected).
 *
 * A single configured origin is emitted as a constant, which is cache-safe.
 * Multiple origins are reflected from the request's Origin header; Next.js
 * controls the final Vary header on rendered pages, so deployments that rely
 * on a shared cache should keep this list to one origin (the usual case) or
 * terminate CORS at the CDN.
 */
const ALLOW_METHODS = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";
const DEFAULT_ALLOW_HEADERS =
  "Accept, Content-Type, Authorization, X-Requested-With";
const MAX_AGE = "86400";

function parseOrigins(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

const allowedOrigins = parseOrigins(
  process.env.FRONTEND_CORS_ALLOWED_ORIGINS,
);
const allowAnyOrigin = allowedOrigins.includes("*");
const singleOrigin =
  !allowAnyOrigin && allowedOrigins.length === 1 ? allowedOrigins[0] : null;

function corsOriginFor(requestOrigin: string | null): string | null {
  if (allowAnyOrigin) return "*";
  if (singleOrigin) {
    return requestOrigin === singleOrigin ? singleOrigin : null;
  }
  if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
    return requestOrigin;
  }
  return null;
}

/** Add Origin to Vary without clobbering the RSC/prefetch values Next.js sets. */
function appendVary(headers: Headers): void {
  const current = headers.get("Vary");
  if (!current) {
    headers.set("Vary", "Origin");
    return;
  }
  const values = current.split(",").map((value) => value.trim().toLowerCase());
  if (!values.includes("origin")) {
    headers.set("Vary", `${current}, Origin`);
  }
}

function applyCors(headers: Headers, requestOrigin: string | null): void {
  appendVary(headers);

  const allowedOrigin = corsOriginFor(requestOrigin);
  if (!allowedOrigin) return;

  headers.set("Access-Control-Allow-Origin", allowedOrigin);
  headers.set("Access-Control-Allow-Methods", ALLOW_METHODS);
  headers.set("Access-Control-Allow-Headers", DEFAULT_ALLOW_HEADERS);
  headers.set("Access-Control-Max-Age", MAX_AGE);
}

export function proxy(request: NextRequest): NextResponse {
  const origin = request.headers.get("origin");

  if (request.method === "OPTIONS") {
    const preflight = new NextResponse(null, { status: 204 });
    applyCors(preflight.headers, origin);

    // Reflect the headers the browser actually asked for, within the allowed
    // origin. This keeps preflight working when a caller adds a header such as
    // X-Request-Id without widening the allowlist for other origins.
    const requestedHeaders = request.headers.get(
      "access-control-request-headers",
    );
    if (requestedHeaders && corsOriginFor(origin)) {
      preflight.headers.set("Access-Control-Allow-Headers", requestedHeaders);
    }

    return preflight;
  }

  const response = NextResponse.next();
  applyCors(response.headers, origin);
  return response;
}

export const config = {
  // Pages and route handlers; skip Next.js internals and metadata icons.
  matcher: ["/((?!_next|favicon.ico|icon.png|apple-icon.png).*)"],
};
