// Everything showcase mode shows. All of it is made up: venues, people, products sold, money.
// The repo is public, so never paste real rows here. Dates follow today, and the numbers come from
// one seeded generator, so every page adds up the same way each time.
import { addDays, today } from "@/ops/lib/format"

type Row = Record<string, unknown>
type Db = Record<string, Row[]>

let seed = 7
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const pick = <T,>(xs: T[], weight: (x: T) => number): T => {
  let r = rnd() * xs.reduce((s, x) => s + weight(x), 0)
  return xs.find((x) => (r -= weight(x)) <= 0) ?? xs[0]
}
const r2 = (v: number) => Math.round(v * 100) / 100
const TAX = 0.089

// name, category, price, cost, shelf life, case size, how often it sells
const MINI: [string, "drink" | "snack", number, number, number, number, number][] = [
  ["Coca Cola 12oz", "drink", 2.5, 0.62, 180, 36, 10], ["Sprite 12oz", "drink", 2.5, 0.62, 180, 36, 5],
  ["Red Bull Energy Drink 8.4oz", "drink", 4.25, 1.75, 300, 24, 8], ["Topo Chico 12oz", "drink", 3, 1.1, 300, 24, 6],
  ["Celsius Peach Vibe", "drink", 4, 1.6, 300, 18, 6], ["Deer Park Water", "drink", 2, 0.25, 365, 40, 7],
  ["Takis Fuego", "snack", 3, 0.75, 90, 46, 5], ["Doritos Nacho Cheese", "snack", 2.5, 0.6, 70, 50, 6],
  ["Chomps Original Beef", "snack", 3.75, 1.7, 270, 20, 5], ["Snickers", "snack", 2.5, 0.95, 240, 48, 6],
  ["Kit Kat", "snack", 2.5, 0.95, 240, 36, 4], ["Welch's Mixed Fruit", "snack", 2, 0.45, 300, 80, 4],
]
// name, price, cost, how often it sells
const NIC: [string, number, number, number][] = [
  ["Marlboro Gold", 17, 9.6, 9], ["Marlboro Red", 17, 9.6, 6], ["Camel Blue", 17, 9.3, 7], ["Newport Menthol", 18, 10.4, 6], ["American Spirit Yellow", 19, 10.9, 7],
  ["ZYN Cool Mint 6mg", 8, 3.7, 10], ["ZYN Wintergreen 6mg", 8, 3.7, 7], ["ZYN Citrus 3mg", 8, 3.7, 4], ["LUCY Mango 8mg", 7.5, 3.4, 3], ["VELO Mint 4mg", 7.5, 3.3, 3],
]
// id, venue, machine type, orders a day, days open
const MINIS: [string, string, number, number][] = [["m1", "Northside Offices", 13, 210], ["m2", "Westview Lofts", 10, 160], ["m3", "Harbor Gym", 8, 95]]
const BARS: [string, string, number, number][] = [["m4", "The Copper Room", 7, 130], ["m5", "Blue Door Tavern", 6, 100], ["m6", "Lantern Bar", 5, 66]]
const CONTACT = ["Sam", "Riley", "Morgan", "Casey", "Taylor", "Drew"]

