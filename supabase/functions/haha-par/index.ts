// Par levels page: per machine, what belongs in it (HaHa layout) and what has sold, per restock cycle.
//
//   POST { "machine_ids": ["<uuid>", ...] }
//   ->   { "machines": { "<uuid>": { last_restock, cycle_days, cycles, items: [
//          { product_id, haha_product_id, name, category, in_layout, sold, recent: [n, ...], rate } ] } } }
//
// A restock cycle runs from 12 AM Atlanta time on one logged trip day to the next. "sold" counts the
// current cycle; "recent" holds the last up-to-5 complete cycles, oldest first; "rate" is units per day
// over those cycles. Trip days come from the app's own trips (not HaHa restock records), so this runs
// with the service role after checking the caller is on the ops team.
//
// READ ONLY: this calls the HaHa token, sales and planogram endpoints and nothing else.
// Never add unlock or price calls here.
//
// Secrets: haha_appkey, haha_app_secret.

import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const HAHA = "https://thor-openapi.hahavending.com";
const TZ = "America/New_York";
const CYCLES = 5;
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
type Cell = { productId?: string; productName?: string };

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

async function layout(marketId: string): Promise<Map<string, string>> {
  const token = await hahaToken();
  const r = await fetch(`${HAHA}/open/api/v1/markets/${encodeURIComponent(marketId)}/planograms`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => null);
  const out = new Map<string, string>();
  if (!r.ok || !j?.data) return out; // layout is a nice-to-have; sales still work without it
  for (const rack of j.data.racks ?? []) for (const c of (rack.cells ?? []) as Cell[]) {
    if (c.productId) out.set(String(c.productId), (c.productName ?? "").trim());
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const asUser = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  // The widget function calls this with the server's own key, after checking the owner's sign-in itself.
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), server = !!key && auth === `Bearer ${key}`;
  const { data: role } = server ? { data: "owner" } : await asUser.rpc("ops_role");
  if (!role) return json({ error: "Only the Boogie's team can use this." }, 403);

  let ids: string[] = [];
  try { ids = (await req.json()).machine_ids ?? []; } catch { return json({ error: "Bad request" }, 400); }
  ids = ids.filter((x) => typeof x === "string").slice(0, 20);
  if (!ids.length) return json({ machines: {} });

  const { data: machines, error } = await admin.from("machines").select("id, haha_market_id")
    .in("id", ids).eq("vertical", "mini_market").not("haha_market_id", "is", null);
  if (error) return json({ error: error.message }, 500);

  // Logged restock days per machine (newest last), plus the starting baseline.
  const [{ data: trips, error: tErr }, { data: base }] = await Promise.all([
    admin.from("ops_trip_machines").select("machine_id, ops_trips!inner(trip_date, kind, archived_at)")
      .in("machine_id", ids).is("ops_trips.archived_at", null).eq("ops_trips.kind", "mini_market"),
    admin.from("ops_machine_baselines").select("machine_id, last_restock_on").in("machine_id", ids),
  ]);
  if (tErr) return json({ error: tErr.message }, 500);
  const days = new Map<string, Set<string>>();
  const add = (m: string, d: string | null | undefined) => { if (d) (days.get(m) ?? days.set(m, new Set()).get(m)!).add(d); };
  for (const t of (trips ?? []) as unknown as { machine_id: string; ops_trips: { trip_date: string } }[]) add(t.machine_id, t.ops_trips.trip_date);
  // The baseline marks a machine's first fill before any trip was logged: use it only if it's older than every trip.
  for (const b of base ?? []) {
    const known = [...(days.get(b.machine_id) ?? [])].sort();
    if (!known.length || (b.last_restock_on && b.last_restock_on < known[0])) add(b.machine_id, b.last_restock_on);
  }

  const today = todayEastern();
  const tripDays = new Map<string, string[]>();
  for (const m of machines ?? []) {
    const list = [...(days.get(m.id) ?? [])].filter((d) => d <= today).sort().slice(-(CYCLES + 1));
    tripDays.set(m.id, list.length ? list : [addDays(today, -7)]);
  }
  const earliest = [...tripDays.values()].map((l) => l[0]).sort()[0] ?? addDays(today, -7);
  const floor = addDays(today, -120);

  let sales: Sale[];
  let layouts: Map<string, string>[];
  try {
    [sales, layouts] = await Promise.all([
      salesBetween(addDays(earliest < floor ? floor : earliest, -1), addDays(today, 1)),
      Promise.all((machines ?? []).map((m) => layout(m.haha_market_id as string))),
    ]);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "HaHa request failed" }, 502);
  }

  // Per machine and HaHa product: units per cycle (index into that machine's trip days).
  type Row = { name: string; byCycle: number[]; inLayout: boolean };
  const per = new Map<string, Map<string, Row>>();
  (machines ?? []).forEach((m, i) => {
    const td = tripDays.get(m.id)!;
    const starts = td.map(startOfDay);
    const rows = new Map<string, Row>();
    for (const [pid, name] of layouts[i]) rows.set(pid, { name, byCycle: td.map(() => 0), inLayout: true });
    for (const s of sales) {
      if (s.marketId !== m.haha_market_id || s.isRefund) continue;
      const t = new Date(s.saleDtm).getTime();
      let c = -1;
      for (let k = 0; k < starts.length; k++) if (t >= starts[k]) c = k;
      if (c < 0) continue;
      for (const it of s.saleItems ?? []) {
        if (it.isRefund || !it.quantity) continue;
        const pid = String(it.productId ?? it.productName ?? "");
        if (!pid) continue;
        const row = rows.get(pid) ?? { name: (it.productName ?? "Unknown item").trim(), byCycle: td.map(() => 0), inLayout: false };
        row.byCycle[c] += Number(it.quantity) || 0;
        rows.set(pid, row);
      }
    }
    per.set(m.id, rows);
  });

  // Link HaHa ids to ops_products for names, categories and par overrides.
  const pids = [...new Set([...per.values()].flatMap((r) => [...r.keys()]))];
  const products = new Map<string, { id: string; name: string; category: string | null }>();
  for (let i = 0; i < pids.length; i += 200) {
    const { data } = await admin.from("ops_products").select("id, name, category, haha_product_id").in("haha_product_id", pids.slice(i, i + 200));
    for (const p of data ?? []) products.set(p.haha_product_id, p);
  }

  const result: Record<string, unknown> = {};
  for (const m of machines ?? []) {
    const td = tripDays.get(m.id)!;
    const n = td.length - 1; // complete cycles
    const span = n > 0 ? Math.max(1, Math.round((startOfDay(td[n]) - startOfDay(td[0])) / 86400000)) : 0;
    const gaps = td.slice(1).map((d, i) => Math.round((startOfDay(d) - startOfDay(td[i])) / 86400000));
    const items = [...per.get(m.id)!.entries()].map(([pid, r]) => {
      const p = products.get(pid);
      const recent = r.byCycle.slice(0, n);
      const total = recent.reduce((a, b) => a + b, 0);
      return {
        product_id: p?.id ?? null, haha_product_id: pid, name: p?.name ?? r.name, category: p?.category ?? null,
        in_layout: r.inLayout, sold: r.byCycle[n], recent, rate: span ? Math.round((total / span) * 100) / 100 : 0,
      };
    }).filter((it) => it.in_layout || it.sold > 0 || it.recent.some((x) => x > 0));
    result[m.id] = {
      last_restock: td[n], cycles: n,
      cycle_days: gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 9,
      items,
    };
  }
  return json({ machines: result });
});
