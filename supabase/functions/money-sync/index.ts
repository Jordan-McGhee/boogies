// Keeps the Money section's books current. Called by pg_cron (see the ops_money_cron
// migration) and by the owner's "Sync" button.
//
//   { "mode": "sync" }              Mercury balances + transactions, and HaHa sales per
//                                   machine per day. Optional "days" (default 4, max 120)
//                                   for how far back to re-read. Five times a day it then sends
//                                   today's sales total to phones with alerts on, and a summary at 11:55 PM.
//                                   "days": "all" reads full history. Cron does that by itself
//                                   once per source, while a source has nothing older than 30 days.
//   { "mode": "vtm", "days": 60 }   VTM only, for the owner: re-reads orders before a venue statement
//                                   is locked, so late refunds are caught.
//   { "mode": "reminders" }         emails bills that hit a reminder step today
//                                   (remind_days, e.g. 3 days before and the day of).
//
// Safe to call any number of times: lines are keyed by their bank id, sales are
// rewritten per machine and day, and each reminder is stamped so it sends once.
// Ledger lines in a closed month are left alone.
//
// READ ONLY toward the outside: Mercury and HaHa are only read. Never add calls that
// move money, unlock machines or change prices.
//
// Secrets: MERCURY_API_KEY (read-only token; MERCURY_API_TOKEN also accepted), VTM_API_KEY
// (optional VTM_API_BASE), haha_appkey, haha_app_secret, RESEND_API_KEY.

import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { push } from "../_shared/push.ts";
import { productKey, stockChanges, type LastRow, type LogRow } from "./loads.ts";

const TZ = "America/New_York";
const HAHA = "https://thor-openapi.hahavending.com";
const MERCURY = "https://api.mercury.com/api/v1";
const mercuryToken = () => Deno.env.get("MERCURY_API_KEY") ?? Deno.env.get("MERCURY_API_TOKEN");
const VTM = (Deno.env.get("VTM_API_BASE") ?? "https://api.vtmvending.com").replace(/\/+$/, "");
const FROM = Deno.env.get("OPS_ALERT_FROM") ?? "Boogie's Ops <ops@mail.boogies-atl.com>";
const OPS_URL = Deno.env.get("OPS_URL") ?? "https://ops.boogies-atl.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const todayEastern = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const easternDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysUntil = (day: string) => Math.round((new Date(`${day}T12:00:00Z`).getTime() - new Date(`${todayEastern()}T12:00:00Z`).getTime()) / 86400000);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round2 = (n: number) => Math.round(n * 100) / 100;
const esc = (s: unknown) => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

// Full history starts here (before Boogie's had machines or a Mercury account).
const LIFETIME = "2023-01-01";
type Span = number | "all";
const startOf = (span: Span) => span === "all" ? LIFETIME : addDays(todayEastern(), -span);
/** True while a sale-by-sale list has nothing older than 30 days. False if its table isn't there yet. */
async function ordersNeedHistory(table: "ops_vtm_orders" | "ops_haha_sales" = "ops_vtm_orders") {
  const { count, error } = await db.from(table).select("*", { count: "exact", head: true }).lt("day", addDays(todayEastern(), -30));
  return !error && count === 0;
}
/** True while a source has no rows older than 30 days, so the first cron run fills in history. */
async function needsHistory(table: string, col: string, filter: [string, string]) {
  const { count } = await db.from(table).select("*", { count: "exact", head: true }).eq(filter[0], filter[1]).lt(col, addDays(todayEastern(), -30));
  return !count;
}

// ───────────────────────── Categories by rule ─────────────────────────
// First match wins. The owner's own past choice for the same counterparty beats these.
const RULES: [RegExp, string][] = [
  [/\bhaha\b/i, "payout_mini"],
  [/nayax|vapetm|vtm\s*(payout|settle)/i, "payout_nicotine"],
  [/american express|amex|u\.?s\.? bank|usbank|shield|credit card payment|card payment|autopay/i, "card_payment"],
  [/ga\s*dor|georgia dep(ar)?t.*revenue|gtc\s*tax|st-?3/i, "sales_tax"],
  [/vtm vending|vapetm/i, "loan_payment"],
  [/m2 logistics|facet/i, "loan_payment"],
  [/costco|sam'?s club|walmart|bj'?s|restaurant depot|cali distrib/i, "stock_mini"],
  [/shell|chevron|exxon|\bbp\b|racetrac|quiktrip|\bqt\b|circle k|marathon|speedway|valero/i, "fuel"],
  [/public storage|extra space|cubesmart|life storage|u-?haul storage/i, "storage"],
  [/supabase|resend|anthropic|squarespace|firebase|google|apple\.com|openai|canva/i, "software"],
  [/interest charge|late fee|annual fee|wire fee|overdraft/i, "bank_fees"],
];
function ruleCategory(text: string): string | null {
  for (const [re, cat] of RULES) if (re.test(text)) return cat;
  return null;
}