function build(): Db {
  const t = today()
  const day = (n: number) => addDays(t, n)
  const at = (n: number, hour = 12, minute = 0) => new Date(Date.parse(`${day(n)}T00:00:00-05:00`) + (hour * 60 + minute) * 60000).toISOString()
  const month = (n: number) => { const d = new Date(`${t.slice(0, 7)}-01T12:00`); d.setMonth(d.getMonth() + n); return d.toLocaleDateString("en-CA") }
  const monthEnd = (n: number) => addDays(month(n + 1), -1)
  const inMonth = (n: number, d: number) => addDays(month(n), d - 1)
  const now = new Date().toISOString()
  const all = [...MINIS, ...BARS]
  const isBar = (id: string) => BARS.some((b) => b[0] === id)

  const ops_products = MINI.map(([name, category, , , shelf, cs], i) => ({ id: `p${i}`, name, category, haha_product_id: `h${i}`, shelf_life_days: shelf, case_units: cs }))
  const ops_haha_sales: Row[] = [], ops_vtm_orders: Row[] = [], ops_money_sales_daily: Row[] = [], units = new Map<string, Row & { units: number }>()
  for (const [id, , perDay, open] of all) for (let n = -open; n <= 0; n++) {
    const d = day(n), wd = new Date(`${d}T12:00`).getDay(), bar = isBar(id)
    const busy = bar ? [0.6, 0.4, 0.5, 0.8, 1.2, 1.9, 1.7][wd] : id === "m1" ? [0.2, 1.3, 1.3, 1.3, 1.3, 1.1, 0.3][wd] : 1
    const count = Math.round(perDay * busy * (0.75 + rnd() * 0.5) * (0.85 + 0.3 * (1 + n / open)) * (n === 0 ? 0.5 : 1))
    let gross = 0, tax = 0, cogs = 0, sold = 0
    for (let k = 0; k < count; k++) {
      const hour = n === 0 ? 1 + Math.floor(rnd() * 3) : bar ? 19 + Math.floor(rnd() * 5) : 8 + Math.floor(rnd() * 12), when = at(n, hour, Math.floor(rnd() * 60))
      if (bar) {
        const [name, price, cost] = pick(NIC, (x) => x[3]), paid = r2(price * (1 + TAX)), lost = rnd() < 0.05
        ops_vtm_orders.push({ order_number: `S${id}${1000 - n}${100 + k}`, machine_id: id, bought_at: when, day: d, product_name: name, quantity: 1, price, paid, cogs: cost, status: lost ? "cancelled" : "shipped" })
        if (lost) continue
        const key = `${id}|${name}|${d}`, u = units.get(key) ?? { machine_no: id, product_name: name, day: d, units: 0 }
        u.units++; units.set(key, u)
        gross += paid; tax += paid - price; cogs += cost; sold++
      } else {
        const items = Array.from({ length: rnd() < 0.3 ? 2 : 1 }, () => pick(MINI, (x) => x[6]))
          .map((p) => ({ id: `h${MINI.indexOf(p)}`, name: p[0], qty: 1, paid: r2(p[2] * (1 + TAX)), cost: p[3] }))
        const total = r2(items.reduce((s, i) => s + i.paid, 0)), tx = r2(total - total / (1 + TAX))
        ops_haha_sales.push({ sale_id: `H${id}${1000 - n}${100 + k}`, machine_id: id, sold_at: when, day: d, total, tax: tx, status: "paid", items })
        gross += total; tax += tx; cogs += items.reduce((s, i) => s + i.cost, 0); sold += items.length
      }
    }
    ops_money_sales_daily.push({ machine_id: id, day: d, source: bar ? "vtm" : "haha", gross: r2(gross), tax: r2(tax), refunds: 0, orders: count, units: sold, cogs: r2(cogs), cogs_missing_units: 0, updated_at: now })
  }
  const gross = (from: string, to: string, bar: boolean) => ops_money_sales_daily.filter((s) => isBar(s.machine_id as string) === bar && (s.day as string) >= from && (s.day as string) <= to).reduce((a, s) => a + (s.gross as number), 0)
  const net = (id: string, n: number) => ops_vtm_orders.filter((o) => o.machine_id === id && o.status === "shipped" && (o.day as string) >= month(n) && (o.day as string) <= monthEnd(n)).reduce((a, o) => a + (o.price as number), 0)

  // The ledger, built from the same sales.
  const txns: Row[] = []
  const tx = (posted_on: string, description: string, amount: number, category_id: string | null, account_id = "bank", counterparty: string | null = null) => {
    if (posted_on <= t) txns.push({ id: `t${txns.length}`, account_id, posted_on, description, counterparty, amount: r2(amount), category_id, machine_id: null, personal: false, pending: false, source: account_id === "bank" ? "mercury" : "statement", receipt_id: null, notes: null, created_at: `${posted_on}T15:00:00Z` })
  }
  const receipts: Row[] = []
  for (let w = 0; w < 20; w++) {
    const end = day(-3 - w * 7), from = addDays(end, -6)
    tx(addDays(end, 2), "Mini market payout", gross(from, end, false) * 0.93, "payout_mini")
    tx(addDays(end, 2), "Card reader payout", gross(from, end, true) * 0.95, "payout_nicotine")
    const nic = w % 2 === 1, vendor = nic ? "Tobacco Wholesaler" : w % 4 === 0 ? "Warehouse Club" : "Snack Wholesaler", on = addDays(end, -1)
    const lines = nic
      ? NIC.filter((_, i) => (i + w) % 3 !== 0).map(([name, , cost]) => { const pouch = /ZYN|LUCY|VELO/.test(name), per = pouch ? 5 : 10, qty = 1 + Math.floor(rnd() * 2); return { name: `${name} ${pouch ? "roll 5ct" : "carton"}`, qty, amount: r2(cost * per * qty), type: "stock", matched_product: name, category: null, shelf_life_days: null, units_per_pack: per } })
      : MINI.filter((_, i) => (i + w / 2) % 2 === 0).map(([name, category, , cost, shelf, cs]) => ({ name: `${name} ${cs}ct`, qty: 1, amount: r2(cost * cs), type: "stock", matched_product: name, category, shelf_life_days: shelf, units_per_pack: cs }))
    const total = r2(lines.reduce((s, l) => s + l.amount, 0))
    tx(on, vendor, -total, nic ? "stock_nicotine" : "stock_mini", w % 4 === 0 ? "card" : "bank", vendor)
    receipts.push({ id: `r${w}`, storage_path: null, media_type: null, via: "upload", vendor, receipt_date: on, total, tax: 0, card_last4: "0000", category_id: nic ? "stock_nicotine" : "stock_mini", personal_amount: 0, lines, status: w === 0 ? "review" : "done", txn_id: w === 0 ? null : txns.at(-1)?.id, stock_added_at: w === 0 ? null : now, error: null, created_at: `${on}T16:00:00Z`, trip_id: null })
  }
  tx(day(-2), "Hardware store", -23.4, null); tx(day(-6), "Gas station", -38.2, "fuel"); tx(day(-19), "Gas station", -41.1, "fuel"); tx(day(-33), "Print shop", -64, "marketing")
  const statements: Row[] = []
  for (let n = -7; n <= 0; n++) {
    tx(inMonth(n, 3), "Storage unit rent", -145, "storage"); tx(inMonth(n, 5), "Business insurance", -98, "insurance"); tx(inMonth(n, 8), "Software subscription", -45, "software")
    tx(inMonth(n, 12), "Equipment loan payment", -310, "loan_payment"); tx(inMonth(n, 15), "Card payment", -600, "card_payment"); tx(inMonth(n, 25), "Owner draw", -1800, "owner_draw")
    const prev = ops_money_sales_daily.filter((s) => (s.day as string) >= month(n - 1) && (s.day as string) <= monthEnd(n - 1)).reduce((a, s) => a + (s.tax as number), 0)
    if (prev) tx(inMonth(n, 18), "State sales tax", -prev, "sales_tax")
    BARS.forEach(([id], i) => {
      const amount = r2(net(id, n - 1) * [0.15, 0.12, 0.15][i])
      if (!amount) return
      const check = 1040 + (n + 7) * 3 + i
      // Last month's statements are still to do; earlier ones were sent and paid.
      if (n === 0) return
      tx(inMonth(n, 10), `Check #${check}`, -amount, "commission")
      statements.push({ id: `vs${n}${i}`, contract_id: `k${i}`, number: `${["COPPER", "BLUE", "LANT"][i]}-${month(n - 1).slice(0, 7)}`, period_start: month(n - 1), period_end: monthEnd(n - 1), status: "locked", source: "imported", amount, check_number: String(check), message: null, snapshot: null, file_id: null, locked_at: `${inMonth(n, 9)}T15:00:00Z`, ops_contracts: { name: BARS[i][1] } })
    })
  }
  // Every cost but the newest few has its receipt.
  for (const x of txns) if ((x.posted_on as string) < day(-3)) x.receipt_id = "r1"
  const next = (d: number) => { const x = inMonth(0, d); return x >= t ? x : inMonth(1, d) }
  const bill = (id: string, name: string, kind: string, amount: number | null, next_due: string, account_id: string | null = "bank", autopay = true) =>
    ({ id, name, kind, amount, amount_is_estimate: amount === null, next_due, repeat: "monthly", account_id, autopay, remind_days: [7, 3, 0], active: true, notes: null })

  // Machines: how full each one is now.
  const ops_vtm_aisles = BARS.flatMap(([id], b) => NIC.map(([name, price], i) => {
    const max = i < 5 ? 10 : 12, stock = (i + b) % 7 === 3 ? 0 : (i + b) % 5 === 1 ? 2 : max - ((i * 3 + b * 2) % 6)
    return { machine_no: id, aisle_no: i + 1, product_name: name, image_url: null, current_stock: stock, max_stock: max, alert_threshold: 3, price, faulted: false, updated_at: now }
  }))
  const trip = (i: number, back: number, member_id: string, kind: string, hours: number, miles: number, notes: string, ids: string[], paid = back > 14) =>
    ({ id: `tr${i}`, trip_date: day(-back), hours, miles, owed: member_id === "u1" ? 0 : r2(hours * 20 + miles * 0.7), notes, raw_note: null, source: "form", paid_at: member_id !== "u1" && paid ? at(-back + 5) : null, archived_at: null, member_id, created_at: at(-back, 18), kind, machine_ids: ids })
  const trips = [
    trip(0, 1, "u2", "mini_market", 2.5, 24, "Filled drinks and snacks. Wiped the shelves.", ["m1", "m2"]), trip(1, 3, "u1", "nicotine_tobacco", 2, 18, "Topped up cigarettes and pouches.", ["m4", "m5"]),
    trip(2, 5, "u1", "shopping", 1.5, 22, "Warehouse Club", []), trip(3, 7, "u3", "mini_market", 1.5, 14, "Moved the slow snacks to eye level.", ["m3"]),
    trip(4, 9, "u2", "mini_market", 2.5, 24, "Full restock.", ["m1", "m2"]), trip(5, 11, "u1", "nicotine_tobacco", 2.5, 27, "All three bars.", ["m4", "m5", "m6"]),
    trip(6, 16, "u3", "mini_market", 1.5, 14, "Full restock.", ["m3"]), trip(7, 18, "u2", "mini_market", 2.5, 24, "Full restock.", ["m1", "m2"]), trip(8, 21, "u1", "nicotine_tobacco", 2, 27, "All three bars.", ["m4", "m5", "m6"]),
    trip(9, 27, "u2", "mini_market", 3, 31, "Full restock.", ["m1", "m2", "m3"]), trip(10, 33, "u1", "nicotine_tobacco", 2, 27, "All three bars.", ["m4", "m5", "m6"]),
  ]
  const request = (i: number, kind: string, status: string, back: number, m: string, x: Row) => ({
    id: `q${i}`, created_at: at(-back, 14), kind, status, category: null, product: null, issue: null, reason: null, details: null, order_date: null, order_time: null, amount_cents: null, card_last4: null, email: null,
    status_changed_at: status === "new" ? null : at(-back + 1), machine_id: m, ...x,
  })
  const count = (vertical: string, item: string, name: string, qty: number, i: number) => ({ id: `v${vertical[0]}${i}`, vertical, item, name, kind: "count", qty, on_date: day(-6), created_at: at(-6, 10), reason: null, note: null })
  const entry = (i: number, a: string, kind: string, body: string, on: string, remind_on: string | null = null) => ({ id: `e${i}`, account_id: a, kind, body, entry_on: on, trip_id: null, photo_paths: [], remind_on, done_at: null, created_at: at(-i, 11) })

  // What today's sample screenshot changed.
  const update = (i: number, x: Row) => ({ id: `mu${i}`, account_id: "card", statement_id: "msnew", txn_id: null, bill_id: null, before: null, after: null, amount: null, needs: false, checked_at: null, created_at: at(0, 9), ...x })
  const charge = txns.find((x) => x.account_id === "card")
  const updates: Row[] = [
    update(0, { kind: "balance", title: "Balance", note: "From the screenshot. Adds up with the lines", before: "$610.20", after: "$842.15", amount: 842.15 }),
    update(1, { kind: "bill", bill_id: "b7", title: "Payment due", note: "The amount went up. The due date is the same", before: "$610.20", after: "$842.15", amount: 842.15 }),
    ...(charge ? [update(2, { kind: "line", txn_id: charge.id, title: String(charge.description), note: "Inventory: mini market. Receipt matched", amount: charge.amount })] : []),
    update(3, { kind: "ask", account_id: "promo", statement_id: null, title: "Zero Rate Card balance and due date", note: "The file shows 3 lines, but no balance or due date", needs: true }),
  ]

  return {
    ops_members: [["u1", "Owner", "owner"], ["u2", "Alex", "restocker"], ["u3", "Jamie", "restocker"]].map(([id, display_name, role]) => ({ id, display_name, role, email: `${display_name.toLowerCase()}@example.com`, is_paid: true, active: true })),
    machines: all.map(([id, venue]) => ({ id, venue, city: "Atlanta", status: "active", vertical: isBar(id) ? "nicotine_tobacco" : "mini_market", machine_type: isBar(id) ? "Tower" : "Smart fridge", haha_market_id: isBar(id) ? null : id })),
    ops_products, ops_haha_sales, ops_vtm_orders, ops_money_sales_daily, ops_vtm_units_daily: [...units.values()], ops_money_txns: txns, ops_money_receipts: receipts, ops_venue_statements: statements, ops_vtm_aisles,
    ops_vtm_machines: BARS.map(([id, name]) => ({ machine_no: id, machine_id: id, name, status: "online", last_seen: now, expires_on: day(240), updated_at: now })),
    ops_vtm_stock_log: BARS.flatMap(([id]) => NIC.map(([name]) => ({ machine_no: id, product_key: name.toLowerCase().replace(/[^a-z0-9]+/g, ""), product_name: name, prev_at: "1970-01-01T00:00:00+00:00", at: at(-60), net: 0, returned: true }))),
    ops_money_categories: ([["payout_mini", "Sales payout: mini market", "income"], ["payout_nicotine", "Sales payout: nicotine & tobacco", "income"], ["income_other", "Other income", "income"], ["stock_mini", "Inventory: mini market", "cogs"], ["stock_nicotine", "Inventory: nicotine & tobacco", "cogs"],
      ["labor", "Labor: restock", "expense"], ["fuel", "Vehicle fuel", "expense"], ["storage", "Storage unit", "expense"], ["software", "Software", "expense"], ["insurance", "Insurance", "expense"], ["supplies", "Supplies", "expense"], ["marketing", "Marketing & signage", "expense"], ["expense_other", "Other expense", "expense"],
      ["commission", "Venue commission", "commission"], ["sales_tax", "Sales tax paid", "tax"], ["loan_payment", "Loan payment", "loan"], ["card_payment", "Card payment (transfer)", "transfer"], ["equipment", "Equipment", "equipment"], ["owner_draw", "Owner draw / personal", "owner"]]).map(([id, label, kind], sort) => ({ id, label, kind, sort })),
    ops_money_accounts: [
      { id: "bank", name: "Business Checking", kind: "bank", feed: "mercury", last4: "0000" },
      { id: "card", name: "Rewards Card", kind: "card", feed: "statement", last4: "0000", credit_limit: 10000, rate_note: "Paid in full", statement_day: 20 },
      { id: "promo", name: "Zero Rate Card", kind: "card", feed: "statement", last4: "0000", credit_limit: 12000, rate_note: "0% for now", ends_on: day(300), statement_day: 12 },
      { id: "loan", name: "Equipment Loan", kind: "loan", feed: "manual", original_amount: 12000 },
    ].map((a, sort) => ({ last4: null, credit_limit: null, original_amount: null, rate_note: null, payoff_note: null, ends_on: null, statement_day: null, is_personal: false, active: true, sort, ...a })),
    ops_money_balances: ([["bank", 14860.42], ["card", 842.15], ["promo", 3150], ["loan", 6820]] as [string, number][]).map(([account_id, balance]) => ({ account_id, as_of: t, balance, source: account_id === "bank" ? "mercury" : account_id === "card" ? "statement" : "manual", updated_at: now })),
    ops_money_bills: [
      bill("b1", "Storage unit", "rent", 145, next(3)), bill("b2", "Insurance", "insurance", 98, next(5)), bill("b3", "Software", "software", 45, next(8)), bill("b4", "Equipment loan", "loan", 310, next(12)),
      bill("b5", "Sales tax", "tax", null, next(20), null, false), bill("b6", "Venue commissions", "commission", r2(BARS.reduce((s, [id], i) => s + net(id, -1) * [0.15, 0.12, 0.15][i], 0)), next(10), null, false), bill("b7", "Rewards Card statement", "card", 842.15, next(15)),
    ],
    ops_money_bill_payments: [["b1", 3, 145], ["b2", 5, 98], ["b3", 8, 45]].map(([bill_id, d, amount], i) => ({ id: `bp${i}`, bill_id, due_on: inMonth(-1, d as number), paid_on: inMonth(-1, d as number), amount, created_at: `${inMonth(-1, d as number)}T15:00:00Z` })),
    ops_money_machine_terms: all.map(([id], i) => ({ machine_id: id, commission: isBar(id) ? "pct_net_sales" : "none", pct: isBar(id) ? [0.15, 0.12, 0.15][i - 3] : 0, monthly_min: 0, processing_pct: isBar(id) ? 0.035 : 0.06, per_order_fee: 0.05, monthly_fee: 10, equipment_cost: 3500, notes: null })),
    ops_money_settings: [{ id: true, free_cash_floor: 2500, sales_tax_rate: TAX, remind_to: "owner@example.com", checks: { investors: { pool: 0.2, after: 0.05, limit: 12000, start: inMonth(0, 1), signed_on: null, people: [{ id: "a", name: "Morgan", put_in: 4000 }, { id: "b", name: "Riley", put_in: 4000, pay_by: "ACH", w9: true }], costs: ["b1"], checklist: [{ id: "sign", text: "Everyone signs", done: false }, { id: "pay", text: "Ask how each wants to be paid", done: true }], reports: {} }, fixed_monthly: 700, shopping: { day: 5 }, digest: { week: t, at: now, findings: [{ title: "Friday and Saturday carry the bars", body: "Restock the bars on Thursday so nothing sells out over the weekend.", link: null }, { title: "Harbor Gym is running low", body: "It has gone a week without a restock and most drinks are close to empty.", link: null }] } } }],
    ops_money_months: [{ month: month(-2), snapshot: {}, notes: null }, { month: month(-3), snapshot: {}, notes: null }],
    ops_money_statements: ["card", "promo"].flatMap((account_id, a) => [0, 1, 2].filter((n) => inMonth(-n, 19) < t).map((n) => ({ id: `ms${a}${n}`, account_id, storage_path: "", period_start: inMonth(-n - 1, 20), period_end: inMonth(-n, 19), closing_balance: 700 + n * 60 + a * 2500, status: "done", lines: [], added: 6, skipped: 0, error: null, created_at: `${inMonth(-n, 21)}T15:00:00Z`, kind: "statement", file_name: `${account_id === "card" ? "rewards" : "zero rate"} statement ${inMonth(-n, 19).slice(5).replace("-", ".")}.pdf`, as_of: inMonth(-n, 19), payment_due: inMonth(-n + 1, 15), minimum_due: 40 }))).concat([{ id: "msnew", account_id: "card", storage_path: "", period_start: "", period_end: "", closing_balance: 842.15, status: "done", lines: [], added: 2, skipped: 4, error: null, created_at: at(0, 9), kind: "screen", file_name: "rewards | today.png", as_of: t, payment_due: next(15), minimum_due: 40 }]),
    ops_money_updates: updates,
    ops_storage_moves: [...MINI.map(([name, , , , , cs], i) => count("mini_market", `p${i}`, name, i % 4 === 1 ? 6 : cs, i)), ...NIC.map(([name], i) => count("nicotine_tobacco", name, name, i % 4 === 2 ? 4 : 20 + i, i))],
    ops_stock_items: MINI.map(([, , , , , cs], i) => ({ id: `s${i}`, product_id: `p${i}`, qty: 1, units: cs, expires_on: day([9, 160, 240, 210, 26, 300, 48, 12, 190, 170, 200, 230][i]), expiry_is_estimate: i % 3 === 0, location: "storage", machine_id: null, purchased_on: day(-20 - i), removed_at: null })),
    ops_trips: trips.map((x) => ({ ...x, machine_ids: undefined })),
    ops_trip_machines: trips.flatMap((x) => x.machine_ids.map((machine_id, i) => ({ trip_id: x.id, machine_id, note: x.id === "tr0" && i === 0 ? "Cola sold out first again. Bring an extra case." : null }))),
    ops_machine_notices: [{ id: "n1", machine_id: "m1", body: "Bring an extra case of cola next time.", product_ids: ["p0"], trip_id: "tr0", created_at: at(-1, 18), created_by: "u2", cleared_at: null }],
    ops_accounts: all.map(([id, name], i) => ({ id: `a${i}`, name, contact_name: CONTACT[i], contact_info: `404-555-01${10 + i}`, pinned_note: i === 0 ? "Check in at the front desk." : null, machine: id })),
    ops_account_entries: [entry(1, "a0", "note", "Building manager asked for more sparkling water.", day(-4)), entry(2, "a3", "key_date", "Agreement renews", day(75)), entry(3, "a3", "reminder", "Ask about a second machine", day(-8), day(2)), entry(4, "a4", "note", "Bar manager likes the new pouch flavors.", day(-12))],
    ops_contracts: BARS.map(([, name], i) => ({ id: `k${i}`, name, code: ["COPPER", "BLUE", "LANT"][i], pay_to: name, deal_note: null, key_terms: [{ k: "Term", v: "12 months, renews yearly" }, { k: "Paid", v: "Monthly, by the 10th" }], flags: [], sites: {}, list_required: false, layout: null, bill_id: null, account_id: `a${i + 3}` })),
    customer_requests: [
      request(0, "product", "new", 0, "m1", { category: "drink", product: "Vanilla protein shake" }), request(1, "product", "new", 2, "m1", { category: "drink", product: "Vanilla protein shake" }), request(2, "product", "ordered", 6, "m3", { category: "snack", product: "Beef jerky" }),
      request(3, "refund", "new", 1, "m2", { reason: "Item didn't drop", details: "The door closed before I could grab it.", order_date: day(-1), order_time: "12:30", amount_cents: 272, card_last4: "0000", email: "customer@example.com" }), request(4, "issue", "fixed", 9, "m2", { issue: "Door stuck", details: "Needs a hard pull." }),
    ],
    ops_notifications: ([["request", "New refund request", "Westview Lofts", "/requests", -1], ["trip", "New trip: Alex, Northside Offices and Westview Lofts", "2.5 h · 24 mi", "/trips", -1], ["expiry", "Coca Cola expires in 9 days", "Storage unit", "/stock", -2]] as [string, string, string, string, number][])
      .map(([kind, title, body, link, n], i) => ({ id: `nt${i}`, kind, title, body, link, trip_id: null, created_at: at(n, 9), read_at: i ? at(n, 10) : null, dismissed_at: null })),
    ops_todos: [["Pick up new shelf labels", day(1)], ["Send Harbor Gym a one-pager", null]].map(([body, due_on], i) => ({ id: `d${i}`, body, due_on, done_at: null, created_at: at(-i) })),
  }
}

