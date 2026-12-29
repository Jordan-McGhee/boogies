// Mockup only: made-up rows, no network, in-memory storage.
import DB from "./db.json"
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } }
for (const k of ["localStorage", "sessionStorage"]) { try { Object.defineProperty(window, k, { value: mem(), configurable: true }) } catch { /* keep */ } }
const now = new Date().toISOString()
const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "owner@example.com", app_metadata: {}, user_metadata: {}, created_at: now }
localStorage.setItem("boogies-ops-auth", JSON.stringify({ access_token: "h." + btoa(JSON.stringify({ exp: 4e9, sub: user.id })) + ".s", refresh_token: "r", token_type: "bearer", expires_in: 1e6, expires_at: 4e9, user }))
const db = DB as unknown as Record<string, Record<string, unknown>[]>
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
  const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json", "content-range": "0-0/0" } })
  if (url.pathname.includes("/auth/")) return json(user)
  const t = url.pathname.match(/rest\/v1\/(\w+)/)?.[1]
  if (!t) return json({ machines: {}, products: [], sales: [], items: [], findings: [] })
  if ((init?.method ?? "GET") !== "GET") return json([])
  let rows = db[t] ?? []
  for (const [k, v] of url.searchParams) {
    if (v === "not.is.null" || /^[lg]te?\./.test(v)) rows = rows.filter((x) => x[k] != null)
    else if (v.startsWith("eq.") && rows[0] && k in rows[0]) rows = rows.filter((x) => String(x[k]) === v.slice(3))
  }
  const off = Number(url.searchParams.get("offset") ?? 0)
  rows = rows.slice(off, off + Number(url.searchParams.get("limit") ?? 1e6))
  return json((h.get("accept") ?? "").includes("vnd.pgrst.object") ? rows[0] ?? null : rows)
}