// ───────────────────────── Mercury ─────────────────────────
type MercuryAccount = { id: string; name?: string; nickname?: string; kind?: string; type?: string; currentBalance?: number; availableBalance?: number; status?: string };
type MercuryTxn = {
  id: string; amount: number; createdAt: string; postedAt?: string | null; status: string; kind?: string;
  counterpartyName?: string; bankDescription?: string | null; accountId: string; note?: string | null;
};

async function mercury<T>(path: string): Promise<T> {
  const token = mercuryToken();
  if (!token) throw new Error("MERCURY_API_KEY is not set");
  const auth = token.startsWith("secret-token:") ? token : `secret-token:${token}`;
  const r = await fetch(`${MERCURY}${path}`, { headers: { Authorization: `Bearer ${auth}`, Accept: "application/json" } });
  if (!r.ok) throw new Error(`Mercury ${r.status} on ${path.split("?")[0]}`);
  return await r.json() as T;
}

async function accountFor(mercuryId: string, name: string, kind: "bank" | "card", cache: Map<string, string>): Promise<string> {
  const hit = cache.get(mercuryId);
  if (hit) return hit;
  const { data: found } = await db.from("ops_money_accounts").select("id").eq("mercury_id", mercuryId).maybeSingle();
  if (found) { cache.set(mercuryId, found.id); return found.id; }
  // An account the owner typed in earlier with the same name: link it.
  const { data: byName } = await db.from("ops_money_accounts").select("id").is("mercury_id", null).ilike("name", name).maybeSingle();
  if (byName) {
    await db.from("ops_money_accounts").update({ mercury_id: mercuryId, feed: "mercury" }).eq("id", byName.id);
    cache.set(mercuryId, byName.id); return byName.id;
  }
  const { data: made, error } = await db.from("ops_money_accounts")
    .insert({ name, kind, feed: "mercury", mercury_id: mercuryId, sort: kind === "bank" ? 1 : 20 }).select("id").single();
  if (error) throw error;
  cache.set(mercuryId, made.id); return made.id;
}

async function syncMercury(span: Span) {
  if (!mercuryToken()) return { skipped: "No Mercury token yet" };
  const cache = new Map<string, string>();
  const today = todayEastern();

  // Bank accounts and their balances.
  const acc = await mercury<{ accounts: MercuryAccount[] }>("/accounts");
  for (const a of acc.accounts ?? []) {
    if (a.status && a.status !== "active") continue;
    const id = await accountFor(a.id, `Mercury ${a.nickname || a.name || "checking"}`.replace(/^Mercury Mercury/i, "Mercury"), "bank", cache);
    await db.from("ops_money_balances").upsert({
      account_id: id, as_of: today, balance: num(a.currentBalance), available: a.availableBalance ?? null, source: "mercury", updated_at: new Date().toISOString(),
    });
  }
  // Mercury credit card (IO). The shape isn't documented in detail, so read it carefully.
  try {
    const credit = await mercury<{ accounts?: (MercuryAccount & { creditLimit?: number })[] }>("/credit");
    for (const c of credit.accounts ?? []) {
      const id = await accountFor(c.id, "Mercury IO card", "card", cache);
      if (c.creditLimit) await db.from("ops_money_accounts").update({ credit_limit: c.creditLimit }).eq("id", id);
      if (c.currentBalance !== undefined) {
        await db.from("ops_money_balances").upsert({ account_id: id, as_of: today, balance: Math.abs(num(c.currentBalance)), source: "mercury", updated_at: new Date().toISOString() });
      }
    }
  } catch { /* no credit account, or the token can't see it */ }

  // Transactions on every account, card ones included.
  const since = startOf(span);
  const txns: MercuryTxn[] = [];
  let after = "";
  for (let i = 0; i < 100; i++) {
    const page = await mercury<{ transactions: MercuryTxn[]; page?: { nextPage?: string | null } }>(
      `/transactions?start=${since}&limit=1000&order=asc${after ? `&start_after=${after}` : ""}`);
    txns.push(...(page.transactions ?? []));
    after = page.page?.nextPage ?? "";
    if (!after || !(page.transactions ?? []).length) break;
  }

  const { data: existing } = await db.from("ops_money_txns").select("id, account_id, external_id, pending, amount, posted_on")
    .eq("source", "mercury").gte("posted_on", addDays(since, -10));
  const have = new Map((existing ?? []).map((t) => [`${t.account_id}|${t.external_id}`, t]));
  const learned = new Map<string, string>();
  let added = 0, updated = 0, locked = 0;

  for (const t of txns) {
    if (["cancelled", "failed", "reversed", "blocked"].includes(t.status)) continue;
    if (!t.amount) continue;
    const accountId = cache.get(t.accountId) ?? await accountFor(t.accountId, t.kind === "creditCardTransaction" ? "Mercury IO card" : "Mercury account", t.kind === "creditCardTransaction" ? "card" : "bank", cache);
    const posted = easternDay(t.postedAt ?? t.createdAt);
    const pending = t.status === "pending";
    const prev = have.get(`${accountId}|${t.id}`);
    if (prev) {
      if (prev.pending !== pending || num(prev.amount) !== round2(t.amount) || prev.posted_on !== posted) {
        const { error } = await db.from("ops_money_txns").update({ pending, amount: round2(t.amount), posted_on: posted }).eq("id", prev.id);
        if (error) locked++; else updated++;
      }
      continue;
    }
    const who = (t.counterpartyName ?? "").trim();
    const desc = (t.bankDescription || who || t.kind || "Mercury").trim();
    let category: string | null = null;
    if (t.kind === "internalTransfer") category = "transfer";
    if (!category && who) {
      if (!learned.has(who)) {
        const { data: past } = await db.from("ops_money_txns").select("category_id").eq("counterparty", who)
          .not("category_id", "is", null).order("posted_on", { ascending: false }).limit(1).maybeSingle();
        learned.set(who, past?.category_id ?? "");
      }
      category = learned.get(who) || null;
    }
    category ??= ruleCategory(`${who} ${desc}`);
    const { error } = await db.from("ops_money_txns").insert({
      account_id: accountId, posted_on: posted, description: desc.slice(0, 300), counterparty: who || null,
      amount: round2(t.amount), category_id: category, pending, source: "mercury", external_id: t.id,
    });
    if (error) locked++; else added++;
  }
  return { accounts: cache.size, read: txns.length, added, updated, skipped_closed_months: locked };
}