// ───────────── Answering like Supabase ─────────────

let db: Db | null = null
const DB = () => (db ??= build())
const rowsOf = (table: string) => (DB()[table] ??= [])

/** Rows from other tables that a query asks for alongside its own. */
function joined(table: string, r: Row): Row {
  const one = (tb: string, id: unknown) => rowsOf(tb).find((x) => x.id === id) ?? null
  if (table === "ops_trips") return { ...r, ops_members: one("ops_members", r.member_id), ops_trip_machines: rowsOf("ops_trip_machines").filter((x) => x.trip_id === r.id), ops_photos: [{ count: 0 }], ops_edit_log: [{ count: 0 }] }
  if (table === "ops_accounts") return { ...r, ops_account_machines: [{ machine_id: r.machine }] }
  if (table === "ops_account_entries") return { ...r, ops_accounts: one("ops_accounts", r.account_id) }
  if (table === "ops_contracts") return { ...r, ops_contract_files: [], ops_contract_accounts: [{ account_id: r.account_id, ops_accounts: { ops_account_machines: [{ machine_id: one("ops_accounts", r.account_id)?.machine }] } }] }
  if (table === "ops_venue_statements") return { ...r, ops_contracts: one("ops_contracts", r.contract_id) }
  if (table === "ops_money_bill_payments") return { ...r, ops_money_bills: one("ops_money_bills", r.bill_id) }
  if (table === "ops_stock_items") return { ...r, product: one("ops_products", r.product_id) }
  if (table === "customer_requests") return { ...r, machine: one("machines", r.machine_id) }
  if (table === "ops_machine_notices") return { ...r, author: one("ops_members", r.created_by ?? "u1") }
  if (table === "ops_trip_drafts") return { ...r, ops_members: one("ops_members", r.member_id) }
  return r
}

