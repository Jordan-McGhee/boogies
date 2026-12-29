import { useId } from "react"
import "./statement.css"
import mascot from "@/ops/assets/gold-mascot.webp"
import { shortDate } from "@/ops/lib/format"
import type { MachineCalc, Sale, SectionId, Snapshot } from "@/ops/lib/statementMath"
import { blockedBy, dayRange, longRange, pctText } from "@/ops/lib/venue"

const usd = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const less = (v: number) => (v ? `-${usd(v)}` : usd(0))
const total = (s: Snapshot, f: (m: MachineCalc) => number) => s.machines.reduce((t, m) => t + Math.round(f(m) * 100), 0) / 100
const clock = (ts: string) => new Date(ts).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })
/** A venue paid on profit is already shown costs; one paid on sales isn't. */
const showsCosts = (s: Snapshot) => s.machines.some((m) => m.deal.commission === "pct_profit" || m.deal.commission === "pct_profit_min")
const same = <T,>(xs: T[]) => new Set(xs).size === 1

function rateText(m: MachineCalc) {
  const p = pctText(m.deal.pct)
  if (m.deal.commission === "pct_net_sales") return `${p} of sales after tax`
  if (m.deal.commission === "pct_profit") return `${p} of net profit`
  return `${p} of net profit or $${m.deal.monthly_min} a month`
}

function Calc({ s }: { s: Snapshot }) {
  const ms = s.machines, many = ms.length > 1, costs = showsCosts(s), hasMin = ms.some((m) => m.deal.commission === "pct_profit_min")
  const fee = same(ms.map((m) => `${m.processing_pct}|${m.per_order_fee}`)) ? ` (${pctText(ms[0].processing_pct)} + ${usd(ms[0].per_order_fee)} a sale)` : ""
  const samePct = same(ms.map((m) => m.deal.pct))
  type Row = [string, (m: MachineCalc) => string, string | null, boolean?]
  const money = (label: string, f: (m: MachineCalc) => number, sign = false, bold = false): Row => [label, (m) => (sign ? less(f(m)) : usd(f(m))), sign ? less(total(s, f)) : usd(total(s, f)), bold]
  const rows: Row[] = [
    ["Items sold", (m) => String(m.items), String(ms.reduce((t, m) => t + m.items, 0))],
    money("Gross sales collected", (m) => m.gross),
    money(`Less Georgia sales tax (${pctText(s.tax_rate)})`, (m) => m.tax, true),
    money("Net sales", (m) => m.net, false, true),
    ...(costs ? [money("Less product cost", (m) => m.cogs, true), money(`Less card processing${fee}`, (m) => m.fees, true), money("Net profit", (m) => m.profit, false, true)] : []),
    ...(hasMin
      ? [
          [samePct ? `${pctText(ms[0].deal.pct)} of net profit` : "Percent of net profit", (m: MachineCalc) => usd(m.share), null] as Row,
          [many ? "Monthly minimum" : `Monthly minimum (${ms[0].days < ms[0].monthDays ? `$${ms[0].deal.monthly_min} × ${ms[0].days} of ${ms[0].monthDays} days` : "full month"})`, (m: MachineCalc) => (m.deal.commission === "pct_profit_min" ? usd(m.minimum) : "None"), null] as Row,
        ]
      : [["Commission rate", (m: MachineCalc) => pctText(m.deal.pct), null] as Row]),
    ...(many || s.corrections.length ? [money(hasMin ? "Commission: the greater of the two" : "Commission", (m) => m.due, false, true)] : []),
  ]
  const allMin = !many && hasMin && ms[0].minimum > ms[0].share && !s.corrections.length
  return (
    <div className="stmt-block stmt-wide">
      <table>
        <thead><tr><th><h2>How it’s worked out</h2></th>{many ? <>{ms.map((m) => <th key={m.machine_id}>{m.label}</th>)}<th>Total</th></> : <th>Amount</th>}</tr></thead>
        <tbody>
          {rows.map(([label, f, all, bold]) => <tr key={label} className={bold ? "b" : undefined}><td>{label}</td>{ms.map((m) => <td key={m.machine_id}>{f(m)}</td>)}{many && <td>{all ?? ""}</td>}</tr>)}
          {s.corrections.map((k) => <tr key={k.statement_id}><td colSpan={many ? ms.length + 1 : 1}>{k.label}</td><td>{usd(k.amount)}</td></tr>)}
        </tbody>
      </table>
      <div className="stmt-total"><span>{allMin ? "Commission due: the minimum" : "Commission due"}</span><b>{usd(s.due)}</b></div>
    </div>
  )
}

