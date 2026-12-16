// POST /api/contact — the project inquiry form on the home.
// Sends each inquiry to Slack through an Incoming Webhook.
// Set SLACK_WEBHOOK_URL in Cloudflare Pages → Settings → Variables and Secrets (as a secret).

const SERVICES = ["Brand identity", "Website", "Product design", "AI"];
const BUDGETS = ["Under $10k", "$10k–$25k", "$25k–$50k", "Not sure yet"];
const LIMITS = { name: 120, company: 120, email: 200, link: 300, message: 3000 };

function clean(v, max) {
  return String(v == null ? "" : v).replace(/\s+$/g, "").replace(/^\s+/g, "").slice(0, max);
}
// Slack mrkdwn: only &, < and > need escaping
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export async function onRequestPost({ request, env }) {
  let data;
  try {
    const type = request.headers.get("content-type") || "";
    data = type.includes("application/json") ? await request.json() : Object.fromEntries(await request.formData());
  } catch (e) {
    return reply(400, { ok: false, error: "bad_request" });
  }

  // honeypot: people never see this field, bots fill it in
  if (clean(data.website_url, 200)) return reply(200, { ok: true });

  const f = {};
  for (const k in LIMITS) f[k] = clean(data[k], LIMITS[k]);
  if (!f.name || !/^[^\s@<>|]+@[^\s@<>|]+\.[^\s@<>|]+$/.test(f.email) || !f.message) {
    return reply(422, { ok: false, error: "missing_fields" });
  }
  // choices: only the values the form offers are kept
  const services = (Array.isArray(data.services) ? data.services : String(data.services || "").split(",")).map(function (v) { return clean(v, 40); }).filter(function (v) { return SERVICES.indexOf(v) > -1; });
  const budget = BUDGETS.indexOf(clean(data.budget, 40)) > -1 ? clean(data.budget, 40) : "";
  if (!env.SLACK_WEBHOOK_URL) return reply(503, { ok: false, error: "not_configured" });

  const rows = [
    ["Name", f.name],
    ["Company", f.company || "—"],
    ["Email", "<mailto:" + f.email + "|" + esc(f.email) + ">"],
    ["Link", f.link ? esc(f.link) : "—"],
    ["Needs", services.length ? services.join(", ") : "—"],
    ["Budget", budget || "—"]
  ];
  const payload = {
    text: "New project inquiry from " + f.name + (f.company ? " (" + f.company + ")" : ""),
    blocks: [
      { type: "header", text: { type: "plain_text", text: "New project inquiry" } },
      { type: "section", fields: rows.map(function (r) { return { type: "mrkdwn", text: "*" + r[0] + "*\n" + (r[0] === "Email" || r[0] === "Link" ? r[1] : esc(r[1])) }; }) },
      { type: "section", text: { type: "mrkdwn", text: "*Project*\n" + esc(f.message) } }
    ]
  };

  const res = await fetch(env.SLACK_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  if (!res.ok) return reply(502, { ok: false, error: "slack_failed" });
  return reply(200, { ok: true });
}

export function onRequestGet() {
  return reply(405, { ok: false, error: "method_not_allowed" });
}
