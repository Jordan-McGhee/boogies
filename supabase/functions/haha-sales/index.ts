// Pack planner: units sold per machine since a chosen day, read from HaHa.
//
//   POST { "windows": [{ "machine_id": "<uuid>", "since": "YYYY-MM-DD" }, ...] }
//   ->   { "machines": { "<uuid>": { "total": 43, "items": [{ product_id, name, qty, category }] } } }
//
// Each window counts from 12 AM Atlanta time on its "since" day. Refunds are skipped.
// Only ops team members (see ops_members) can call it.
//
// READ ONLY: this calls the HaHa token and sales endpoints and nothing else.
// Never add unlock or price calls here.
//
// Secrets: haha_appkey, haha_app_secret.

import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const HAHA = "https://thor-openapi.hahavending.com";
const TZ = "America/New_York";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

type Sale = {
  marketId: string; saleDtm: string; isRefund?: boolean; status?: string;
  saleItems?: { productId?: string | number; productName?: string; quantity?: number; isRefund?: boolean }[];
};

let cachedToken: { token: string; until: number } | null = null;
async function hahaToken(): Promise<string> {
  if (cachedToken && cachedToken.until > Date.now() + 60_000) return cachedToken.token;
  const r = await fetch(`${HAHA}/open/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appkey: Deno.env.get("haha_appkey"), appsecret: Deno.env.get("haha_app_secret") }),
  });
  const j = await r.json().catch(() => null);
  const token = j?.data?.token;
  if (!r.ok || !token) throw new Error("HaHa sign-in failed");
  const exp = Number(j.data.expires_at) || 0;
  cachedToken = { token, until: exp > 1e12 ? exp : exp > 0 ? exp * 1000 : Date.now() + 3600_000 };
  return token;
}

async function salesBetween(start: string, end: string): Promise<Sale[]> {
  const token = await hahaToken();
  const out: Sale[] = [];
  for (let page = 1; page <= 50; page++) {
    const url = `${HAHA}/open/api/v1/sales?start_time=${start}&end_time=${end}&page_size=100&page=${page}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.data) throw new Error(`HaHa sales request failed (${r.status})`);
    const list: Sale[] = j.data.list ?? [];
    out.push(...list);
    const total = Number(j.data.total ?? 0);
    if (!list.length || out.length >= total) break;
  }
  return out;
}

