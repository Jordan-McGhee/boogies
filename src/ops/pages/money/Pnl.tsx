import { useState } from "react"
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Lock, LockOpen, Settings2 } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { supabase } from "@/ops/lib/supabase"
import { daysBetween, shortDate, today } from "@/ops/lib/format"
import { useData, type Machine } from "@/ops/lib/api"
import { addMonths, catKind, closeMonth, closedMonths, expensesBetween, loadHistory, machinePnl, machinePnlRange, monthEnd, monthLabel, monthShort, monthStart, reopenMonth, usd, type MoneyData, type Receipt, type Terms, type Txn } from "@/ops/lib/money"
import { TextLink } from "@/ops/components/TextLink"
import { Badge } from "@/ops/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ops/ui/collapsible"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/ops/ui/table"
import { selectCls, useMoney } from "@/ops/lib/moneyUi"

const pill = (on: boolean) => cn("flex h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 font-heading text-[12px] font-semibold uppercase tracking-wider",
  on ? "border-transparent bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")

export default function Pnl() {
  const { d: base, reload } = useMoney()
  const t = today()
  const cur = monthStart(t)
  // Money loads the last few months; the P&L reads every sales day and ledger line so any month, or all time, works.
  const hist = useData(loadHistory)
  const d = hist.data ? { ...base, sales: hist.data.sales, txns: hist.data.txns } : base
  const firstSale = d.sales.filter((s) => s.gross > 1).reduce((a, s) => (s.day < a ? s.day : a), cur)
  const allMonths: string[] = []
  for (let m = cur; m >= monthStart(firstSale); m = addMonths(m, -1)) allMonths.push(m)
  const [month, setMonth] = useState(cur)
  const all = month === "all"
  const [vert, setVert] = useState("all")
  const [terms, setTerms] = useState(false)
  const [busy, setBusy] = useState(false)
  const closed = useData(closedMonths)
  const isCurrent = month === cur
  // All time starts at the earliest of the first sale and the first ledger line, so setup costs count too (Jordan, 12-27).
  const firstLine = d.txns.reduce((a, x) => (x.posted_on < a ? x.posted_on : a), cur)
  const from = all ? [allMonths[allMonths.length - 1], monthStart(firstLine)].sort()[0] : month
  const to = all || isCurrent ? t : monthEnd(month)
  const isClosed = !all && (closed.data?.has(month) ?? false)
  const machines = d.machines.filter((m) => vert === "all" || m.kind === vert)
  const rows = all ? machinePnlRange(machines, d.sales, d.terms, allMonths, t, d.settings.sales_tax_rate) : machinePnl(machines, d.sales, d.terms, month, to, d.settings.sales_tax_rate, !isCurrent)
  // Machines that weren't live yet in this period show greyed and stay out of every total, fees and commission included.
  const liveRows = rows.filter((r) => r.live)
  const sum = (k: "gross" | "tax" | "net" | "cogs" | "fees" | "commission" | "contrib") => liveRows.reduce((s, r) => s + r[k], 0)
  const expenses = expensesBetween(d.txns, d.cats, from, to)
  const costs = all ? allTimeCosts(d, from, t) : pnlCosts(d, month, to, isCurrent)
  const fixed = costs.total
  // Machine financing and the investor pool: not operating costs, but they leave the account every month.
  // Each one counts from the month of its first payment (a recorded one, else its next due date), never before.
  const firstPaid = useData(firstPayments)
  const startOf = (b: { id: string; next_due: string }) => [firstPaid.data?.get(b.id), b.next_due].filter(Boolean).sort()[0]!.slice(0, 7)
  const periodMonths = all ? allMonths : [month]
  const obligations = d.bills.filter((b) => b.active && b.repeat === "monthly" && (b.kind === "loan" || b.kind === "investor") && b.amount)
    .map((b) => ({ ...b, n: periodMonths.filter((m) => startOf(b) <= m.slice(0, 7)).length })).filter((b) => b.n > 0)
  const owedOut = obligations.reduce((s, b) => s + (b.amount ?? 0) * b.n, 0)
  const ranked = [...liveRows].filter((r) => r.hasSales).sort((a, b) => b.contrib - a.contrib)
  const max = Math.max(1, ...ranked.map((r) => Math.abs(r.contrib)))
  const missing = rows.reduce((s, r) => s + r.cogsMissing, 0)
  const noVtm = machines.some((m) => m.kind === "nicotine_tobacco") && !d.sales.some((s) => s.source === "vtm")
  const period = all ? `All time · ${monthShort(from)} ${from.slice(0, 4)} to today` : monthLabel(month)

  const toggleClose = async () => {
    setBusy(true)
    try {
      if (isClosed) { await reopenMonth(month); toast(`${monthLabel(month)} reopened`, { description: "Its ledger lines can be changed again. The edit log keeps the history." }) }
      else { const all = machinePnl(d.machines, d.sales, d.terms, month, to, d.settings.sales_tax_rate, true).filter((r) => r.live); await closeMonth(month, { machines: all.map((r) => ({ machine_id: r.machine.id, name: r.machine.name, gross: r.gross, tax: r.tax, net: r.net, cogs: r.cogs, fees: r.fees, commission: r.commission, profit: r.contrib })), expenses, operating_profit: all.reduce((s, r) => s + r.contrib, 0) - fixed }); toast.success(`${monthLabel(month)} closed`, { description: "Its ledger lines are locked. Reopen it here if something needs fixing." }) }
      await closed.reload(); await reload()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {/* All time on its own, then the months oldest to newest (scrolled so this month shows), then the lines. */}
        {/* Phone (Jordan's option A): a period dropdown and a vertical dropdown in one row, gear at the end. */}
        <div className="flex w-full min-w-0 items-center gap-2 md:hidden">
          <MonthPicker month={month} first={allMonths[allMonths.length - 1]} cur={cur} closed={closed.data ?? undefined} onPick={setMonth} />
          <VerticalPicker value={vert} onPick={setVert} />
          <button type="button" aria-label="Machine terms" onClick={() => setTerms(true)} className="ml-auto flex size-9 shrink-0 items-center justify-center rounded-full border text-muted-foreground hover:text-primary"><Settings2 className="size-4" /></button>
        </div>
        <button type="button" onClick={() => setMonth("all")} aria-pressed={all} className={cn(pill(all), "max-md:hidden")}>All time</button>
        <div className="hidden min-w-0 max-w-full flex-1 overflow-x-auto md:block [scrollbar-width:none] md:flex-none [&::-webkit-scrollbar]:hidden" ref={(el) => {
          // Jump to the newest month when the list first fills (or grows once older months load), not on every click.
          if (el && el.dataset.w !== String(el.scrollWidth)) { el.dataset.w = String(el.scrollWidth); el.scrollLeft = el.scrollWidth }
        }}>
          <div className="flex w-max gap-1 rounded-full border p-0.5">
            {[...allMonths].reverse().map((m) => (
              <button key={m} type="button" onClick={() => setMonth(m)} aria-pressed={month === m}
                className={cn("flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3 font-heading text-[12px] font-semibold uppercase tracking-wider", month === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {closed.data?.has(m) && <Lock className="size-3" />}{monthShort(m)}{m.slice(0, 4) !== cur.slice(0, 4) ? ` ${m.slice(2, 4)}` : ""}{m === cur ? " · so far" : ""}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 max-md:hidden">
          {[["all", "Both"], ["mini_market", "Mini market"], ["nicotine_tobacco", "Nicotine & Tobacco"]].map(([v, l]) => (
            <button key={v} type="button" onClick={() => setVert(v)} aria-pressed={vert === v} className={pill(vert === v)}>{l}</button>
          ))}
        </div>
        <div className="ml-auto flex gap-2 empty:hidden">
          <Button variant="outline" className="max-md:hidden" onClick={() => setTerms(true)}><Settings2 /> Machine terms</Button>
          {!isCurrent && !all && <Button variant={isClosed ? "outline" : "default"} disabled={busy} onClick={toggleClose}>{busy ? <Spinner /> : isClosed ? <LockOpen /> : <Lock />} {isClosed ? "Reopen" : "Close"} {monthShort(month)}</Button>}
        </div>
      </div>

      {!hist.data && !hist.error && <p className="text-xs text-muted-foreground">Loading every month… Recent months show now.</p>}
      {hist.error && <p className="text-xs text-destructive">Couldn't load older months: {hist.error}</p>}
      {(noVtm || missing > 0) && (
        <p className="rounded-lg border border-dashed border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning">
          {noVtm && "Nicotine & Tobacco sales aren't connected yet (VTM), so those machines show $0. "}
          {missing > 0 && `${missing} units sold have no cost price in HaHa, so goods costs are a little low.`}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>By machine · {period}</CardTitle>
          <CardDescription>Sales from HaHa{d.sales.some((s) => s.source === "vtm") ? " and VTM" : ""} · goods at cost price · venue terms applied</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Machine</TableHead><TableHead className="text-right">Gross</TableHead><TableHead className="text-right">Sales tax</TableHead><TableHead className="text-right">Goods</TableHead><TableHead className="text-right">Venue</TableHead><TableHead className="text-right">Fees</TableHead><TableHead className="text-right">Profit</TableHead><TableHead className="text-right">Margin</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.machine.id} className={cn(!r.live && "opacity-40")} title={r.live ? undefined : "Not live yet in this period. Left out of the totals, fees and commission included."}>
                  <TableCell><p className="font-semibold">{r.machine.name}</p><p className="text-[11px] text-muted-foreground">{r.machine.kind === "nicotine_tobacco" ? "Nicotine & Tobacco" : "Mini market"}
                    {!r.live ? " · not live yet" : r.liveFrom && r.liveFrom > from ? ` · live from ${shortDate(r.liveFrom)}` : ""}</p></TableCell>
                  <TableCell className="text-right tabular-nums">{usd(r.gross)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{less(r.tax)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{less(r.cogs)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{less(r.commission)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{less(r.fees)}</TableCell>
                  <TableCell className={cn("text-right font-semibold tabular-nums", r.contrib < 0 && "text-destructive")}>{usd(r.contrib)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.margin !== null && r.margin < 0.1 ? "text-warning" : "text-muted-foreground")}>{r.margin === null ? "—" : `${Math.round(r.margin * 100)}%`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow><TableCell className="font-semibold">Machines</TableCell><TableCell className="text-right">{usd(sum("gross"))}</TableCell><TableCell className="text-right">{less(sum("tax"))}</TableCell><TableCell className="text-right">{less(sum("cogs"))}</TableCell><TableCell className="text-right">{less(sum("commission"))}</TableCell><TableCell className="text-right">{less(sum("fees"))}</TableCell><TableCell className="text-right font-bold">{usd(sum("contrib"))}</TableCell><TableCell /></TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Bottom line</CardTitle><CardDescription>{period}{isCurrent ? " so far" : ""}{isClosed ? " · closed" : ""}</CardDescription>
            <CardAction><span className={cn("font-heading text-3xl font-bold", sum("contrib") - fixed < 0 ? "text-destructive" : "text-gold")}>{usd(sum("contrib") - fixed)}</span></CardAction></CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <div className="flex justify-between font-semibold"><span>Gross sales</span><span>{usd(sum("gross"))}</span></div>
            <Step label="Less sales tax" amount={sum("tax")} />
            <div className="flex justify-between text-muted-foreground"><span className="pl-3">Sales after tax</span><span>{usd(sum("net"))}</span></div>
            <Step label="Less goods (cost of what sold)" amount={sum("cogs")} />
            <Step label="Less venue commissions" amount={sum("commission")} />
            <Step label="Less card and platform fees" amount={sum("fees")} />
            <div className="flex justify-between border-t pt-2 font-semibold"><span>Machine profit</span><span>{usd(sum("contrib"))}</span></div>
            <div className="flex justify-between pt-2 font-heading text-[12px] font-semibold uppercase tracking-wider text-muted-foreground"><span>Less business costs</span><span className="tabular-nums">{less(fixed)}</span></div>
            <ExpenseDetail d={d} c={costs} from={all ? cur : month} />
            <div className="flex justify-between border-t pt-2 font-semibold"><span>Operating profit</span><span>{usd(sum("contrib") - fixed)}</span></div>
            {obligations.length > 0 && <>
              <p className="pt-3 font-heading text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">Below the line: monthly schedule</p>
              {obligations.map((b) => <div key={b.id} className="flex justify-between text-muted-foreground"><span>{b.name}{b.amount_is_estimate ? " (estimate)" : ""}{b.n > 1 ? ` × ${b.n} months` : ""}</span><span>−{usd((b.amount ?? 0) * b.n)}</span></div>)}
              <div className="flex justify-between border-t pt-2 font-semibold"><span>Left for you after payments</span><span className={cn(sum("contrib") - fixed - owedOut < 0 && "text-destructive")}>{usd(sum("contrib") - fixed - owedOut)}</span></div>
            </>}
            <p className="pt-2 text-xs text-muted-foreground">Stock purchases aren't counted again here: goods are costed per item sold. Machine payments pay down what you owe on equipment and investor payouts are their share of profit, so neither is a cost in operating profit. They come out below the line so you can see what's really left. Card payments and owner money stay on Bills & debt and the ledger.</p>
          </CardContent>
        </Card>
        <div className="space-y-6">
        <Purchases d={d} from={from} to={to} goodsSold={sum("cogs")} />
        <Card>
          <CardHeader><CardTitle>Ranked</CardTitle><CardDescription>Profit per machine</CardDescription></CardHeader>
          <CardContent className="space-y-2.5">
            {!ranked.length && <p className="text-sm text-muted-foreground">No sales in this period yet.</p>}
            {ranked.map((r) => (
              <div key={r.machine.id} className="grid grid-cols-[7.5rem_1fr_4.5rem] items-center gap-2 text-sm">
                <span className="truncate">{r.machine.name}</span>
                <div className="h-2 rounded-full bg-muted"><div className={cn("h-full rounded-full", r.contrib < 0 ? "bg-destructive" : "bg-gold")} style={{ width: `${(Math.abs(r.contrib) / max) * 100}%` }} /></div>
                <span className="text-right tabular-nums">{usd(r.contrib)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        </div>
      </div>
      {terms && <TermsDialog machines={d.machines} terms={d.terms} onClose={() => setTerms(false)} onSaved={async () => { setTerms(false); await reload() }} />}
    </div>
  )
}

const COMMISSION: [Terms["commission"], string][] = [["none", "No commission"], ["pct_net_sales", "% of sales less tax"], ["pct_profit", "% of profit"], ["pct_profit_min", "Greater of % of profit or a monthly minimum"]]

function TermsDialog({ machines, terms, onClose, onSaved }: { machines: Machine[]; terms: Map<string, Terms>; onClose: () => void; onSaved: () => Promise<void> }) {
  const [rows, setRows] = useState(() => machines.map((m) => {
    const t = terms.get(m.id)
    return { machine_id: m.id, name: m.name, commission: t?.commission ?? "none", pct: t ? String(Math.round(t.pct * 1000) / 10) : "", monthly_min: t?.monthly_min ? String(t.monthly_min) : "", processing_pct: t ? String(Math.round(t.processing_pct * 10000) / 100) : "", per_order_fee: t?.per_order_fee ? String(t.per_order_fee) : "", monthly_fee: t?.monthly_fee ? String(t.monthly_fee) : "", equipment_cost: t?.equipment_cost ? String(t.equipment_cost) : "" }
  }))
  const [busy, setBusy] = useState(false)
  const up = (i: number, k: string, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const save = async () => {
    setBusy(true)
    try {
      const { error } = await supabase.from("ops_money_machine_terms").upsert(rows.map((r) => ({
        machine_id: r.machine_id, commission: r.commission, pct: (Number(r.pct) || 0) / 100, monthly_min: Number(r.monthly_min) || 0,
        processing_pct: (Number(r.processing_pct) || 0) / 100, per_order_fee: Number(r.per_order_fee) || 0, monthly_fee: Number(r.monthly_fee) || 0, equipment_cost: r.equipment_cost ? Number(r.equipment_cost) : null, updated_at: new Date().toISOString(),
      })))
      if (error) throw error
      toast.success("Terms saved"); await onSaved()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Machine terms</DialogTitle><DialogDescription>Venue commission, card processing and platform fees, and what each machine cost. The P&L, set-asides and health score use these.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          {rows.map((r, i) => (
            <div key={r.machine_id} className="space-y-2 rounded-lg border p-3">
              <p className="font-semibold">{r.name}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className="col-span-2 grid gap-1 sm:col-span-3"><Label htmlFor={`c-${i}`} className="text-xs">Commission</Label>
                  <select id={`c-${i}`} className={selectCls} value={r.commission} onChange={(e) => up(i, "commission", e.target.value)}>{COMMISSION.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                {r.commission !== "none" && <div className="grid gap-1"><Label htmlFor={`p-${i}`} className="text-xs">Percent</Label><Input id={`p-${i}`} inputMode="decimal" value={r.pct} onChange={(e) => up(i, "pct", e.target.value)} placeholder="17.5" /></div>}
                {r.commission === "pct_profit_min" && <div className="grid gap-1"><Label htmlFor={`m-${i}`} className="text-xs">Monthly minimum $</Label><Input id={`m-${i}`} inputMode="decimal" value={r.monthly_min} onChange={(e) => up(i, "monthly_min", e.target.value)} /></div>}
                <div className="grid gap-1"><Label htmlFor={`f-${i}`} className="text-xs">Card fees %</Label><Input id={`f-${i}`} inputMode="decimal" value={r.processing_pct} onChange={(e) => up(i, "processing_pct", e.target.value)} placeholder="0" /></div>
                <div className="grid gap-1"><Label htmlFor={`po-${i}`} className="text-xs">Per order $</Label><Input id={`po-${i}`} inputMode="decimal" value={r.per_order_fee} onChange={(e) => up(i, "per_order_fee", e.target.value)} placeholder="0" /></div>
                <div className="grid gap-1"><Label htmlFor={`mf-${i}`} className="text-xs">Monthly fee $</Label><Input id={`mf-${i}`} inputMode="decimal" value={r.monthly_fee} onChange={(e) => up(i, "monthly_fee", e.target.value)} placeholder="0" /></div>
                <div className="grid gap-1"><Label htmlFor={`e-${i}`} className="text-xs">Equipment cost $</Label><Input id={`e-${i}`} inputMode="decimal" value={r.equipment_cost} onChange={(e) => up(i, "equipment_cost", e.target.value)} /></div>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter><Badge className="mr-auto bg-muted text-muted-foreground">Closed months keep a saved copy of their P&L</Badge><Button disabled={busy} onClick={save}>{busy && <Spinner />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Business costs for a month: categorized lines, monthly costs that are due but not charged yet
 *  (counted, so profit isn't flattered by timing), and what's left out. */
function pnlCosts(d: MoneyData, from: string, to: string, isCurrent: boolean) {
  const kind = catKind(d.cats)
  const label = new Map(d.cats.map((c) => [c.id, c.label]))
  const inMonth = d.txns.filter((x) => x.posted_on >= from && x.posted_on <= to && !x.personal)
  const groups = [...new Set(inMonth.filter((x) => x.category_id && kind.get(x.category_id) === "expense").map((x) => x.category_id!))]
    .map((id) => { const lines = inMonth.filter((x) => x.category_id === id); return { id, label: label.get(id) ?? id, lines, total: -lines.reduce((s, x) => s + x.amount, 0) } })
    .sort((a, b) => b.total - a.total)
  // Costs with no category yet: not counted, because they may be stock, commissions or card payments.
  const skip = /card payment|epayment|autopay|transfer/i
  const loose = inMonth.filter((x) => x.amount < 0 && !x.category_id && !skip.test(x.description))
  const expected: { id: string; label: string; amount: number; why: string }[] = []
  if (isCurrent) {
    // Monthly costs seen in each of the last 2 months but not yet this month (e.g. the storage unit).
    const prev = [addMonths(from, -1), addMonths(from, -2)]
    const spent = (id: string, m: string) => -d.txns.filter((x) => x.category_id === id && x.posted_on >= m && x.posted_on <= monthEnd(m) && !x.personal).reduce((s, x) => s + x.amount, 0)
    for (const id of new Set(d.txns.filter((x) => x.category_id && kind.get(x.category_id) === "expense" && x.posted_on >= prev[1]).map((x) => x.category_id!))) {
      if (groups.some((g) => g.id === id) || !prev.every((m) => spent(id, m) > 0)) continue
      expected.push({ id, label: label.get(id) ?? id, amount: (spent(id, prev[0]) + spent(id, prev[1])) / 2, why: "charged every month, not yet this month" })
    }
    // Overhead bills due this month that haven't posted (unless a line or estimate above already covers them).
    const word = (x: string) => x.toLowerCase().split(/[^a-z]+/).find((w) => w.length > 3) ?? x.toLowerCase()
    const seen = (name: string) => [...groups.map((g) => g.label), ...expected.map((e) => e.label), ...inMonth.map((x) => x.description)].some((t) => t.toLowerCase().includes(word(name)))
    for (const b of d.bills.filter((b) => ["rent", "software", "insurance", "other"].includes(b.kind) && b.amount && b.next_due >= from && b.next_due <= monthEnd(from))) {
      if (!seen(b.name)) expected.push({ id: `bill-${b.id}`, label: b.name, amount: b.amount!, why: `bill due ${shortDate(b.next_due)}` })
    }
  }
  // Cards fed by statements with no statement reaching this month: their spending (Amazon and the like) isn't in yet.
  const noStatement = d.accounts.filter((a) => a.kind === "card" && a.feed === "statement" && !d.statements.some((st) => st.account_id === a.id && st.status === "done" && (st.period_end ?? "") >= from))
  const total = groups.reduce((s, g) => s + g.total, 0) + expected.reduce((s, e) => s + e.amount, 0)
  return { groups, loose, expected, noStatement, total }
}

/**
 * Phone month picker: a calendar-style dropdown of one year's months. Months before the first sale and
 * months still ahead are greyed; the arrows move between years, so 2027 fills in as it arrives.
 */
function MonthPicker({ month, first, cur, closed, onPick, className }: { month: string; first: string; cur: string; closed?: Set<string>; onPick: (m: string) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(Number((month === "all" ? cur : month).slice(0, 4)))
  const y0 = Number(first.slice(0, 4))
  const y1 = Math.max(Number(cur.slice(0, 4)), 2027)
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setYear(Number((month === "all" ? cur : month).slice(0, 4))) }}>
      <PopoverTrigger asChild>
        <button type="button" className={cn("flex h-9 min-w-0 items-center gap-1.5 rounded-full border border-primary/60 bg-card px-3 font-heading text-[12px] font-semibold uppercase tracking-wider", className)}>
          <CalendarDays className="size-4 shrink-0 text-primary" /><span className="truncate">{month === "all" ? "All time" : `${monthShort(month)} ${month.slice(0, 4)}${month === cur ? " · so far" : ""}`}</span><ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="w-[min(18rem,calc(100vw-2rem))] p-3">
        <button type="button" onClick={() => { onPick("all"); setOpen(false) }} className={cn("mb-2 flex h-9 w-full items-center justify-center rounded-md border font-heading text-[13px] font-semibold uppercase tracking-wider", month === "all" ? "border-transparent bg-primary text-primary-foreground" : "hover:bg-secondary")}>All time</button>
        <div className="mb-2 flex items-center justify-between">
          <button type="button" aria-label="Previous year" disabled={year <= y0} onClick={() => setYear(year - 1)} className="flex size-8 items-center justify-center rounded-md hover:bg-secondary disabled:opacity-30"><ChevronLeft className="size-4" /></button>
          <span className="font-heading text-base font-bold tracking-wider">{year}</span>
          <button type="button" aria-label="Next year" disabled={year >= y1} onClick={() => setYear(year + 1)} className="flex size-8 items-center justify-center rounded-md hover:bg-secondary disabled:opacity-30"><ChevronRight className="size-4" /></button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}-01`).map((m) => {
            const off = m < first || m > cur
            return (
              <button key={m} type="button" disabled={off} onClick={() => { onPick(m); setOpen(false) }}
                className={cn("flex h-10 items-center justify-center gap-1 rounded-md font-heading text-[13px] font-semibold uppercase tracking-wider",
                  m === month ? "bg-primary text-primary-foreground" : off ? "text-muted-foreground/40" : "hover:bg-secondary", m === cur && m !== month && "ring-1 ring-primary/50")}>
                {closed?.has(m) && <Lock className="size-3" />}{monthShort(m)}
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const VERTICALS: [string, string][] = [["all", "Both"], ["mini_market", "Mini market"], ["nicotine_tobacco", "Nicotine & Tobacco"]]

/** Phone vertical picker: Both, Mini market or Nicotine & Tobacco. */
function VerticalPicker({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="flex h-9 min-w-0 items-center gap-1.5 rounded-full border bg-card px-3 font-heading text-[12px] font-semibold uppercase tracking-wider">
          <span className="truncate">{value === "all" ? "Both verticals" : VERTICALS.find(([v]) => v === value)?.[1]}</span><ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="w-56 p-1.5">
        <p className="px-2 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Vertical</p>
        {VERTICALS.map(([v, l]) => (
          <button key={v} type="button" onClick={() => { onPick(v); setOpen(false) }} className={cn("flex h-9 w-full items-center rounded-md px-2 font-heading text-[13px] font-semibold uppercase tracking-wider", value === v ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>{l}</button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

/** All-time business costs: every categorized line since the first sale, plus this month's not-yet-charged costs. */
function allTimeCosts(d: MoneyData, from: string, t: string) {
  const past = pnlCosts(d, from, t, false)
  const now = pnlCosts(d, monthStart(t), t, true)
  return { ...past, expected: now.expected, noStatement: now.noStatement, total: past.total + now.expected.reduce((s, e) => s + e.amount, 0) }
}

/** Each category expandable to its lines, then expected costs and what's left out. */
function ExpenseDetail({ d, c, from }: { d: MoneyData; c: ReturnType<typeof pnlCosts>; from: string }) {
  const acct = new Map(d.accounts.map((a) => [a.id, a.name]))
  const line = (x: Txn) => (
    <div key={x.id} className="flex justify-between gap-3 py-1 pl-6 text-xs text-muted-foreground">
      <span className="min-w-0 truncate">{shortDate(x.posted_on)} · {x.description} <span className="opacity-70">· {acct.get(x.account_id) ?? ""}</span></span>
      <span className="whitespace-nowrap tabular-nums">{usd(-x.amount)}</span>
    </div>
  )
  const group = (key: string, title: React.ReactNode, total: number, lines: Txn[], muted?: boolean) => (
    <Collapsible key={key}>
      <CollapsibleTrigger className={cn("group flex w-full items-center justify-between gap-2 py-1 text-left normal-case tracking-normal", muted ? "text-warning" : "text-muted-foreground hover:text-foreground")}>
        <span className="flex items-center gap-1.5"><ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />{title} <span className="text-xs opacity-70">({lines.length})</span></span>
        <span className="tabular-nums">{muted ? "" : "−"}{usd(total)}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="ml-2 border-l border-border/60">{lines.map(line)}</CollapsibleContent>
    </Collapsible>
  )
  return (
    <>
      {c.groups.map((g) => group(g.id, g.label, g.total, g.lines))}
      {c.expected.map((e) => (
        <div key={e.id} className="flex justify-between gap-2 py-1 pl-5.5 text-muted-foreground">
          <span>{e.label} <span className="text-xs text-warning">· expected, {e.why}</span></span><span className="tabular-nums">−{usd(e.amount)}</span>
        </div>
      ))}
      {!c.groups.length && !c.expected.length && <p className="text-xs text-muted-foreground">No business costs for this month yet.</p>}
      {(c.loose.length > 0 || c.noStatement.length > 0) && (
        <div className="mt-2 space-y-1.5 rounded-lg border border-dashed border-warning/40 bg-warning/5 p-2.5">
          <p className="text-[11px] font-bold uppercase tracking-widest text-warning">Not in the total yet</p>
          {c.loose.length > 0 && group("loose", <>No category yet · <TextLink to="/money/ledger">sort them</TextLink></>, -c.loose.reduce((s, x) => s + x.amount, 0), c.loose, true)}
          {c.noStatement.length > 0 && <p className="pl-5.5 text-xs text-warning">No {monthShort(from)} statement yet for {c.noStatement.map((a) => a.name).join(", ")}, so purchases on those cards (Amazon and the like) aren't here. <TextLink to="/money/statements">Upload statements</TextLink></p>}
        </div>
      )}
    </>
  )
}

/** Cash that went out on stock and supplies this month, beside what the machines used up at cost. */
function Purchases({ d, from, to, goodsSold }: { d: MoneyData; from: string; to: string; goodsSold: number }) {
  const kind = catKind(d.cats)
  const lines = d.txns.filter((x) => x.posted_on >= from && x.posted_on <= to && !x.personal && x.amount < 0 && x.category_id && (kind.get(x.category_id) === "cogs" || kind.get(x.category_id) === "equipment"))
  // Receipts not matched to a ledger line yet (card statements not uploaded) still count as purchases.
  // A receipt counts only if no ledger line (bank, IO or an uploaded card statement) already has the same charge,
  // so a purchase is never counted twice. Card balances themselves are never added in here.
  const inLedger = (r: Receipt) => d.txns.some((x) => x.amount < 0 && Math.abs(-x.amount - (r.total ?? 0)) < 0.01 && Math.abs(daysBetween(x.posted_on, r.receipt_date!)) <= 5)
  const receipts = d.receipts.filter((r) => !r.txn_id && r.status !== "personal" && r.status !== "error" && (r.receipt_date ?? "") >= from && (r.receipt_date ?? "") <= to && r.total && !inLedger(r))
  const byVendor = new Map<string, { amount: number; n: number }>()
  const add = (name: string, amt: number) => { const k = name.replace(/\s*#?\d{3,}.*$/, "").trim() || name; const v = byVendor.get(k) ?? { amount: 0, n: 0 }; byVendor.set(k, { amount: v.amount + amt, n: v.n + 1 }) }
  for (const x of lines) add(x.counterparty || x.description, -x.amount)
  for (const r of receipts) add(r.vendor ?? "Receipt", (r.total ?? 0) - r.personal_amount)
  const total = [...byVendor.values()].reduce((s, v) => s + v.amount, 0)
  const rows = [...byVendor].sort((a, b) => b[1].amount - a[1].amount)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Purchases</CardTitle>
        <CardDescription>Stock and equipment you paid for this month, by vendor. Profit above counts goods when they sell, so this is cash, not cost.</CardDescription>
        <CardAction><span className="font-heading text-3xl font-bold">{usd(total)}</span></CardAction>
      </CardHeader>
      <CardContent className="space-y-1.5 text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-2 text-muted-foreground"><span className="truncate">{k} <span className="text-xs opacity-70">({v.n})</span></span><span className="tabular-nums">{usd(v.amount)}</span></div>)}
        {!rows.length && <p className="text-xs text-muted-foreground">No stock purchases in the ledger or receipts for this month yet.</p>}
        <div className="flex justify-between border-t pt-2 font-semibold"><span>Goods sold, at cost</span><span className="tabular-nums">{usd(goodsSold)}</span></div>
        <p className={cn("text-xs", total - goodsSold > 0 ? "text-muted-foreground" : "text-warning")}>
          {total >= goodsSold ? `You bought ${usd(total - goodsSold)} more than you sold: that's stock on the shelf or in storage.` : `You sold ${usd(goodsSold - total)} more than you bought: stock is running down, or some purchases (card statements, receipts) aren't in yet.`}
        </p>
        <p className="text-[11px] text-muted-foreground">Card purchases show here once their statement is uploaded or a receipt is added.</p>
      </CardContent>
    </Card>
  )
}

const less = (n: number) => (Math.abs(n) < 0.005 ? "—" : `−${usd(n)}`)

function Step({ label, amount }: { label: string; amount: number }) {
  return <div className="flex justify-between text-muted-foreground"><span className="pl-3">{label}</span><span className="tabular-nums">{less(amount)}</span></div>
}

async function firstPayments() {
  const { data, error } = await supabase.from("ops_money_bill_payments").select("bill_id, due_on").order("due_on")
  if (error) throw error
  const m = new Map<string, string>()
  for (const r of data ?? []) if (!m.has(r.bill_id)) m.set(r.bill_id, r.due_on)
  return m
}