function Cats({ s }: { s: Snapshot }) {
  const many = s.machines.length > 1, split = s.cats.every((x) => x.commission !== null)
  const add = (f: (c: Snapshot["cats"][number]) => number) => s.cats.reduce((t, x) => t + Math.round(f(x) * 100), 0) / 100
  if (!s.cats.length) return null
  return (
    <div className="stmt-block stmt-wide">
      <table>
        <thead><tr><th><h2>By category</h2></th><th>Items</th>{many && s.machines.map((m) => <th key={m.machine_id}>{m.label}</th>)}<th>Net sales</th>{split && <th>Commission</th>}</tr></thead>
        <tbody>
          {s.cats.map((x) => <tr key={x.label}><td>{x.label}</td><td>{x.items}</td>{many && x.byMachine.map((v, i) => <td key={i}>{usd(v)}</td>)}<td>{usd(x.net)}</td>{split && <td>{usd(x.commission!)}</td>}</tr>)}
          <tr className="b"><td>Total</td><td>{s.cats.reduce((t, x) => t + x.items, 0)}</td>{many && s.machines.map((m, i) => <td key={m.machine_id}>{usd(add((x) => x.byMachine[i]))}</td>)}<td>{usd(add((x) => x.net))}</td>{split && <td>{usd(add((x) => x.commission!))}</td>}</tr>
        </tbody>
      </table>
    </div>
  )
}

function notes(s: Snapshot, list: boolean): string {
  const ms = s.machines, out: string[] = [], kinds = new Set(ms.map((m) => m.deal.commission))
  const one = same(ms.map((m) => rateText(m)))
  if (!one) out.push(`Commission: ${ms.map((m) => `${m.label}, ${rateText(m)}`).join("; ")}.`)
  else if (kinds.has("pct_net_sales")) out.push(`Commission is ${pctText(ms[0].deal.pct)} of net sales, which excludes Georgia sales tax.`)
  else if (kinds.has("pct_profit_min")) out.push(`Commission is the greater of ${pctText(ms[0].deal.pct)} of net profit or a $${ms[0].deal.monthly_min} monthly minimum${ms.length > 1 ? ", worked out for each machine" : ""}.`)
  else out.push(`Commission is ${pctText(ms[0].deal.pct)} of net profit${ms.length > 1 ? ", worked out for each machine" : ""}.`)
  const part = ms.filter((m) => m.deal.commission === "pct_profit_min" && m.days < m.monthDays)
  if (part.length) out.push(`The minimum is prorated from the day each machine opened: ${part.map((m) => `${ms.length > 1 ? `${m.label} ` : ""}${shortDate(m.from)}, ${m.days} of ${m.monthDays} days`).join("; ")}.`)
  if (showsCosts(s)) out.push("Net profit is net sales less product cost and card processing. No other cost is deducted.")
  if (s.corrections.length) out.push("Sales refunded after an earlier statement are taken off this one.")
  if (s.tests) out.push("Test sales at installation are excluded.")
  out.push("Refunded sales are excluded. Sales tax is collected for the Georgia Department of Revenue and paid by Boogie’s; it is not revenue.")
  out.push(list ? "The sale-by-sale list is attached." : "Sale-by-sale detail behind every figure is available on request.")
  return out.join(" ")
}

const PER_PAGE = 32
/** Rows for the sale list pages: machine headings, sales and totals, cut into pages. */
function listPages(s: Snapshot) {
  type Row = { type: "machine"; label: string } | { type: "sale"; sale: Sale } | { type: "total"; label: string; sales: Sale[] }
  const rows: Row[] = [], many = s.machines.length > 1
  for (const m of s.machines) {
    const sales = s.sales.filter((x) => x.machine_id === m.machine_id)
    if (many) rows.push({ type: "machine", label: m.label })
    rows.push(...sales.map((sale) => ({ type: "sale" as const, sale })), { type: "total", label: many ? `${m.label} total` : "Total", sales })
  }
  if (many) rows.push({ type: "total", label: "All machines", sales: s.sales })
  const pages: Row[][] = []
  for (let i = 0; i < rows.length;) {
    let end = Math.min(rows.length, i + PER_PAGE)
    if (end < rows.length && rows[end - 1].type === "machine") end--   // a heading never sits alone at the foot of a page
    pages.push(rows.slice(i, end)); i = end
  }
  return pages
}

