// Emails Jordan about the restock tracker. Called by pg_cron (see the ops_alerts migration).
//
//   { "mode": "trips" }   every 5 minutes: one email per new trip, with its expiring and
//                         low-stock flags. Waits a minute after a trip is saved so its
//                         flags are in. Also adds an in-app notice for low stock.
//   { "mode": "expiry" }  each morning (the cron job sends "digest", the old name): stock
//                         reaching 30, 14, 7 or 0 days before its date. One email per item
//                         per step, batched by day, plus an in-app notice. No step due, no email.
//                         The same morning call sends account reminders and To Do tasks that have come due.
//
// Each of these also goes to the phones with alerts on (_shared/push.ts). "trips" also sends trip
// edits and machine notes there, which never email.
//
// Like request-alerts, it only sends what's due and stamps it, so an extra call can't
// send anything twice. Edits never email: they show up in the app only.
//
// Secrets: RESEND_API_KEY. Optional: ALERT_TO, OPS_ALERT_FROM, OPS_URL.

import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { push, some } from "../_shared/push.ts";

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
    .select("id, trip_date, hours, miles, owed, notes, source, created_at, ops_members(display_name, role), ops_trip_machines(note, machines(venue)), ops_trip_flags(kind, item, expires_on, machines(venue))")
    .is("emailed_at", null).neq("source", "backfill").neq("kind", "shopping").lte("created_at", cutoff).order("created_at").limit(20);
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
    const mnotes = (r.ops_trip_machines ?? []).filter((m: { note: string | null }) => m.note?.trim()) as { note: string; machines: { venue: string } | null }[];
    if (mnotes.length) body += `<h3 style="margin:18px 0 6px">Machine notes</h3><ul>${mnotes.map((m) => `<li><b>${esc(m.machines?.venue ?? "Machine")}</b> · ${esc(m.note)}</li>`).join("")}</ul>`;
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
    const names = (r.ops_trip_machines ?? []).map((m: { machines: { venue: string } | null }) => m.machines?.venue).filter(Boolean) as string[];
    // The owner's own trips don't alert the owner.
    if (r.ops_members?.role !== "owner") {
      await push(db, (wants) => wants("trip") ? { title: `${who} logged a trip`, body: `${names.length ? `${some(names)}. ` : ""}${r.hours} hour${Number(r.hours) === 1 ? "" : "s"}.`, link: `/trips/${r.id}` } : null);
    }
    if (low.length) {
      await push(db, (wants) => wants("low") ? { title: "Storage running low", body: `${some(low.map((f) => f.item))}.`, link: `/trips/${r.id}` } : null);
      await db.from("ops_notifications").insert({
        kind: "low", title: "Storage unit running low", body: low.map((f) => f.item).join(", "), link: `/ops/trips/${r.id}`, trip_id: r.id,
      });
    }
  }
  return { sent };
}

// Trip edits and machine notes, phone only. The database writes the notice; this passes new ones on.
async function edits() {
  const { data, error } = await db.from("ops_notifications").update({ pushed_at: new Date().toISOString() })
    .in("kind", ["edit", "notice"]).is("pushed_at", null).select("title, body, link");
  if (error) throw error;
  for (const n of data ?? []) {
    await push(db, (wants) => wants("edit") ? { title: n.title, body: n.body ?? "", link: (n.link ?? "/alerts").replace(/^\/ops(?=\/)/, "") } : null);
  }
}

// Each dated stock item gets at most one email per step, and items reaching a step on
// the same morning share one email. A step is stamped in ops_expiry_alerts together with
// the date it warned about, so changing an item's date starts its steps over.
const STEPS = [30, 14, 7, 0] as const;

async function expiry() {
  const today = todayEastern();
  const { data: claimed } = await db.from("ops_alert_log").upsert({ kind: "expiry_steps", day: today }, { onConflict: "kind,day", ignoreDuplicates: true }).select("kind");
  if (!claimed?.length) return { sent: 0, skipped: "already ran today" };
  try {
    return await expirySteps(today);
  } catch (e) {
    // Let a later call today try again.
    await db.from("ops_alert_log").delete().eq("kind", "expiry_steps").eq("day", today);
    throw e;
  }
}

