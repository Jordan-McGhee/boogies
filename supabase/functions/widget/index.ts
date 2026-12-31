// The private connection behind the Boogie's iPhone widget: a read-only MCP server that Claude connects to.
//
//   POST /widget              MCP. Two tools, both read only: boogies_today and boogies_par.
//   GET  /widget/resource     where to sign in (OAuth protected resource metadata)
//   POST /widget/register     Claude introduces itself. Nothing is stored; every client is the same one.
//   POST /widget/token        code or refresh token in, short-lived token out
//   POST /widget/approve      called by ops.boogies-atl.com/connect with the owner's own sign-in
//   POST /widget/connections  same page: how many connections there are, and "disconnect"
//
// Deployed with --no-verify-jwt, because Claude has no Supabase sign-in: every route checks access itself.
// It never returns bank, card, bill or receipt data, customer details, or machine codes, and it changes nothing
// but its own sign-in table. The authorization server's address card is public/oauth-server.json.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { accessStore, CALLBACKS, CLIENT_ID, OAuthError } from "./access.ts";
import { addDays, dayIn, firstDay, miniPct, orderToDo, salesNumbers, taskItems, type ParItem, type Place, type Sale, type ToDo } from "./numbers.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SELF = `${SUPABASE_URL}/functions/v1/widget`;
const ISSUER = "https://ops.boogies-atl.com";
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const access = accessStore(admin);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });

/** Every row, 1,000 at a time (the most Supabase returns). */
async function every<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error) throw error;
    const page = data as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
const rows = async <T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => { const { data, error } = await q; if (error) throw error; return (data ?? []) as T[]; };

