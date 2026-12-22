import { getDatabase } from "@netlify/database";
import { isValidSignature } from "../../lib/trial-keys.mjs";

export default async (req) => {
  const url = new URL(req.url);
  const token = (url.searchParams.get("token") || "").trim();
  const exp = Number(url.searchParams.get("exp") || "0");
  const sig = (url.searchParams.get("sig") || "").trim();
  const now = Math.floor(Date.now() / 1000);

  const revoked = new Set(
    (process.env.REVOKED_TOKENS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  if (!token || !Number.isFinite(exp) || exp <= 0 || now > exp) {
    return new Response("Trial link expired or invalid.", { status: 403 });
  }

  if (revoked.has(token)) {
    return new Response("Trial access revoked.", { status: 403 });
  }

  const secret = process.env.TRIAL_SECRET;
  if (!secret) {
    return new Response("Missing TRIAL_SECRET.", { status: 500 });
  }

  if (!isValidSignature(secret, token, exp, sig)) {
    return new Response("Unauthorized.", { status: 401 });
  }

  // Links signed outside the /keys page have no row here and stay valid until they expire.
  // If revocations can't be read, refuse rather than serve a key that may be revoked.
  try {
    const { sql } = getDatabase();
    const [key] = await sql`SELECT revoked_at FROM trial_keys WHERE token = ${token}`;
    if (key?.revoked_at) {
      return new Response("Trial access revoked.", { status: 403 });
    }
  } catch (error) {
    console.error("Could not check whether the key is revoked:", error.cause?.message ?? error.name);
    return new Response("Trial temporarily unavailable.", { status: 503 });
  }

  const upstreamUrl = process.env.TRIAL_M3U_URL;
  if (!upstreamUrl) {
    return new Response("Missing TRIAL_M3U_URL.", { status: 500 });
  }

  const upstream = await fetch(upstreamUrl, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0" },
  });

  if (!upstream.ok) {
    return new Response("Upstream playlist unavailable.", { status: 502 });
  }

  const body = await upstream.text();
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "audio/x-mpegurl; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  });
};

export const config = {
  path: "/trial",
};