function ListPages({ s, status }: { s: Snapshot; status: string }) {
  const pages = listPages(s), costs = showsCosts(s), add = (xs: Sale[], f: (x: Sale) => number) => usd(xs.reduce((t, x) => t + Math.round(f(x) * 100), 0) / 100)
  const span = costs ? 7 : 5
  return pages.map((rows, i) => (
    <section key={i} className="stmt-page">
      <div className="stmt-strip"><b>Boogie’s</b><span>{s.number}{status} · Sales page {i + 1} of {pages.length}</span></div>
      <div className="stmt-body">
        <div><h1 style={{ fontSize: 30 }}>Every sale: {s.venue}</h1><div className="stmt-soft" style={{ marginTop: 4 }}>{longRange(s.period_start, s.period_end)}</div></div>
        <table className="stmt-list">
          <thead><tr><th>Date and time</th><th style={{ textAlign: "left" }}>Product</th><th>Price</th><th>Sales tax</th><th>Paid</th>{costs && <><th>Product cost</th><th>Card fee</th></>}</tr></thead>
          <tbody>
            {rows.map((r, k) => r.type === "machine" ? <tr key={k} className="b"><td colSpan={span}>{r.label}</td></tr>
              : r.type === "sale" ? <tr key={r.sale.n}><td>{shortDate(r.sale.day)}, {clock(r.sale.at)}</td><td className="p">{r.sale.product}{r.sale.qty > 1 ? ` × ${r.sale.qty}` : ""}</td><td>{usd(r.sale.price)}</td><td>{usd(r.sale.tax)}</td><td>{usd(r.sale.paid)}</td>{costs && <><td>{usd(r.sale.cost)}</td><td>{usd(r.sale.fee)}</td></>}</tr>
              : <tr key={k} className="b"><td>{r.label}</td><td className="p">{r.sales.length} {r.sales.length === 1 ? "sale" : "sales"}</td><td>{add(r.sales, (x) => x.price)}</td><td>{add(r.sales, (x) => x.tax)}</td><td>{add(r.sales, (x) => x.paid)}</td>{costs && <><td>{add(r.sales, (x) => x.cost)}</td><td>{add(r.sales, (x) => x.fee)}</td></>}</tr>)}
          </tbody>
        </table>
        {i === pages.length - 1 && <p className="stmt-small" style={{ margin: 0 }}>{costs ? "Card fees are rounded to the cent on each line so every column adds up to the statement. " : ""}Refunded and test sales are left out.</p>}
      </div>
    </section>
  ))
}