const list = (v: string) => v.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, ""))
function test(v: unknown, cond: string): boolean {
  if (cond.startsWith("not.")) return !test(v, cond.slice(4))
  const [, op, want] = /^(\w+)\.([\s\S]*)$/.exec(cond) ?? []
  const s = v === null || v === undefined ? null : String(v)
  if (op === "is") return want === "null" ? s === null : s === want
  if (s === null) return false
  if (op === "eq") return s === want
  if (op === "neq") return s !== want
  if (op === "in") return list(want).includes(s)
  if (op === "ilike") return new RegExp(`^${want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, "[\\s\\S]*")}$`, "i").test(s)
  const [a, b] = typeof v === "number" ? [v, Number(want)] : [s, want]
  return op === "gt" ? a > b : op === "gte" ? a >= b : op === "lt" ? a < b : op === "lte" ? a <= b : true
}
const NOT_FILTERS = ["select", "order", "limit", "offset", "on_conflict", "columns"]
function matches(r: Row, q: URLSearchParams) {
  for (const [k, cond] of q) {
    if (NOT_FILTERS.includes(k)) continue
    const [a, b] = k.split(".")
    if (b ? !((r[a] as Row[]) ?? []).some((x) => test(x[b], cond)) : !test(r[k], cond)) return false
  }
  return true
}
function sorted(rows: Row[], order: string | null) {
  if (!order) return rows
  const by = order.split(",").map((x) => x.split("."))
  return [...rows].sort((x, y) => {
    for (const [k, dir] of by) {
      const a = x[k] as string, b = y[k] as string
      if (a === b) continue
      if (a == null || b == null) return a == null ? 1 : -1
      return (a < b ? -1 : 1) * (dir === "desc" ? -1 : 1)
    }
    return 0
  })
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })
const off = (what: string) => json({ error: `${what} is off in showcase mode.`, message: `${what} is off in showcase mode.` }, 400)