// ───────────────────────── HaHa (mini markets) ─────────────────────────
type HahaSale = {
  saleId?: string; marketId: string; saleDtm: string; total?: string; isRefund?: boolean; status?: string;
  saleTaxes?: { taxesTotal?: string };
  saleItems?: { productId?: string; productName?: string; quantity?: number; itemFinalPrice?: string; isRefund?: boolean }[];
};
async function hahaToken() {
  const r = await fetch(`${HAHA}/open/auth/token`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appkey: Deno.env.get("haha_appkey"), appsecret: Deno.env.get("haha_app_secret") }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.data?.token) throw new Error("HaHa sign-in failed");
  return j.data.token as string;
}
async function hahaGet(token: string, path: string) {
  const r = await fetch(`${HAHA}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.data) throw new Error(`HaHa ${r.status} on ${path.split("?")[0]}`);
  return j.data;
}

async function syncHaha(span: Span) {
  if (!Deno.env.get("haha_appkey")) return { skipped: "No HaHa keys" };
  const token = await hahaToken();
  const today = todayEastern();
  const from = startOf(span);

  // Cost price per product, for cost of goods.
  const cost = new Map<string, number>();
  let cursor = "";
  for (let i = 0; i < 20; i++) {
    const d = await hahaGet(token, `/open/api/v1/products?page_size=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    for (const p of d.list ?? []) if (p.productId && num(p.cost) > 0) cost.set(String(p.productId), num(p.cost));
    cursor = d.next_cursor ?? "";
    if (!cursor || !(d.list ?? []).length) break;
  }

  const sales: HahaSale[] = [];
  for (let page = 1; page <= 2000; page++) {
    const d = await hahaGet(token, `/open/api/v1/sales?start_time=${from}&end_time=${addDays(today, 1)}&page_size=100&page=${page}`);
    const list: HahaSale[] = d.list ?? [];
    sales.push(...list);
    if (!list.length || sales.length >= num(d.total)) break;
  }

  const { data: machines } = await db.from("machines").select("id, haha_market_id").not("haha_market_id", "is", null);
  const byMarket = new Map((machines ?? []).map((m) => [m.haha_market_id as string, m.id as string]));
  type Row = { machine_id: string; day: string; source: "haha"; gross: number; tax: number; refunds: number; orders: number; units: number; cogs: number; cogs_missing_units: number };
  const rows = new Map<string, Row>();
  // Every machine gets a row for every day read (from its first sale), so a day with no sales shows as zero.
  const first = new Map<string, string>();
  for (const s of sales) { const id = byMarket.get(s.marketId); const d = id && easternDay(s.saleDtm); if (id && d && (!first.has(id) || d < first.get(id)!)) first.set(id, d); }
  for (const id of byMarket.values()) for (let d = span === "all" ? (first.get(id) ?? today) : from; d <= today; d = addDays(d, 1)) {
    rows.set(`${id}|${d}`, { machine_id: id, day: d, source: "haha", gross: 0, tax: 0, refunds: 0, orders: 0, units: 0, cogs: 0, cogs_missing_units: 0 });
  }
  for (const s of sales) {
    const id = byMarket.get(s.marketId);
    if (!id || (s.status && s.status !== "PAID")) continue;
    const day = easternDay(s.saleDtm);
    const row = rows.get(`${id}|${day}`);
    if (!row) continue;
    const total = num(s.total);
    if (s.isRefund) { row.refunds += Math.abs(total); row.gross -= Math.abs(total); continue; }
    row.gross += total; row.tax += num(s.saleTaxes?.taxesTotal); row.orders += 1;
    for (const it of s.saleItems ?? []) {
      const q = num(it.quantity);
      if (!q) continue;
      if (it.isRefund) continue;
      row.units += q;
      const c = cost.get(String(it.productId ?? ""));
      if (c) row.cogs += c * q; else row.cogs_missing_units += q;
    }
  }
  const out = [...rows.values()].map((r) => ({ ...r, gross: round2(r.gross), tax: round2(r.tax), refunds: round2(r.refunds), cogs: round2(r.cogs), updated_at: new Date().toISOString() }));
  for (let i = 0; i < out.length; i += 500) {
    const { error } = await db.from("ops_money_sales_daily").upsert(out.slice(i, i + 500));
    if (error) throw error;
  }
  // Every sale with its items, for the Sales page. Skipped quietly until its SQL is run.
  // Items handed back keep what was paid (it's still in the sale's total) but count no units, like the daily rows above.
  // No customer ids are kept.
  const keep = new Map<string, Record<string, unknown>>();
  for (const s of sales) {
    const id = byMarket.get(s.marketId);
    if (!id || !s.saleId) continue;
    keep.set(String(s.saleId), {
      sale_id: String(s.saleId), machine_id: id, sold_at: new Date(s.saleDtm).toISOString(), day: easternDay(s.saleDtm),
      total: num(s.total), tax: num(s.saleTaxes?.taxesTotal), status: s.isRefund ? "refunded" : (s.status ?? "paid").toLowerCase(),
      items: (s.saleItems ?? []).map((it) => ({
        id: String(it.productId ?? it.productName ?? "?"), name: (it.productName ?? "Unnamed item").trim(), qty: it.isRefund ? 0 : num(it.quantity),
        paid: num(it.itemFinalPrice), cost: cost.get(String(it.productId ?? "")) ?? null,
      })),
      updated_at: new Date().toISOString(),
    });
  }
  const srows = [...keep.values()];
  let saved: string | number = srows.length;
  for (let i = 0; i < srows.length; i += 500) {
    const { error } = await db.from("ops_haha_sales").upsert(srows.slice(i, i + 500));
    if (error) { saved = error.message; break }
  }
  return { sales: sales.length, sales_saved: saved, rows: out.length, products_with_cost: cost.size };
}