/** The whole statement as it prints: page one, then a page or more of sales if that section is on. */
export function StatementSheet({ s, draft, checkNumber, message }: { s: Snapshot; draft: boolean; checkNumber: string | null; message: string | null }) {
  const on = (id: SectionId) => s.sections.includes(id) && !blockedBy(id, s)
  const list = on("list"), max = Math.max(1, ...s.weeks.map((w) => w.net)), status = draft ? " · Draft" : ""
  const many = s.machines.length > 1, gold = useId()   // the preview and the print copy are both on the page, so each needs its own gradient
  const block = (id: SectionId) => {
    if (id === "calc") return <Calc key={id} s={s} />
    if (id === "cats") return <Cats key={id} s={s} />
    if (id === "weeks") return <div key={id} className="stmt-block"><h2 className="stmt-title">Net sales by week</h2>{s.weeks.map((w) => <div key={w.from} className="stmt-bar"><span className="stmt-soft">{dayRange(w.from, w.to)}</span><i style={{ width: `${Math.max(0, (w.net / max) * 100)}%` }} /><b>{usd(w.net)}</b></div>)}</div>
    if (id === "pay") return <div key={id} className="stmt-block"><h2 className="stmt-title">Payment</h2><table><tbody>{checkNumber && <tr><td>Check number</td><td>{checkNumber}</td></tr>}<tr><td>Amount</td><td>{usd(s.due)}</td></tr><tr><td>Pay to</td><td>{s.pay_to}</td></tr></tbody></table></div>
    if (id === "trend") return <div key={id} className="stmt-block"><table><thead><tr><th><h2>Compared with</h2></th><th>{s.trend!.label}</th><th>Now</th></tr></thead><tbody>
      <tr><td>Net sales</td><td>{usd(s.trend!.net)}</td><td>{usd(total(s, (m) => m.net))}</td></tr><tr><td>Items sold</td><td>{s.trend!.items}</td><td>{s.machines.reduce((t, m) => t + m.items, 0)}</td></tr><tr className="b"><td>Commission</td><td>{usd(s.trend!.commission)}</td><td>{usd(s.commission)}</td></tr></tbody></table></div>
    if (id === "past") return <div key={id} className="stmt-block"><h2 className="stmt-title">Statements this year</h2><table><tbody>{s.past.map((x) => <tr key={x.label}><td>{x.label}</td><td>{x.check ? `Check ${x.check}` : ""}</td><td>{usd(x.amount)}</td></tr>)}<tr className="b"><td colSpan={2}>With this one</td><td>{usd(s.past.reduce((t, x) => t + Math.round(x.amount * 100), Math.round(s.due * 100)) / 100)}</td></tr></tbody></table></div>
    if (id === "visits") return <div key={id} className="stmt-block"><h2 className="stmt-title">Service this period</h2><p className="stmt-text">{s.visits.length} {s.visits.length === 1 ? "restock" : "restocks"}: {s.visits.map(shortDate).join(", ")}.</p></div>
    if (id === "message") return message?.trim() ? <div key={id} className="stmt-block stmt-wide"><h2 className="stmt-title">A note from Jordan</h2><p className="stmt-text">{message}</p></div> : null
    if (id === "notes") return <div key={id} className="stmt-block stmt-wide"><h2 className="stmt-title">Notes</h2><p className="stmt-text stmt-small">{notes(s, list)}</p></div>
    return null
  }
  return (
    <div className="stmt">
      <section className={`stmt-page${many ? " stmt-tight" : ""}`} data-first>
        <div className="stmt-head"><div><svg className="stmt-word" width="190" height="46" role="img" aria-label="Boogie’s">
              {/* An SVG gradient, because clipped background text prints with a faint box around it. */}
              <defs><linearGradient id={gold} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fefdd3" /><stop offset="0.48" stopColor="#fad458" /><stop offset="1" stopColor="#e19c13" /></linearGradient></defs>
              <text x="0" y="39" fill={`url(#${gold})`}>BOOGIE’S</text>
            </svg><div className="stmt-sub">Commission statement</div></div><img src={mascot} alt="" /></div>
        <div className="stmt-body">
          <div className="stmt-top">
            <div>
              <h1>{s.venue}</h1>
              <div style={{ marginTop: 7 }} className="stmt-soft">
                {many ? s.machines.map((m) => <div key={m.machine_id}><b style={{ fontWeight: 600 }}>{m.label}</b> · {m.model}{m.address && <> · {m.address}</>}</div>)
                  : s.machines.map((m) => <div key={m.machine_id}>{m.address && <div>{m.address}</div>}<div>{m.model}</div></div>)}
              </div>
            </div>
            <div className="stmt-meta">
              <span className="stmt-soft">Period</span><b>{longRange(s.period_start, s.period_end)}</b>
              <span className="stmt-soft">Commission</span><b>{same(s.machines.map(rateText)) ? rateText(s.machines[0]) : "See each machine"}</b>
              <span className="stmt-soft">Statement</span><b>{s.number}{status}</b>
            </div>
          </div>
          <div className="stmt-grid">{s.sections.filter(on).map(block)}</div>
          <div className="stmt-foot"><b>Thanks for partnering with Boogie’s</b><span>Boogie Enterprises LLC · jordan@boogies-atl.com</span></div>
        </div>
      </section>
      {list && <ListPages s={s} status={status} />}
    </div>
  )
}
