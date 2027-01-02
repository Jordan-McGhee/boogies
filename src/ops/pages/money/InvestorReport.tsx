// One month's investor report: check it, save the PDF, then mark it sent. Sent reports are frozen.
import { useId, useState } from "react"
import { createPortal } from "react-dom"
import { useSearchParams } from "react-router-dom"
import { Printer, Send, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import mascot from "@/ops/assets/gold-mascot.webp"
import "@/ops/pages/accounts/statement.css"
import { longDate, shortDate, today } from "@/ops/lib/format"
import { buildReport, readInvestors, reportDue, saveInvestors, type Report } from "@/ops/lib/investors"
import { addMonths, monthEnd, monthLabel, monthShort, monthStart, usd } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { FilterMenu } from "@/ops/components/Filters"
import { TextLink } from "@/ops/components/TextLink"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Spinner } from "@/ops/ui/spinner"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/ops/ui/table"

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`
const COLS = [["gross", "Sales"], ["tax", "Sales tax"], ["cogs", "Product cost"], ["cardFees", "Card fees"], ["venue", "Venue share"], ["software", "Software"], ["payment", "Machine payment"], ["profit", "Profit"]] as const

export default function InvestorReport() {
  const { d, reload } = useMoney()
  const [q, setQ] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const x = readInvestors(d.settings)
  if (!x) return <p className="text-sm text-muted-foreground">The investor terms aren't saved yet. See <TextLink to="/money/investors">Investors</TextLink>.</p>
  const last = addMonths(monthStart(today()), -1)
  // One practice month before the first that counts, and no further back than the sales this page loads.
  const from = [addMonths(x.start, -1), addMonths(last, -2)].sort()[1]
  const months = [...new Set([...Array.from({ length: 4 }, (_, i) => addMonths(last, -i)).filter((m) => m >= from), ...Object.keys(x.reports)])].sort().reverse()
  const asked = `${q.get("month") ?? ""}-01`
  const month = months.includes(asked) ? asked : months[0] ?? last
  const sent = x.reports[month]
  const r: Report = sent ?? buildReport(d, x, month)
  const limit = sent?.limit ?? x.limit
  const practice = month < x.start
  const paid = sent && Object.keys(sent.paid).length > 0
  const stuck = practice ? `The first report that counts is ${monthLabel(x.start)}` : !x.signed_on ? "Add the signing date on Investors first" : null
  const run = async (f: Parameters<typeof saveInvestors>[0], said: string) => {
    setBusy(true)
    try { await saveInvestors(f); await reload(); toast.success(said) }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) }) }
    finally { setBusy(false) }
  }
  const print = () => {
    const was = document.title
    document.title = `Boogie's ${monthLabel(month)} investor report`
    window.addEventListener("afterprint", () => { document.title = was }, { once: true })
    window.print()
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-2xl font-bold uppercase">{monthLabel(month)} report</h2>
          <p className="text-sm text-muted-foreground">{sent ? `Sent ${shortDate(sent.sent_on)}. These numbers won't change.` : practice ? "Practice. It isn't owed and doesn't count toward anyone's total." : `Due ${shortDate(reportDue(month))}.`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilterMenu ordered label="Month" value={month} onPick={(m) => setQ({ month: m.slice(0, 7) }, { replace: true })} options={months.map((m) => [m, `${monthShort(m)} ${m.slice(0, 4)}`] as const)} />
          <Button variant="outline" onClick={print}><Printer /> Print or save PDF</Button>
          {sent
            ? <Button variant="outline" disabled={busy || paid} title={paid ? "Untick the payouts first" : undefined} onClick={() => run((s) => { const reports = { ...s.reports }; delete reports[month]; return { ...s, reports } }, "Back to a draft")}>{busy ? <Spinner /> : <Undo2 />} Not sent</Button>
            : !practice && <Button disabled={busy || !!stuck} onClick={() => run((s) => ({ ...s, reports: { ...s.reports, [month]: { ...r, sent_on: today(), limit: s.limit, paid: {} } } }), "Marked as sent")}>{busy ? <Spinner /> : <Send />} Mark as sent</Button>}
        </div>
      </div>
      {!sent && !practice && stuck && <p className="text-sm text-warning">{stuck}.</p>}

      <Card>
        <CardHeader><CardTitle>By machine</CardTitle><CardDescription>Machine payments and software are single bills, split evenly here. Card fees are worked out from the processor's rates.</CardDescription></CardHeader>
        <CardContent className="px-0 md:px-6">
          <Table>
            <TableHeader><TableRow><TableHead>Machine</TableHead>{COLS.map(([k, l]) => <TableHead key={k} className="text-right">{l}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{r.rows.map((m) => <TableRow key={m.machine_id}><TableCell className="font-medium">{m.name}</TableCell>{COLS.map(([k]) => <TableCell key={k} className={cn("text-right tabular-nums", k === "profit" && "font-semibold", k === "profit" && m.profit < 0 && "text-destructive")}>{usd(m[k])}</TableCell>)}</TableRow>)}</TableBody>
            <TableFooter><TableRow><TableCell>Total</TableCell>{COLS.map(([k]) => <TableCell key={k} className="text-right tabular-nums">{usd(r.total[k])}</TableCell>)}</TableRow></TableFooter>
          </Table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>The split</CardTitle></CardHeader>
          <CardContent className="divide-y text-sm">
            {[["Profit, all machines", r.total.profit], ["Investors' share", r.pool], ...r.shares.map((s) => [`${s.name}, ${pct(s.rate)}`, s.amount])].map(([l, v]) => <div key={l} className="flex justify-between gap-3 py-2.5 first:pt-0"><span>{l}</span><span className="font-semibold tabular-nums">{usd(v as number)}</span></div>)}
            <p className="pt-2.5 text-xs text-muted-foreground">If profit is zero or less, nobody is paid and the loss isn't carried forward.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>To date</CardTitle><CardDescription>Out of {usd(limit, false)} each, before the drop.</CardDescription></CardHeader>
          <CardContent className="divide-y text-sm">
            {r.shares.map((s) => <div key={s.id} className="flex justify-between gap-3 py-2.5 first:pt-0"><span>{s.name}</span><span className="font-semibold tabular-nums">{usd(s.before + (practice ? 0 : s.amount))}</span></div>)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Sending it</CardTitle></CardHeader>
          <CardContent>
            <ol className="list-decimal space-y-1.5 pl-4 text-sm marker:text-muted-foreground">
              <li>Check the numbers after <TextLink to={`/money/close?month=${month.slice(0, 7)}`}>month close</TextLink>.</li>
              <li>Save the PDF and email it.</li>
              <li>Mark it as sent. The numbers freeze.</li>
              <li>Tick each payout on <TextLink to="/money/investors">Investors</TextLink> once it's paid.</li>
            </ol>
          </CardContent>
        </Card>
      </div>
      <style>{"@page { size: letter; margin: 0 }"}</style>
      {createPortal(<div className="stmt-print" aria-hidden="true"><Sheet r={r} limit={limit} practice={practice} draft={!sent} /></div>, document.body)}
    </div>
  )
}

/** The letter page the investors get. */
function Sheet({ r, limit, practice, draft }: { r: Report; limit: number; practice: boolean; draft: boolean }) {
  const gold = useId()
  return (
    <div className="stmt">
      <section className="stmt-page stmt-tight">
        <div className="stmt-head"><div><svg className="stmt-word" width="190" height="46" role="img" aria-label="Boogie’s">
          <defs><linearGradient id={gold} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fefdd3" /><stop offset="0.48" stopColor="#fad458" /><stop offset="1" stopColor="#e19c13" /></linearGradient></defs>
          <text x="0" y="39" fill={`url(#${gold})`}>BOOGIE’S</text>
        </svg><div className="stmt-sub">Investor report</div></div><img src={mascot} alt="" /></div>
        <div className="stmt-body">
          <div className="stmt-top">
            <div><h1>{monthLabel(r.month)}</h1><div className="stmt-soft" style={{ marginTop: 7 }}>Nicotine &amp; tobacco machines</div></div>
            <div className="stmt-meta"><span className="stmt-soft">Period</span><b>{longDate(r.month)} to {longDate(monthEnd(r.month))}</b><span className="stmt-soft">Status</span><b>{practice ? "Practice, not owed" : draft ? "Draft" : "Final"}</b></div>
          </div>
          <div className="stmt-block"><table>
            <thead><tr><th><h2>By machine</h2></th>{r.rows.map((m) => <th key={m.machine_id}>{m.name}</th>)}<th>Total</th></tr></thead>
            <tbody>{COLS.map(([k, l]) => <tr key={k} className={k === "profit" ? "b" : undefined}><td>{k === "gross" || k === "profit" ? l : `Less ${l.toLowerCase()}`}</td>{r.rows.map((m) => <td key={m.machine_id}>{usd(m[k])}</td>)}<td>{usd(r.total[k])}</td></tr>)}</tbody>
          </table></div>
          <div className="stmt-block"><table>
            <thead><tr><th><h2>Your shares</h2></th><th>Share</th><th>This month</th><th>To date</th><th>Of</th></tr></thead>
            <tbody>{r.shares.map((s) => <tr key={s.id}><td>{s.name}</td><td>{pct(s.rate)}</td><td>{usd(s.amount)}</td><td>{usd(s.before + (practice ? 0 : s.amount))}</td><td>{usd(limit)}</td></tr>)}</tbody>
          </table><div className="stmt-total"><span>Due to investors</span><b>{usd(r.pool)}</b></div></div>
          <div className="stmt-block"><h2 className="stmt-title">Notes</h2><p className="stmt-text stmt-small">Profit is sales less sales tax, product cost, card fees, venue shares, machine software and machine payments. Nothing else is deducted. Machine payments and software are single bills, split evenly between machines here. Refunded sales are left out. If profit is zero or less there is no payout, and the loss is not carried into another month.</p></div>
          <div className="stmt-foot"><b>Thanks for backing Boogie’s</b><span>Boogie Enterprises LLC · jordan@boogies-atl.com</span></div>
        </div>
      </section>
    </div>
  )
}