// ───────────────────────── VTM (nicotine machines) ─────────────────────────
// Read-only key, sent as X-API-Key. 1,000 calls an hour per paid machine, 20 a second.
// Lists come back as { data: { records, total } } in pages of up to 100.
async function vtmGet(path: string) {
  const r = await fetch(`${VTM}${path}`, { headers: { "X-API-Key": Deno.env.get("VTM_API_KEY") ?? "", Accept: "application/json" } });
  const j = await r.json().catch(() => null);
  if (!r.ok || (j && typeof j.code === "number" && j.code !== 0 && j.code !== 200)) {
    throw new Error(`VTM ${j?.code ?? r.status} on ${path.split("?")[0]}: ${j?.msg ?? j?.message ?? r.statusText}`);
  }
  return j?.data ?? j;
}
async function vtmPages<T>(path: string, max = 100): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= max; page++) {
    const d = await vtmGet(`${path}${path.includes("?") ? "&" : "?"}page=${page}&size=100`);
    const list: T[] = d?.records ?? [];
    out.push(...list);
    if (list.length < 100 || out.length >= num(d?.total)) break;
  }
  return out;
}
// VTM filters take "yyyy-MM-dd HH:mm:ss". Whether that is UTC or machine time isn't documented,
// so orders are read a day wider on each side and bucketed by Eastern day from buyTime.
function vtmTime(day: string, end = false) { return `${day} ${end ? "23:59:59" : "00:00:00"}`; }

type VtmMachine = { machineNo: string; name?: string; status?: string; lastSeen?: string; expireDate?: string };
type VtmAisle = { machineNo?: string; aisleNo: number; productName?: string; productImageUrl?: string; currentStock?: number; maxStock?: number; alertThreshold?: number; sellingPrice?: number; faulted?: boolean };
type VtmOrder = { orderNumber?: string; machineNo: string; productName?: string; quantity?: number; sellingPrice?: number; paidPrice?: number; cogs?: number; payStatus?: string; buyTime: string };

