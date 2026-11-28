// Emails Jordan about the restock tracker. Called by pg_cron (see the ops_alerts migration).
//
//   { "mode": "trips" }   every 5 minutes: one email per new trip, with its expiring and
//                         low-stock flags. Waits a minute after a trip is saved so its
//                         flags are in. Also adds an in-app notice for low stock.
//   { "mode": "digest" }  each morning: stock expiring in the next 14 days, by email and
//                         as an in-app notice. At most once per day.
//
// Like request-alerts, it only sends what's due and stamps it, so an extra call can't
// send anything twice. Edits never email: they show up in the app only.
//
// Secrets: RESEND_API_KEY. Optional: ALERT_TO, OPS_ALERT_FROM, OPS_URL.

import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const ALERT_TO = Deno.env.get("ALERT_TO") ?? "jordan@boogies-atl.com";
const ALERT_FROM = Deno.env.get("OPS_ALERT_FROM") ?? "Boogie's Ops <ops@mail.boogies-atl.com>";
const OPS_URL = Deno.env.get("OPS_URL") ?? "https://ops.boogies-atl.com";
const TZ = "America/New_York";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const esc = (s: unknown) => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const money = (n: unknown) => `$${Number(n ?? 0).toFixed(2)}`;
const todayEastern = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysUntil = (iso: string) => Math.round((new Date(`${iso}T12:00:00Z`).getTime() - new Date(`${todayEastern()}T12:00:00Z`).getTime()) / 86400000);

async function send(subject: string, html: string) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: ALERT_FROM, to: [ALERT_TO], subject, html }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
}

const wrap = (title: string, body: string, link: string, label: string) => `
<div style="font-family:Inter,Arial,sans-serif;max-width:560px;color:#1d1626">
  <h2 style="color:#3e1e65;text-transform:uppercase;letter-spacing:.03em;margin:0 0 12px">${esc(title)}</h2>
  ${body}
  <p style="margin-top:20px"><a href="${link}" style="background:#3e1e65;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;text-transform:uppercase;letter-spacing:.05em">${esc(label)}</a></p>
</div>`;

async function trips() {
  const cutoff = new Date(Date.now() - 60_000).toISOString();
  const { data, error } = await db.from("ops_trips")
    .select("id, trip_date, hours, miles, owed, notes, source, created_at, ops_members(display_name), ops_trip_machines(machines(venue)), ops_trip_flags(kind, item, expires_on, machines(venue))")
    .is("emailed_at", null).neq("source", "backfill").lte("created_at", cutoff).order("created_at").limit(20);
  if (error) throw error;
  let sent = 0;
  for (const t of data ?? []) {
    // deno-lint-ignore no-explicit-any
    const r = t as any;
    const who = r.ops_members?.display_name ?? "Restocker";
    const machines = (r.ops_trip_machines ?? []).map((m: { machines: { venue: string } | null }) => m.machines?.venue).filter(Boolean).join(", ") || "none listed";
    const flags = (r.ops_trip_flags ?? []) as { kind: string; item: string; expires_on: string | null; machines: { venue: string } | null }[];
    const expiring = flags.filter((f) => f.kind === "expiring");
    const low = flags.filter((f) => f.kind === "low");
    const rows: [string, string][] = [
      ["Who", who], ["Machines", machines], ["Hours", String(r.hours)], ["Miles", String(r.miles)], ["Owed", money(r.owed)],
      ...(r.notes ? [["Notes", r.notes] as [string, string]] : []),
    ];
    let body = `<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#645a72">${esc(k)}</td><td style="padding:4px 0;font-weight:600">${esc(v)}</td></tr>`).join("")}</table>`;
    if (expiring.length) body += `<h3 style="margin:18px 0 6px">Expiring soon</h3><ul>${expiring.map((f) => `<li>${esc(f.item)}${f.machines ? ` · ${esc(f.machines.venue)}` : ""}${f.expires_on ? ` · ${esc(day(f.expires_on))}` : ""}</li>`).join("")}</ul>`;
    if (low.length) body += `<h3 style="margin:18px 0 6px">Storage unit low</h3><ul>${low.map((f) => `<li>${esc(f.item)}</li>`).join("")}</ul>`;
    const subject = `New trip: ${day(r.trip_date)} · ${who} · ${money(r.owed)}${low.length ? " · low stock" : ""}${expiring.length ? " · expiring" : ""}`;

    // Stamp first so an overlapping run can't send the same trip twice.
    const { data: claimed } = await db.from("ops_trips").update({ emailed_at: new Date().toISOString() }).eq("id", r.id).is("emailed_at", null).select("id");
    if (!claimed?.length) continue;
    try {
      await send(subject, wrap(`New trip · ${day(r.trip_date)}`, body, `${OPS_URL}/trips/${r.id}`, "Open trip"));
      sent++;
    } catch (e) {
      await db.from("ops_trips").update({ emailed_at: null }).eq("id", r.id);
      throw e;
    }
    if (low.length) {
      await db.from("ops_notifications").insert({
        kind: "low", title: "Storage unit running low", body: low.map((f) => f.item).join(", "), link: `/ops/trips/${r.id}`, trip_id: r.id,
      });
    }
  }
  return { sent };
}

async function digest() {
  const today = todayEastern();
  const { data: claimed } = await db.from("ops_alert_log").upsert({ kind: "expiry_digest", day: today }, { onConflict: "kind,day", ignoreDuplicates: true }).select("kind");
  if (!claimed?.length) return { sent: 0, skipped: "already sent today" };

  const { data, error } = await db.from("ops_stock_items")
    .select("qty, expires_on, expiry_is_estimate, location, ops_products(name), machines(venue)")
    .is("removed_at", null).not("expires_on", "is", null).gte("expires_on", today).lte("expires_on", addDays(today, 14)).order("expires_on");
  if (error) throw error;
  if (!data?.length) return { sent: 0, skipped: "nothing expiring" };

  // deno-lint-ignore no-explicit-any
  const items = (data as any[]).map((s) => ({
    name: s.ops_products?.name ?? "Item", where: s.location === "machine" ? s.machines?.venue ?? "Machine" : "Storage unit",
    qty: s.qty, date: s.expires_on as string, est: s.expiry_is_estimate as boolean,
  }));
  const soonest = items[0];
  const list = `<ul>${items.map((i) => `<li><b>${esc(i.name)}</b> · ${esc(i.where)} · ${i.qty} units · ${esc(day(i.date))} (${daysUntil(i.date)} days${i.est ? ", estimated" : ""})</li>`).join("")}</ul>`;
  try {
    await send(`${items.length} item${items.length === 1 ? "" : "s"} expiring in the next 2 weeks`, wrap("Expiring soon", list, `${OPS_URL}/home`, "Open Home"));
  } catch (e) {
    await db.from("ops_alert_log").delete().eq("kind", "expiry_digest").eq("day", today);
    throw e;
  }
  await db.from("ops_notifications").insert({
    kind: "expiry",
    title: items.length === 1 ? `${soonest.name} expires in ${daysUntil(soonest.date)} days` : `${items.length} items expire in the next 2 weeks`,
    body: items.slice(0, 4).map((i) => `${i.name} · ${day(i.date)}`).join(" · ") + (items.length > 4 ? " · …" : ""),
    link: "/ops/home",
  });
  return { sent: 1, items: items.length };
}

Deno.serve(async (req) => {
  let mode = "trips";
  try { mode = (await req.json()).mode ?? "trips"; } catch { /* default */ }
  try {
    const out = mode === "digest" ? await digest() : await trips();
    return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