async function expirySteps(today: string) {
  const { data, error } = await db.from("ops_stock_items")
    .select("id, qty, expires_on, expiry_is_estimate, location, ops_products(name), machines(venue), ops_expiry_alerts(step, expires_on)")
    .is("removed_at", null).not("expires_on", "is", null).gte("expires_on", today).lte("expires_on", addDays(today, STEPS[0])).order("expires_on");
  if (error) throw error;

  // The step an item is in today: the smallest step that is still >= its days left.
  // Logged late (say 10 days out) it starts at the 14-day step and skips the 30.
  // deno-lint-ignore no-explicit-any
  const due = (data as any[]).flatMap((s) => {
    const left = daysUntil(s.expires_on);
    const step = [...STEPS].reverse().find((x) => x >= left)!;
    const done = (s.ops_expiry_alerts ?? []).some((a: { step: number; expires_on: string }) => a.step === step && a.expires_on === s.expires_on);
    return done ? [] : [{
      id: s.id as string, step, left, date: s.expires_on as string, est: s.expiry_is_estimate as boolean, qty: s.qty,
      name: s.ops_products?.name ?? "Item", where: s.location === "machine" ? s.machines?.venue ?? "Machine" : "Storage unit",
    }];
  });
  if (!due.length) return { sent: 0, skipped: "no new steps today" };

  // Stamp first so a retry can't send the same step twice; undo the stamps if the email fails.
  const stamps = due.map((i) => ({ stock_item_id: i.id, step: i.step, expires_on: i.date }));
  const { error: stampErr } = await db.from("ops_expiry_alerts").upsert(stamps, { onConflict: "stock_item_id,step,expires_on", ignoreDuplicates: true });
  if (stampErr) throw stampErr;

  const groups = STEPS.map((step) => ({ step, items: due.filter((i) => i.step === step) })).filter((g) => g.items.length);
  const list = groups.map((g) => `<h3 style="margin:18px 0 6px">${esc(g.step === 0 ? "Expires today" : `Within ${g.step} days`)}</h3><ul>${g.items.map((i) =>
    `<li><b>${esc(i.name)}</b> · ${esc(i.where)} · ${i.qty} units · ${esc(day(i.date))}${i.left > 0 ? ` (${i.left} days${i.est ? ", estimated" : ""})` : i.est ? " (estimated)" : ""}</li>`).join("")}</ul>`).join("");
  const today0 = due.filter((i) => i.step === 0).length;
  const subject = today0
    ? `${today0} item${today0 === 1 ? "" : "s"} expire${today0 === 1 ? "s" : ""} today${due.length > today0 ? ` · ${due.length - today0} more coming up` : ""}`
    : `${due.length} item${due.length === 1 ? "" : "s"} expiring soon · first on ${day(due[0].date)}`;
  try {
    await send(subject, wrap("Expiring soon", list, `${OPS_URL}/home`, "Open Home"));
  } catch (e) {
    for (const s of stamps) await db.from("ops_expiry_alerts").delete().match(s);
    throw e;
  }
  await db.from("ops_notifications").insert({
    kind: "expiry",
    title: due.length === 1 ? (due[0].left === 0 ? `${due[0].name} expires today` : `${due[0].name} expires in ${due[0].left} days`) : subject,
    body: due.slice(0, 4).map((i) => `${i.name} · ${day(i.date)}`).join(" · ") + (due.length > 4 ? " · …" : ""),
    link: "/ops/home",
  });
  return { sent: 1, items: due.length, today: today0 };
}