/** Short enough for a phone: "MTI B3" is "B3", "97 Estoria" is "Estoria". */
const shortName = (n: string) => n.replace(/^(MTI|97)\s+/i, "").replace(/^boogie[’']?s\s*x\s*/i, "").trim() || n;
/** Five letters at most, for eight machines side by side. */
const TINY: Record<string, string> = { "Park Tavern": "Tav", "Estoria": "Est", "Suite 210": "210", "Brewhouse L5P": "L5P", "Brewhouse SoDo": "SoDo" };
const tinyName = (n: string) => TINY[n] ?? n.slice(0, 5);
const listMachines = () => rows<{ id: string; venue: string; vertical: string; haha_market_id: string | null }>(
  admin.from("machines").select("id, venue, vertical, haha_market_id").eq("status", "active").in("vertical", ["mini_market", "nicotine_tobacco"]).order("venue"));
type Vtm = { machine_no: string; machine_id: string | null; name: string; status: string | null };
type Aisle = { machine_no: string; current_stock: number; max_stock: number; faulted: boolean };
const listVtm = () => Promise.all([
  rows<Vtm>(admin.from("ops_vtm_machines").select("machine_no, machine_id, name, status").order("name")),
  rows<Aisle>(admin.from("ops_vtm_aisles").select("machine_no, current_stock, max_stock, faulted")),
]);

async function today() {
  const now = new Date(), from = firstDay(dayIn(now)), day = dayIn(now);
  const [machines, settings, synced, vtm, haha, firstVtm, tasks, reqs, reminders, [vms, aisles], dates] = await Promise.all([
    listMachines(),
    rows<{ checks: { live_from?: Record<string, string> } | null }>(admin.from("ops_money_settings").select("checks")),
    rows<{ updated_at: string }>(admin.from("ops_money_sales_daily").select("updated_at").order("updated_at", { ascending: false }).limit(1)),
    every<{ machine_id: string; bought_at: string; day: string; product_name: string | null; quantity: number; paid: number }>((a, b) =>
      admin.from("ops_vtm_orders").select("machine_id, bought_at, day, product_name, quantity, paid").eq("status", "shipped").gt("paid", 1).gte("day", from).order("order_number").range(a, b)),
    every<{ machine_id: string; sold_at: string; day: string; total: number; items: { id: string; name: string; qty: number }[] }>((a, b) =>
      admin.from("ops_haha_sales").select("machine_id, sold_at, day, total, items").eq("status", "paid").gt("total", 0).gte("day", from).order("sale_id").range(a, b)),
    openings(),
    rows<{ body: string; due_on: string | null }>(admin.from("ops_todos").select("body, due_on").is("done_at", null).order("created_at", { ascending: false }).limit(200)),
    rows<{ kind: string; product: string | null; machine: { venue: string } | null }>(admin.from("customer_requests").select("kind, product, machine:machines(venue)").eq("status", "new").order("created_at", { ascending: false }).limit(50)),
    rows<{ kind: string; body: string; account_id: string; ops_accounts: { name: string } | null }>(admin.from("ops_account_entries").select("kind, body, account_id, ops_accounts(name)").is("done_at", null).lte("remind_on", day).order("remind_on").limit(50)),
    listVtm(),
    rows<{ expires_on: string; ops_products: { name: string } | null }>(admin.from("ops_stock_items").select("expires_on, ops_products(name)").is("removed_at", null).lte("expires_on", addDays(day, 7)).order("expires_on").limit(20)),
  ]);

  const liveFrom = settings[0]?.checks?.live_from ?? {};
  const places: Place[] = machines.map((m) => ({ id: m.id, name: shortName(m.venue), open: liveFrom[m.id] ?? firstVtm.get(m.id) ?? null }));
  const sales: Sale[] = [
    ...vtm.map((o) => {
      // VTM has no product id, and the same product shows up with different spacing and capitals.
      const name = (o.product_name ?? "").trim().replace(/\s+/g, " ") || "Unnamed item";
      return { machine_id: o.machine_id, at: o.bought_at, day: o.day, total: Number(o.paid), items: [{ key: `v:${name.toLowerCase().replace(/\s/g, "")}`, name, qty: Number(o.quantity) || 1 }] };
    }),
    ...haha.map((s) => ({ machine_id: s.machine_id, at: s.sold_at, day: s.day, total: Number(s.total), items: s.items.map((i) => ({ key: `h:${i.id}`, name: i.name, qty: Number(i.qty) })) })),
  ];
  const sync = synced[0] ? new Date(synced[0].updated_at) : now;
  const asOf = dayIn(sync) === day ? sync : now;

  const KIND: Record<string, string> = { product: "Product request", refund: "Refund request", overcharge: "Overcharge", issue: "Machine problem" };
  const items: ToDo[] = [
    ...taskItems(tasks, day),
    ...reqs.filter((r) => r.kind !== "product").map((r): ToDo => ({ kind: "request", title: KIND[r.kind] ?? "Request", note: shortName(r.machine?.venue ?? ""), path: "/requests", now: true })),
    ...vms.filter((m) => m.status && m.status !== "online").map((m): ToDo => ({ kind: "offline", title: `${shortName(m.name)} offline`, note: "Check it", path: "/par", now: true })),
    ...reminders.map((r): ToDo => ({ kind: "reminder", title: r.kind === "key_date" ? `Check sales since: ${r.body}` : r.body, note: r.ops_accounts?.name ?? "", path: `/accounts/${r.account_id}`, now: true })),
    ...vms.flatMap((m): ToDo[] => {
      const n = aisles.filter((a) => a.machine_no === m.machine_no && (a.faulted || a.current_stock <= 0)).length;
      return n ? [{ kind: "aisles", title: `Restock ${shortName(m.name)}`, note: `${n} empty`, path: "/par", now: false }] : [];
    }),
    ...dates.map((d): ToDo => ({ kind: "dates", title: d.ops_products?.name ?? "Item", note: d.expires_on < day ? "Out of date" : "Dates out soon", path: "/stock", now: false })),
    ...reqs.filter((r) => r.kind === "product").map((r): ToDo => ({ kind: "request", title: r.product?.trim() || KIND.product, note: "Request", path: "/requests", now: false })),
  ];
  const ordered = orderToDo(items);
  return { as_of: asOf.toISOString(), sales: salesNumbers(sales, places, asOf), to_do: { now: ordered.filter((i) => i.now).length, total: ordered.length, items: ordered.slice(0, 8) } };
}

/** Each machine's first real sale (over a dollar), for places with no opening day set in Money. */
async function openings() {
  const list = await rows<{ machine_id: string; day: string }>(admin.rpc("ops_widget_first_sales"));
  return new Map(list.map((r) => [r.machine_id, r.day]));
}

async function par() {
  const [machines, [vms, aisles], levels] = await Promise.all([
    listMachines(), listVtm(),
    rows<{ machine_id: string; product_id: string; par: number }>(admin.from("ops_par_levels").select("machine_id, product_id, par")),
  ]);
  const minis = machines.filter((m) => m.vertical === "mini_market" && m.haha_market_id);
  const overrides = new Map(levels.map((l) => [`${l.machine_id}:${l.product_id}`, l.par]));
  // The mini markets come from the Par page's own function. If HaHa is down, the nicotine machines still show.
  let live: Record<string, { items: ParItem[] }> = {}, missing = false;
  if (minis.length) try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/haha-par`, {
      method: "POST", headers: { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ machine_ids: minis.map((m) => m.id) }), signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) throw new Error(`haha-par answered ${r.status}`);
    live = (await r.json()).machines;
  } catch (e) { missing = true; console.error("widget par", e); }
  const list = [
    ...minis.map((m) => ({ name: shortName(m.venue), pct: live[m.id] ? miniPct({ id: m.id, name: m.venue }, live[m.id].items, overrides) : null })),
    ...vms.map((m) => {
      const a = aisles.filter((x) => x.machine_no === m.machine_no), max = a.reduce((s, x) => s + x.max_stock, 0);
      return { name: shortName(m.name), pct: max ? Math.round((a.reduce((s, x) => s + x.current_stock, 0) / max) * 100) : null };
    }),
  ].filter((m): m is { name: string; pct: number } => m.pct !== null).sort((a, b) => a.pct - b.pct || a.name.localeCompare(b.name)).map((m) => ({ ...m, short: tinyName(m.name) }));
  return { machines: list, mini_markets_missing: missing };
}

// ───────────── MCP ─────────────
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const none = { type: "object", properties: {}, additionalProperties: false };
const TOOLS: Record<string, { description: string; title: string; run: () => Promise<Record<string, unknown>> }> = {
  boogies_today: { title: "Boogie's sales and to do", description: "Boogie's sales today against a usual day, the last 7 days, this month, sales by place, best sellers, and the open to do list. Read only.", run: today },
  boogies_par: { title: "Boogie's par levels", description: "How full each Boogie's machine is, in percent, lowest first. Read only.", run: par },
};
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
async function mcp(req: Request) {
  if (!(await access.allowed((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "")))) {
    return json({ error: "Sign in first." }, 401, { "WWW-Authenticate": `Bearer resource_metadata="${SELF}/resource", scope="widget"` });
  }
  if (req.method !== "POST") return json({ error: "POST only" }, 405, { Allow: "POST" });
  let m: Rpc;
  try { m = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Not JSON" } }, 400); }
  if (!m || Array.isArray(m) || typeof m.method !== "string") return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "One request at a time" } }, 400);
  if (m.id === undefined) return new Response(null, { status: 202, headers: cors });
  const ok = (result: unknown) => json({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") {
    const asked = String(m.params?.protocolVersion);
    return ok({ protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "boogies", title: "Boogie's", version: "1.0.0" } });
  }
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list") return ok({ tools: Object.entries(TOOLS).map(([name, t]) => ({ name, title: t.title, description: t.description, inputSchema: none, annotations })) });
  if (m.method === "tools/call") {
    const name = String(m.params?.name), tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : null;
    if (!tool) return json({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "No such tool" } });
    try {
      const out = await tool.run();
      return ok({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out });
    } catch (e) {
      console.error("widget", name, e);
      return ok({ content: [{ type: "text", text: "Boogie's numbers couldn't load. Try again in a minute." }], isError: true });
    }
  }
  return json({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Not supported" } });
}

// ───────────── Sign-in ─────────────
/** The signed-in owner's member id, or null for anyone else. */
async function owner(req: Request): Promise<string | null> {
  const asUser = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const [{ data: role }, { data: id }] = await Promise.all([asUser.rpc("ops_role"), asUser.rpc("ops_member_id")]);
  return role === "owner" && id ? id : null;
}

async function approve(req: Request) {
  const id = await owner(req);
  if (!id) return json({ error: "Only the owner can connect the widget." }, 403);
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const redirect = String(b.redirect_uri), challenge = String(b.code_challenge);
  if (!CALLBACKS.includes(redirect) || b.client_id !== CLIENT_ID) return json({ error: "This link didn't come from Claude, so nothing was connected." }, 400);
  if (b.response_type !== "code" || b.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return json({ error: "The link from Claude is incomplete. Start again in Claude." }, 400);
  if (b.resource && String(b.resource).replace(/\/$/, "") !== SELF) return json({ error: "That link is for a different connection." }, 400);
  const to = new URL(redirect);
  to.searchParams.set("code", await access.code(id, challenge, redirect));
  if (typeof b.state === "string") to.searchParams.set("state", b.state);
  to.searchParams.set("iss", ISSUER);
  return json({ redirect: to.href });
}

async function connections(req: Request) {
  const id = await owner(req);
  if (!id) return json({ error: "Only the owner can see this." }, 403);
  const b = await req.json().catch(() => ({})) as { disconnect?: boolean };
  if (b.disconnect === true) await access.disconnect(id);
  return json({ count: await access.connections(id) });
}

async function register(req: Request) {
  const b = await req.json().catch(() => null) as { redirect_uris?: unknown } | null;
  const uris = Array.isArray(b?.redirect_uris) ? b.redirect_uris : [];
  if (!uris.length || !uris.every((u) => CALLBACKS.includes(u))) return json({ error: "invalid_redirect_uri", error_description: "Only Claude can connect here." }, 400);
  return json({ client_id: CLIENT_ID, client_name: "Claude", redirect_uris: uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }, 201);
}

async function token(req: Request) {
  const form = new URLSearchParams(await req.text()), grant = form.get("grant_type");
  try {
    if (form.get("client_id") !== CLIENT_ID) return json({ error: "invalid_client" }, 401);
    if (grant === "authorization_code") return json(await access.exchange(form));
    if (grant === "refresh_token") return json(await access.refresh(form));
    return json({ error: "unsupported_grant_type" }, 400);
  } catch (e) {
    if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, 400);
    throw e;
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const path = new URL(req.url).pathname.replace(/^(\/functions\/v1)?\/widget/, "").replace(/\/$/, "");
  try {
    if (path === "") return await mcp(req);
    if (path === "/resource" && req.method === "GET") return json({ resource: SELF, resource_name: "Boogie's", authorization_servers: [ISSUER], scopes_supported: ["widget"], bearer_methods_supported: ["header"] });
    if (req.method !== "POST") return json({ error: "Not found" }, 404);
    if (path === "/register") return await register(req);
    if (path === "/token") return await token(req);
    if (path === "/approve") return await approve(req);
    if (path === "/connections") return await connections(req);
    return json({ error: "Not found" }, 404);
  } catch (e) {
    console.error("widget", path, e);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}
if (import.meta.main) Deno.serve(handler);