async function syncVtm(span: Span) {
  if (!Deno.env.get("VTM_API_KEY")) return { skipped: "No VTM key yet" };
  const today = todayEastern();
  const from = startOf(span);

  // Machines, and the link to our machines rows (by saved number, else by venue name).
  const vm = await vtmPages<VtmMachine>("/api/v1/machines", 5);
  const { data: ours } = await db.from("machines").select("id, venue, vertical, vtm_machine_no").eq("vertical", "nicotine_tobacco");
  const byNo = new Map<string, string>();
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const m of vm) {
    const saved = (ours ?? []).find((o) => o.vtm_machine_no === m.machineNo);
    const guess = saved ?? (ours ?? []).find((o) => !o.vtm_machine_no && norm(m.name ?? "").includes(norm(o.venue)));
    if (guess) {
      byNo.set(m.machineNo, guess.id);
      if (!saved) await db.from("machines").update({ vtm_machine_no: m.machineNo }).eq("id", guess.id).is("vtm_machine_no", null);
    }
  }
  const { error: me } = await db.from("ops_vtm_machines").upsert(vm.map((m) => ({
    machine_no: m.machineNo, machine_id: byNo.get(m.machineNo) ?? null, name: m.name ?? m.machineNo, status: m.status ?? null,
    last_seen: m.lastSeen ?? null, expires_on: m.expireDate ?? null, updated_at: new Date().toISOString(),
  })));
  if (me) throw me;

  // Aisle stock: replace each machine's aisles with what VTM says now.
  const readAt = new Date().toISOString();
  const inv = await vtmGet("/api/v1/inventory");
  const aisles: VtmAisle[] = Array.isArray(inv) ? inv : Array.isArray(inv?.records) ? inv.records : Object.values(inv ?? {}).flat() as VtmAisle[];
  for (const m of vm) {
    const mine = aisles.filter((a) => a.machineNo === m.machineNo);
    if (!mine.length) continue;
    await db.from("ops_vtm_aisles").delete().eq("machine_no", m.machineNo).gt("aisle_no", Math.max(...mine.map((a) => a.aisleNo)));
    const { error } = await db.from("ops_vtm_aisles").upsert(mine.map((a) => ({
      machine_no: m.machineNo, aisle_no: a.aisleNo, product_name: a.productName ?? null, image_url: a.productImageUrl ?? null,
      current_stock: num(a.currentStock), max_stock: num(a.maxStock), alert_threshold: num(a.alertThreshold),
      price: a.sellingPrice ?? null, faulted: !!a.faulted, updated_at: new Date().toISOString(),
    })));
    if (error) throw error;
  }

  // Sales: completed orders into the same daily table as HaHa. paidPrice includes tax;
  // sellingPrice is the shelf price before tax; cogs is VTM's cost for the order.
  const read = await vtmPages<VtmOrder>(`/api/v1/orders?startTime=${encodeURIComponent(vtmTime(addDays(from, -1)))}&endTime=${encodeURIComponent(vtmTime(addDays(today, 1), true))}`);
  // A sale made after the stock was read waits for the next sync, so stock and sales always match up.
  const orders = read.filter((o) => new Date(o.buyTime).toISOString() <= readAt);
  type Row = { machine_id: string; day: string; source: "vtm"; gross: number; tax: number; refunds: number; orders: number; units: number; cogs: number; cogs_missing_units: number };
  const rows = new Map<string, Row>();
  const firstV = new Map<string, string>();
  for (const o of orders) { const id = byNo.get(o.machineNo); const d = id && easternDay(o.buyTime); if (id && d && (!firstV.has(id) || d < firstV.get(id)!)) firstV.set(id, d); }
  for (const id of new Set(byNo.values())) for (let d = span === "all" ? (firstV.get(id) ?? today) : from; d <= today; d = addDays(d, 1)) {
    rows.set(`${id}|${d}`, { machine_id: id, day: d, source: "vtm", gross: 0, tax: 0, refunds: 0, orders: 0, units: 0, cogs: 0, cogs_missing_units: 0 });
  }
  const states = new Map<string, number>();
  const units = new Map<string, number>();
  for (const o of orders) {
    states.set(o.payStatus ?? "?", (states.get(o.payStatus ?? "?") ?? 0) + 1);
    const id = byNo.get(o.machineNo);
    if (!id) continue;
    const row = rows.get(`${id}|${easternDay(o.buyTime)}`);
    if (!row) continue;
    const st = (o.payStatus ?? "").toLowerCase();
    const q = num(o.quantity) || 1;
    const paid = num(o.paidPrice);
    if (/refund/.test(st)) { row.refunds += paid; continue; }
    if (st !== "shipped") continue;
    row.gross += paid;
    row.tax += Math.max(0, paid - num(o.sellingPrice) * q);
    row.orders += 1; row.units += q;
    if (o.productName) { const k = `${o.machineNo}|${easternDay(o.buyTime)}|${o.productName}`; units.set(k, (units.get(k) ?? 0) + q) }
    if (num(o.cogs) > 0) row.cogs += num(o.cogs); else row.cogs_missing_units += q;
  }
  const out = [...rows.values()].map((r) => ({ ...r, gross: round2(r.gross), tax: round2(r.tax), refunds: round2(r.refunds), cogs: round2(r.cogs), updated_at: new Date().toISOString() }));
  for (let i = 0; i < out.length; i += 500) {
    const { error } = await db.from("ops_money_sales_daily").upsert(out.slice(i, i + 500));
    if (error) throw error;
  }
  // Units per product per day (Stock page). Skipped quietly until the storage SQL is run.
  const urows = [...units].map(([k, n]) => { const [machine_no, day, product_name] = k.split("|"); return { machine_no, day, product_name, units: n, updated_at: new Date().toISOString() } });
  let unitsNote: string | number = urows.length;
  for (let i = 0; i < urows.length; i += 500) {
    const { error } = await db.from("ops_vtm_units_daily").upsert(urows.slice(i, i + 500));
    if (error) { unitsNote = error.message; break }
  }
  // Every order, for venue statements (categories, sale-by-sale list, late refunds).
  const keep = new Map<string, Record<string, unknown>>();
  for (const o of orders) {
    const id = byNo.get(o.machineNo);
    if (!id || !o.orderNumber) continue;
    keep.set(String(o.orderNumber), {
      order_number: String(o.orderNumber), machine_id: id, bought_at: new Date(o.buyTime).toISOString(), day: easternDay(o.buyTime),
      product_name: o.productName ?? null, quantity: num(o.quantity) || 1, price: num(o.sellingPrice), paid: num(o.paidPrice), cogs: num(o.cogs),
      status: (o.payStatus ?? "unknown").toLowerCase(), updated_at: new Date().toISOString(),
    });
  }
  const orows = [...keep.values()];
  // Read what's saved before saving: an order not saved as shipped yet is a sale since the last sync.
  const track = await readTrack(addDays(from, -2)).catch((e) => ({ error: (e as Error).message ?? "failed" }));
  let saved: string | number = orows.length;
  for (let i = 0; i < orows.length; i += 500) {
    const { error } = await db.from("ops_vtm_orders").upsert(orows.slice(i, i + 500));
    if (error) { saved = error.message; break }
  }
  const loads = "error" in track ? track.error : typeof saved === "string" ? "orders not saved" : await saveTrack(track, vm.map((m) => m.machineNo), aisles, orders, readAt).catch((e) => (e as Error).message ?? "failed");
  return { loads, orders_saved: saved, units: unitsNote, machines: vm.length, linked: byNo.size, aisles: aisles.length, orders: orders.length, statuses: Object.fromEntries(states), rows: out.length };
}