async function table(name: string, q: URLSearchParams, req: Request): Promise<Response> {
  const single = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object")
  const send = (rows: Row[], total = rows.length, from = 0) => {
    if (req.method === "HEAD") return new Response(null, { headers: { "content-range": `0-0/${total}` } })
    if (single) return rows[0] ? json(rows[0]) : json({ code: "PGRST116", message: "No rows", details: "The result contains 0 rows", hint: null }, 406)
    return json(rows, 200, { "content-range": rows.length ? `${from}-${from + rows.length - 1}/${total}` : `*/${total}` })
  }
  const found = () => rowsOf(name).filter((r) => matches(joined(name, r), q))
  if (req.method === "GET" || req.method === "HEAD") {
    const rows = sorted(rowsOf(name).map((r) => joined(name, r)).filter((r) => matches(r, q)), q.get("order"))
    // A filter on a joined table narrows the joined rows as well.
    for (const [k, cond] of q) { const [a, b] = k.split("."); if (b) for (const r of rows) r[a] = (r[a] as Row[]).filter((x) => test(x[b], cond)) }
    const from = Number(q.get("offset") ?? 0)
    // The real API stops at 1,000 rows too.
    return send(rows.slice(from, from + Math.min(1000, Number(q.get("limit") ?? 1000))), rows.length, from)
  }
  if (req.method === "DELETE") {
    const gone = new Set(found())
    DB()[name] = rowsOf(name).filter((r) => !gone.has(r))
    return send([...gone])
  }
  const body = await req.json() as Row | Row[]
  if (req.method === "PATCH") return send(found().map((r) => joined(name, Object.assign(r, body))))
  const keys = (q.get("on_conflict") ?? "").split(",").filter(Boolean)
  const out = [body].flat().map((x) => {
    const old = keys.length ? rowsOf(name).find((r) => keys.every((k) => String(r[k]) === String(x[k]))) : undefined
    if (old) return Object.assign(old, x)
    const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...x }
    rowsOf(name).push(row)
    return row
  })
  return send(out.map((r) => joined(name, r)))
}

