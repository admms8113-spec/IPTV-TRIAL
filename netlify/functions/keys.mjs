import { redirectToSignIn } from "@netlify/access";
import { getDatabase } from "@netlify/database";
import { newToken, trialLink } from "../../lib/trial-keys.mjs";

const DURATIONS = [
  { hours: 6, label: "6 hours" },
  { hours: 24, label: "24 hours" },
  { hours: 48, label: "2 days" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "7 days" },
];
const DEFAULT_HOURS = 24;
const MAX_LABEL = 60;

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Never let the CDN keep a signed-in page and show it to someone else.
      "Cache-Control": "private, no-store",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      "Referrer-Policy": "same-origin",
      "X-Robots-Tag": "noindex",
    },
  });
}

function timeLeft(seconds) {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min left`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h left`;
  return `${Math.round(seconds / 86400)} days left`;
}

function renderKey(key, { now, origin, secret, newId }) {
  const exp = Number(key.expires_at);
  const active = !key.revoked_at && exp > now;
  const status = key.revoked_at ? "Revoked" : active ? timeLeft(exp - now) : "Expired";
  const name = escapeHtml(key.label || `Key ${key.id}`);
  const isNew = active && key.id === newId;
  const link = active ? escapeHtml(trialLink(origin, secret, key.token, exp)) : "";

  return `<li id="key-${key.id}" class="key${active ? "" : " is-off"}${isNew ? " is-new" : ""}">
    <div class="key-head">
      <h3>${name}</h3>
      <span class="status">${status}</span>
    </div>
    ${
      active
        ? `<input class="link" type="text" readonly value="${link}" aria-label="Trial link for ${name}">
    <div class="actions">
      <button type="button" class="copy" data-link="${link}">Copy link</button>
      <form method="post" action="/keys" data-confirm="Revoke ${name}? The link stops working straight away.">
        <input type="hidden" name="action" value="revoke">
        <input type="hidden" name="id" value="${key.id}">
        <button type="submit" class="quiet">Revoke</button>
      </form>
    </div>`
        : ""
    }
  </li>`;
}

function renderPage({ keys, now, origin, secret, newId, isPreview, error }) {
  const isActive = (k) => !k.revoked_at && Number(k.expires_at) > now;
  const active = keys.filter(isActive);
  const ended = keys.filter((k) => !isActive(k));
  const render = (k) => renderKey(k, { now, origin, secret, newId });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Trial keys</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;600;700&family=IBM+Plex+Mono&display=swap">
  <link rel="stylesheet" href="/keys.css">
  <script src="/keys.js" defer></script>
</head>
<body>
  <main>
    <section class="maker">
      <h1>Trial keys</h1>
      ${isPreview ? `<p class="note">This is a preview. Links made here won't open in a TV app. Make real keys on the live site.</p>` : ""}
      ${error ? `<p class="note error" role="alert">${escapeHtml(error)}</p>` : ""}
      <form method="post" action="/keys">
        <input type="hidden" name="action" value="create">
        <label for="label">Who is it for? <span>Optional</span></label>
        <input id="label" name="label" type="text" maxlength="${MAX_LABEL}" autocomplete="off">
        <fieldset>
          <legend>How long should it last?</legend>
          <div class="durations">
            ${DURATIONS.map(
              (d) =>
                `<label><input type="radio" name="hours" value="${d.hours}"${d.hours === DEFAULT_HOURS ? " checked" : ""}><span>${d.label}</span></label>`
            ).join("")}
          </div>
        </fieldset>
        <button type="submit">Make key</button>
      </form>
      <p class="caution"><strong>Use a trial playlist.</strong> Anyone with a key can read every stream address in the playlist, including any login inside it.</p>
    </section>
    <section class="list">
      <h2>Working now</h2>
      ${active.length ? `<ul>${active.map(render).join("")}</ul>` : `<p class="empty">No working keys. Make one and its link appears here, ready to copy.</p>`}
      ${ended.length ? `<details><summary>Ended keys (${ended.length})</summary><ul>${ended.map(render).join("")}</ul></details>` : ""}
      <p class="sr-only" role="status" id="announce"></p>
    </section>
  </main>
</body>
</html>`;
}

function isSameSite(req, url) {
  try {
    return new URL(req.headers.get("origin")).host === url.host;
  } catch {
    return false;
  }
}

const backToKeys = (query = "") =>
  new Response(null, { status: 303, headers: { Location: `/keys${query}`, "Cache-Control": "private, no-store" } });

export default async (req, context) => {
  if (!context.user) return redirectToSignIn({ redirectPath: "/keys" });

  const url = new URL(req.url);
  const secret = process.env.TRIAL_SECRET;
  if (!secret) return html("<p>TRIAL_SECRET is not set, so keys can't be made.</p>", 500);

  const { sql } = getDatabase();
  const now = Math.floor(Date.now() / 1000);
  let error = "";

  if (req.method === "POST") {
    if (!isSameSite(req, url)) return new Response("Forbidden.", { status: 403 });

    const form = await req.formData();
    const action = form.get("action");

    if (action === "create") {
      const hours = Number(form.get("hours"));
      if (DURATIONS.some((d) => d.hours === hours)) {
        const label = String(form.get("label") || "").trim().slice(0, MAX_LABEL);
        const [created] = await sql`
          INSERT INTO trial_keys (token, label, expires_at)
          VALUES (${newToken()}, ${label}, ${now + hours * 3600})
          RETURNING id`;
        return backToKeys(`?new=${created.id}#key-${created.id}`);
      }
      error = "Choose how long the key should last.";
    } else if (action === "revoke") {
      const id = Number(form.get("id"));
      if (Number.isInteger(id) && id > 0 && id <= 2147483647) {
        await sql`UPDATE trial_keys SET revoked_at = NOW() WHERE id = ${id} AND revoked_at IS NULL`;
        return backToKeys();
      }
      error = "That key could not be found.";
    } else {
      error = "That action isn't available.";
    }
  }

  // Working keys come first so the limit can never hide one that still needs revoking.
  const keys = await sql`
    SELECT id, token, label, expires_at, revoked_at FROM trial_keys
    ORDER BY (revoked_at IS NULL AND expires_at > ${now}) DESC, id DESC
    LIMIT 500`;

  return html(
    renderPage({
      keys,
      now,
      origin: url.origin,
      secret,
      newId: Number(url.searchParams.get("new")),
      isPreview: context.deploy?.context !== "production",
      error,
    }),
    error ? 400 : 200
  );
};

export const config = {
  path: "/keys",
  method: ["GET", "POST"],
};