// Loads and pulls (loads.ts). Skipped quietly until its SQL is run.
type Track = { last: LastRow[]; shipped: Set<string> };
async function readTrack(since: string): Promise<Track> {
  const all = async <T>(page: (a: number, b: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const out: T[] = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await page(i, i + 999);
      if (error) throw error;
      out.push(...(data as T[]));
      if ((data as T[]).length < 1000) return out;
    }
  };
  // Stock first: if another sync lands in between, its rows make ours a duplicate, which is ignored.
  const last = await all<LastRow>((a, b) => db.from("ops_vtm_stock_last").select("*").order("machine_no").order("product_key").range(a, b));
  const done = await all<{ order_number: string }>((a, b) => db.from("ops_vtm_orders").select("order_number").gte("day", since).eq("status", "shipped").order("order_number").range(a, b));
  return { last, shipped: new Set(done.map((o) => o.order_number)) };
}
async function saveTrack(t: Track, machines: string[], aisles: VtmAisle[], orders: VtmOrder[], at: string) {
  const rows: LogRow[] = [];
  for (const no of machines) {
    const mine = aisles.filter((a) => a.machineNo === no);
    if (!mine.length) continue;
    const now = new Map<string, { name: string; stock: number }>();
    for (const a of mine) if (a.productName) { const k = productKey(a.productName); now.set(k, { name: a.productName, stock: (now.get(k)?.stock ?? 0) + num(a.currentStock) }); }
    const last = t.last.filter((r) => r.machine_no === no);
    // Only sales near the last read count; a longer backfill can bring in old ones.
    const recent = last.length ? addDays(last.map((r) => r.at).sort().pop()!.slice(0, 10), -3) : at;
    const sold = new Map<string, number>();
    for (const o of orders) {
      if (o.machineNo !== no || !o.productName || !o.orderNumber || (o.payStatus ?? "").toLowerCase() !== "shipped") continue;
      if (t.shipped.has(String(o.orderNumber)) || new Date(o.buyTime).toISOString() < recent) continue;
      const k = productKey(o.productName);
      sold.set(k, (sold.get(k) ?? 0) + (num(o.quantity) || 1));
    }
    rows.push(...stockChanges(no, now, last, sold, at));
  }
  if (!rows.length) return 0;
  const { error } = await db.from("ops_vtm_stock_log").upsert(rows, { onConflict: "machine_no,product_key,prev_at", ignoreDuplicates: true });
  return error ? error.message : rows.length;
}