const lastTrip = (machine_id: string) => rowsOf("ops_trips").filter((x) => rowsOf("ops_trip_machines").some((m) => m.trip_id === x.id && m.machine_id === machine_id)).sort((a, b) => String(b.trip_date).localeCompare(String(a.trip_date)))[0]

function rpc(name: string) {
  const machines = rowsOf("machines").map((m) => ({ machine_id: m.id as string, last: lastTrip(m.id as string) }))
  if (name === "ops_last_restocks") return json(machines.map((m) => ({ machine_id: m.machine_id, last_restock_on: m.last?.trip_date ?? null })))
  if (name === "ops_last_machine_notes") return json(machines.filter((m) => m.last).map((m) => ({
    machine_id: m.machine_id, trip_id: m.last.id, trip_date: m.last.trip_date, author: rowsOf("ops_members").find((x) => x.id === m.last.member_id)?.display_name ?? null,
    note: rowsOf("ops_trip_machines").find((x) => x.trip_id === m.last.id && x.machine_id === m.machine_id)?.note ?? null,
  })))
  return json([])
}

/** Units of each mini market product sold at a machine from a day on. */
function soldSince(machine_id: string, from: string) {
  const by = new Map<string, number>()
  for (const s of rowsOf("ops_haha_sales")) if (s.machine_id === machine_id && (s.day as string) >= from) for (const i of s.items as { id: string; qty: number }[]) by.set(i.id, (by.get(i.id) ?? 0) + i.qty)
  return by
}