// Account reminders whose day has come, in one email. Stamped first, like everything here.
async function reminders() {
  const { data, error } = await db.from("ops_account_entries").update({ reminded_at: new Date().toISOString() })
    .is("reminded_at", null).is("done_at", null).lte("remind_on", todayEastern())
    .select("id, account_id, kind, body, entry_on, ops_accounts(name)");
  if (error) throw error;
  // deno-lint-ignore no-explicit-any
  const due = (data ?? []) as any[];
  if (!due.length) return { sent: 0 };
  const title = (e: { kind: string; body: string }) => e.kind === "key_date" ? `Check sales since: ${e.body}` : e.body;
  const where = (e: { ops_accounts: { name: string } | null }) => e.ops_accounts?.name ?? "Account";
  const list = `<ul>${due.map((e) => `<li><b>${esc(where(e))}</b> · ${esc(title(e))}${e.kind === "key_date" ? ` (${esc(day(e.entry_on))})` : ""}</li>`).join("")}</ul>`;
  const one = due.length === 1;
  try {
    await send(one ? `Reminder: ${where(due[0])} · ${title(due[0])}` : `${due.length} account reminders today`,
      wrap(one ? "Account reminder" : "Account reminders", list, `${OPS_URL}/accounts${one ? `/${due[0].account_id}` : ""}`, one ? "Open account" : "Open accounts"));
  } catch (e) {
    await db.from("ops_account_entries").update({ reminded_at: null }).in("id", due.map((x) => x.id));
    throw e;
  }
  const { error: noteErr } = await db.from("ops_notifications").insert(due.map((e) => ({
    kind: "reminder", title: `${where(e)}: ${title(e)}`.slice(0, 200), link: `/ops/accounts/${e.account_id}`,
  })));
  if (noteErr) console.error(noteErr);
  return { sent: 1, items: due.length };
}

// Boogie's To Do: typed tasks due today (or missed while the job was down), in one email. Stamped first.
async function tasks() {
  const today = todayEastern();
  const { data, error } = await db.from("ops_todos").update({ reminded_at: new Date().toISOString() })
    .is("reminded_at", null).is("done_at", null).lte("due_on", today).select("id, body, due_on");
  if (error) throw error;
  const due = (data ?? []) as { id: string; body: string; due_on: string }[];
  if (!due.length) return { sent: 0 };
  const list = `<ul>${due.map((t) => `<li><b>${esc(t.body)}</b>${t.due_on < today ? ` · was due ${esc(day(t.due_on))}` : ""}</li>`).join("")}</ul>`;
  try {
    await send(due.length === 1 ? `To do today: ${due[0].body.slice(0, 120)}` : `${due.length} things to do today`, wrap("Boogie's To Do", list, `${OPS_URL}/home`, "Open To Do"));
  } catch (e) {
    await db.from("ops_todos").update({ reminded_at: null }).in("id", due.map((t) => t.id));
    throw e;
  }
  return { sent: 1, items: due.length };
}

/** One alert for the whole morning: "1 item expires today, 2 expiring soon, 3 to do". */
function morningAlert(now: number, soon: number, todos: number) {
  const parts = [
    now && `${now} item${now === 1 ? " expires" : "s expire"} today`,
    soon && (now ? `${soon} expiring soon` : `${soon} item${soon === 1 ? "" : "s"} expiring soon`),
    todos && `${todos} to do`,
  ].filter(Boolean);
  return parts.length ? { title: parts.join(", "), body: "Tap to see the list on Home.", link: "/home", tag: "morning" } : null;
}

/** The morning call: expiring stock, account reminders, then tasks. One failing never holds back the others. */
async function morning() {
  const [stock, account, todo] = await Promise.allSettled([expiry(), reminders(), tasks()]);
  const failed = [stock, account, todo].filter((r): r is PromiseRejectedResult => r.status === "rejected");
  failed.forEach((r) => console.error(r.reason));
  const count = (r: PromiseSettledResult<{ items?: number; today?: number }>, key: "items" | "today") => r.status === "fulfilled" ? r.value[key] ?? 0 : 0;
  const now = count(stock, "today"), soon = count(stock, "items") - now, todos = count(account, "items") + count(todo, "items");
  if (now + soon + todos) await push(db, (wants) => morningAlert(wants("exp") ? now : 0, wants("exp") ? soon : 0, wants("todo") ? todos : 0));
  if (failed.length === 3) throw failed[0].reason;
  return {
    expiry: stock.status === "fulfilled" ? stock.value : { error: String(stock.reason?.message ?? stock.reason) },
    reminders: account.status === "fulfilled" ? account.value : { error: String(account.reason?.message ?? account.reason) },
    tasks: todo.status === "fulfilled" ? todo.value : { error: String(todo.reason?.message ?? todo.reason) },
  };
}

Deno.serve(async (req) => {
  let mode = "trips";
  try { mode = (await req.json()).mode ?? "trips"; } catch { /* default */ }
  try {
    // "digest" is the old name the morning cron job still sends.
    const out = mode === "expiry" || mode === "digest" ? await morning() : (await Promise.all([trips(), edits().catch((e) => console.error(e))]))[0];
    return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