// ───────────────────────── Bill reminders ─────────────────────────
async function reminders() {
  const today = todayEastern();
  const { data: settings } = await db.from("ops_money_settings").select("remind_to").maybeSingle();
  const to = settings?.remind_to ?? "jordan@boogies-atl.com";
  const { data: bills, error } = await db.from("ops_money_bills").select("id, name, amount, amount_is_estimate, next_due, autopay, remind_days, ops_money_accounts(name)")
    .eq("active", true).lte("next_due", addDays(today, 31));
  if (error) throw error;
  const { data: sent } = await db.from("ops_money_reminders_sent").select("bill_id, due_on, days_before").gte("due_on", addDays(today, -1));
  const done = new Set((sent ?? []).map((s) => `${s.bill_id}|${s.due_on}|${s.days_before}`));
  // deno-lint-ignore no-explicit-any
  const due: any[] = [];
  for (const b of bills ?? []) {
    const left = daysUntil(b.next_due);
    const step = (b.remind_days as number[]).find((d) => d === left);
    if (step === undefined || done.has(`${b.id}|${b.next_due}|${step}`)) continue;
    due.push({ ...b, left, step });
  }
  if (!due.length) return { sent: 0 };

  const rows = due.sort((a, b) => a.left - b.left).map((b) => `
    <tr><td style="padding:8px 0;border-bottom:1px solid #eee"><b>${esc(b.name)}</b><br>
      <span style="color:#666;font-size:13px">${b.left === 0 ? "Due today" : `Due in ${b.left} day${b.left === 1 ? "" : "s"}`}${b.ops_money_accounts?.name ? ` · from ${esc(b.ops_money_accounts.name)}` : ""}${b.autopay ? " · autopay" : ""}</span></td>
      <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${b.amount ? `${b.amount_is_estimate ? "about " : ""}$${num(b.amount).toFixed(2)}` : ""}</td></tr>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#121212">
    <h2 style="text-transform:uppercase;letter-spacing:.03em;margin:0 0 12px">Bills coming up</h2>
    <table style="width:100%;border-collapse:collapse;font-size:15px">${rows}</table>
    <p style="margin-top:20px"><a href="${OPS_URL}/money/bills" style="background:#fad458;color:#121212;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700;text-transform:uppercase;letter-spacing:.05em">Open bills</a></p>
    <p style="color:#888;font-size:12px">Mark a bill paid in ops and its reminders stop.</p></div>`;
  const subject = due.some((b) => b.left === 0) ? `Due today: ${due.filter((b) => b.left === 0).map((b) => b.name).join(", ")}` : `Bills due soon (${due.length})`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject, html }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
  await db.from("ops_money_reminders_sent").upsert(due.map((b) => ({ bill_id: b.id, due_on: b.next_due, days_before: b.step })));
  const [first] = due;
  await push(db, (wants) => !wants("bill") ? null : {
    title: due.length > 1 ? `${due.length} bills due soon` : `Bill due ${first.left === 0 ? "today" : first.left === 1 ? "tomorrow" : `in ${first.left} days`}: ${first.name}`,
    body: `Open Money to see ${due.length > 1 ? "them" : "it"}.`, link: "/money/bills", tag: "bills",
  });
  return { sent: due.length };
}