/** Offset of Atlanta from UTC on a given day, e.g. "-05:00". */
function easternOffset(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" })
    .formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "GMT-05:00";
  return name.replace("GMT", "") || "+00:00";
}
const startOfDay = (day: string) => new Date(`${day}T00:00:00${easternOffset(day)}`).getTime();
const todayEastern = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Best guess for new products; Jordan can fix any of them in the app.
const DRINK = /\b(topo chico|smartwater|pellegrino|coke|coca|cola|pepsi|sprite|fanta|dr\.? ?pepper|mountain dew|water|monster|red ?bull|celsius|gatorade|powerade|juice|tea|coffee|lemonade|soda|seltzer|bubly|lacroix|energy|drink|milk|kombucha|body ?armor|vitamin ?water|starbucks|oz bottle|can\b)/i;
const SNACK = /\b(chip|dorito|takis|cheetos|lays|pringles|bar\b|candy|chocolate|kit ?kat|twix|snickers|m&m|reese|hershey|gum|cookie|cracker|jerky|chomps|beef stick|honey bun|pastry|nuts|peanut|trail mix|popcorn|pretzel|gummy|skittles|oreo|rice krispie|granola|protein bar|cake|muffin)/i;
const guess = (name: string): "drink" | "snack" | null => (SNACK.test(name) ? "snack" : DRINK.test(name) ? "drink" : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // Who is asking? Use their own token so the database's rules decide.
  const auth = req.headers.get("Authorization") ?? "";
  const asUser = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data: role } = await asUser.rpc("ops_role");
  if (!role) return json({ error: "Only the Boogie's team can use this." }, 403);

  let windows: { machine_id: string; since: string }[] = [];
  try { windows = (await req.json()).windows ?? []; } catch { return json({ error: "Bad request" }, 400); }
  windows = windows.filter((w) => typeof w.machine_id === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w.since ?? "")).slice(0, 20);
  if (!windows.length) return json({ machines: {} });

  const { data: machines, error } = await admin.from("machines").select("id, haha_market_id")
    .in("id", windows.map((w) => w.machine_id)).eq("vertical", "mini_market");
  if (error) return json({ error: error.message }, 500);
  const market = new Map((machines ?? []).filter((m) => m.haha_market_id).map((m) => [m.id, m.haha_market_id as string]));

  const today = todayEastern();
  const earliest = windows.map((w) => w.since).sort()[0];
  let sales: Sale[];
  try {
    // Day filter is whole days in HaHa; the exact cut-off is applied per machine below.
    sales = await salesBetween(addDays(earliest, -1), addDays(today, 1));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "HaHa request failed" }, 502);
  }

  // Count units per machine and HaHa product.
  const counts = new Map<string, Map<string, { name: string; qty: number }>>();
  for (const w of windows) {
    const mk = market.get(w.machine_id);
    const per = new Map<string, { name: string; qty: number }>();
    counts.set(w.machine_id, per);
    if (!mk) continue;
    const from = startOfDay(w.since);
    for (const s of sales) {
      if (s.marketId !== mk || s.isRefund || new Date(s.saleDtm).getTime() < from) continue;
      for (const it of s.saleItems ?? []) {
        if (it.isRefund || !it.quantity) continue;
        const pid = String(it.productId ?? it.productName ?? "");
        if (!pid) continue;
        const cur = per.get(pid) ?? { name: (it.productName ?? "Unknown item").trim(), qty: 0 };
        cur.qty += Number(it.quantity) || 0;
        per.set(pid, cur);
      }
    }
  }

  // Link HaHa products to ops_products, creating any we haven't seen.
  const seen = new Map<string, string>();
  for (const per of counts.values()) for (const [pid, v] of per) seen.set(pid, v.name);
  const pids = [...seen.keys()];
  const products = new Map<string, { id: string; name: string; category: string | null }>();
  if (pids.length) {
    const { data: existing } = await admin.from("ops_products").select("id, name, category, haha_product_id").in("haha_product_id", pids);
    for (const p of existing ?? []) products.set(p.haha_product_id, p);
    const missing = pids.filter((pid) => !products.has(pid));
    if (missing.length) {
      // A product typed in by hand may already exist under the same name: link it instead of duplicating.
      const { data: byName } = await admin.from("ops_products").select("id, name, category, haha_product_id")
        .is("haha_product_id", null).in("name", missing.map((pid) => seen.get(pid)!));
      for (const p of byName ?? []) {
        const pid = missing.find((x) => seen.get(x) === p.name && !products.has(x));
        if (!pid) continue;
        await admin.from("ops_products").update({ haha_product_id: pid }).eq("id", p.id);
        products.set(pid, p);
      }
      const rows = missing.filter((pid) => !products.has(pid)).map((pid) => ({ name: seen.get(pid)!, haha_product_id: pid, category: guess(seen.get(pid)!) }));
      if (rows.length) {
        const { data: made, error: upErr } = await admin.from("ops_products").upsert(rows, { onConflict: "haha_product_id" }).select("id, name, category, haha_product_id");
        if (!upErr) for (const p of made ?? []) products.set(p.haha_product_id, p);
        else {
          // One clashing name shouldn't hide the rest: retry one at a time and skip clashes.
          for (const row of rows) {
            const { data: one } = await admin.from("ops_products").upsert(row, { onConflict: "haha_product_id" }).select("id, name, category, haha_product_id").maybeSingle();
            if (one) products.set(one.haha_product_id, one);
          }
        }
      }
    }
  }

  const result: Record<string, { total: number; items: { product_id: string | null; name: string; qty: number; category: string | null }[] }> = {};
  for (const [mid, per] of counts) {
    const items = [...per.entries()].map(([pid, v]) => {
      const p = products.get(pid);
      return { product_id: p?.id ?? null, name: p?.name ?? v.name, qty: v.qty, category: p?.category ?? null };
    }).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
    result[mid] = { total: items.reduce((s, i) => s + i.qty, 0), items };
  }
  return json({ machines: result });
});