type AiLine = { where: string; item: string; name: string; qty: number; max: number; stored: number | null }
function fn(name: string, b: Row): Response {
  const prods = rowsOf("ops_products") as { id: string; name: string; category: string; haha_product_id: string }[]
  if (name === "haha-par") return json({ machines: Object.fromEntries((b.machine_ids as string[]).map((id) => {
    const last_restock = String(lastTrip(id)?.trip_date ?? addDays(today(), -7)), cycle_days = 8, now = soldSince(id, last_restock), month = soldSince(id, addDays(today(), -28))
    return [id, { last_restock, cycles: 3, cycle_days, items: prods.map((p) => { const rate = r2((month.get(p.haha_product_id) ?? 0) / 28), c = Math.round(rate * cycle_days); return { product_id: p.id, haha_product_id: p.haha_product_id, name: p.name, category: p.category, in_layout: true, sold: now.get(p.haha_product_id) ?? 0, recent: [c, c + 1, Math.max(0, c - 1)], rate } }) }]
  })) })
  if (name === "haha-sales") return json({ machines: Object.fromEntries((b.windows as { machine_id: string; since: string }[]).map(({ machine_id, since }) => {
    const sold = soldSince(machine_id, since.slice(0, 10)), items = prods.map((p) => ({ product_id: p.id, name: p.name, category: p.category, qty: sold.get(p.haha_product_id) ?? 0 })).filter((x) => x.qty > 0).sort((x, y) => y.qty - x.qty)
    return [machine_id, { total: items.reduce((s, x) => s + x.qty, 0), items }]
  })) })
  if (name === "money-sync") return json({ mercury: { added: 0 }, haha: {}, vtm: { orders_saved: 0 } })
  if (name === "ops-ai" && b.mode === "review") return json({ findings: [
    { title: "Friday and Saturday carry the bars", body: "Most bar sales land on two nights. Restock on Thursday so nothing sells out over the weekend.", link: null },
    { title: "Energy drinks earn the most per slot", body: "They sell almost as fast as cola at a higher price. Give them one more lane.", link: null },
  ] })
  if (name === "ops-ai" && b.mode === "list") {
    const changes = ((b.lines ?? []) as AiLine[]).filter((l) => l.max >= l.qty + 2 && (l.stored === null || l.stored >= l.qty + 2)).slice(0, 2).map((l) => ({ where: l.where, item: l.item, was: l.qty, qty: l.qty + 2, max: l.max, stored: l.stored, why: "Sold faster than usual the last two weeks." }))
    return json({ summary: "Two sellers get a little extra before the weekend.", notes: [], changes, adds: [], made_at: new Date().toISOString(), for_day: b.for_day, saved: false })
  }
  if (name === "ops-ai" && b.mode === "assist") return json({ reply: "You're looking at sample data, so there's nothing for me to fix here. On the real app, tell me what's wrong and I'll line up the change for you to approve.", proposed: [], changes: [], skipped: [] })
  return off("This")
}

/** Answers one Supabase call from the sample rows. */
export async function answer(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const [, area, name] = /\/(rest\/v1\/rpc|rest\/v1|functions\/v1|storage\/v1)\/([\w-]+)/.exec(url.pathname) ?? []
  if (area === "rest/v1/rpc") return rpc(name)
  if (area === "rest/v1") return table(name, url.searchParams, req)
  if (area === "functions/v1") return fn(name, req.method === "POST" ? await req.json() as Row : {})
  return off("Files")
}