// ───────────────────────── Sales alert (phone only) ─────────────────────────
const SALES_TIMES = [10, 13, 16, 19, 22];
/** Runs right after a sync that read both sales sources, so the total is fresh. Each one goes out once. */
async function salesAlert() {
  const now = new Date(), day = todayEastern();
  const [hour, minute] = now.toLocaleTimeString("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).split(":").map(Number);
  // The sync at 11:55 PM (see the ops_night_sync migration) closes out the day.
  const summary = hour === 23 && minute >= 50;
  // The hour after counts too, so one failed sync only delays the alert.
  const time = summary ? 24 : SALES_TIMES.find((t) => hour === t || hour === t + 1);
  if (!time) return;
  // Same rules as the widget and the Sales page: what customers paid, tax included, at locations that are open.
  const [vtm, haha, settings] = await Promise.all([
    db.from("ops_vtm_orders").select("machine_id, paid").eq("status", "shipped").gt("paid", 1).eq("day", day),
    db.from("ops_haha_sales").select("machine_id, paid:total").eq("status", "paid").gt("total", 0).eq("day", day),
    db.from("ops_money_settings").select("checks").maybeSingle(),
  ]);
  const error = vtm.error ?? haha.error ?? settings.error;
  if (error) throw error;
  const opens = (settings.data?.checks?.live_from ?? {}) as Record<string, string>;
  const isOpen = (s: { machine_id: string }) => !opens[s.machine_id] || opens[s.machine_id] <= day;
  const bars = (vtm.data ?? []).filter(isOpen), minis = (haha.data ?? []).filter(isOpen);
  const usd = (list: { paid: unknown }[]) => `$${list.reduce((a, s) => a + num(s.paid), 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const all = [...bars, ...minis], count = `${all.length} sale${all.length === 1 ? "" : "s"}`;
  // Stamp before sending, so an extra sync in the same hour can't send it twice.
  const { data: claimed, error: claimError } = await db.from("ops_alert_log").upsert({ kind: `sales_${time}`, day }, { onConflict: "kind,day", ignoreDuplicates: true }).select("kind");
  if (claimError) throw claimError;
  if (!claimed?.length) return;
  const at = now.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  await push(db, (wants) => wants("sales") ? {
    title: summary ? `Today's total: ${usd(all)}` : `${usd(all)} in sales today`,
    body: summary ? `${count}. Nicotine ${usd(bars)}, mini markets ${usd(minis)}.` : `${count} as of ${at}.`, link: "/accounts/sales", tag: "sales",
  } : null);
}

async function isOwner(req: Request) {
  const auth = req.headers.get("Authorization");
  if (!auth) return false;
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data } = await asUser.rpc("ops_role");
  return data === "owner";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: { mode?: string; days?: number | "all" } = {};
  try { body = await req.json(); } catch { /* empty body = sync */ }
  const mode = body.mode ?? "sync";
  const asked: Span = body.days === "all" ? "all" : Math.min(120, Math.max(1, Math.round(num(body.days) || 4)));
  // Cron calls this with no sign-in (the hourly read and the once-a-day reminder check are both
  // safe to repeat). A longer backfill is the owner's call only.
  const owner = await isOwner(req);
  if (asked !== 4 && !owner) return json({ error: "Only the owner can sync more than 4 days" }, 403);
  try {
    if (mode === "reminders") { const r = await reminders(); return json(owner ? { reminders: r } : { ok: true }); }
    if (mode === "vtm") {
      if (!owner) return json({ error: "Only the owner can do this" }, 403);
      return json({ vtm: await syncVtm(await ordersNeedHistory() ? "all" : asked) });
    }
    if (mode !== "sync") return json({ error: "Unknown mode" }, 400);
    // A source with no history yet gets its full history on this run, owner or cron.
    const [hm, hhd, hs, hd, ho] = await Promise.all([
      needsHistory("ops_money_txns", "posted_on", ["source", "mercury"]),
      needsHistory("ops_money_sales_daily", "day", ["source", "haha"]),
      ordersNeedHistory("ops_haha_sales"),
      needsHistory("ops_money_sales_daily", "day", ["source", "vtm"]),
      ordersNeedHistory(),
    ]);
    const hh = hhd || hs, hv = hd || ho;
    const [m, h, v] = await Promise.allSettled([
      syncMercury(hm ? "all" : asked), syncHaha(hh ? "all" : asked), syncVtm(hv ? "all" : asked),
    ]);
    const out = {
      mercury: m.status === "fulfilled" ? m.value : { error: (m.reason as Error)?.message ?? "failed" },
      haha: h.status === "fulfilled" ? h.value : { error: (h.reason as Error)?.message ?? "failed" },
      vtm: v.status === "fulfilled" ? v.value : { error: (v.reason as Error)?.message ?? "failed" },
      full_history: { mercury: hm, haha: hh, vtm: hv },
      at: new Date().toISOString(),
    };
    console.log(JSON.stringify(out));
    if (h.status === "fulfilled" && v.status === "fulfilled") await salesAlert().catch((e) => console.error("sales alert", e));
    // Only the owner sees the details (counts, error text); cron just needs a 200.
    return json(owner ? out : { ok: true });
  } catch (e) {
    return json({ error: owner && e instanceof Error ? e.message : "Sync failed" }, 500);
  }
});
