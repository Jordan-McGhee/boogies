// Investors: where each one stands, what's owed, and what still has to be settled. Owner only.
import { useState } from "react"
import { Link } from "react-router-dom"
import { FileText, Pencil } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { shortDate, today } from "@/ops/lib/format"
import { buildReport, investorOwed, readInvestors, received, reportDue, saveInvestors, type InvestorSetup, type Report } from "@/ops/lib/investors"
import { addMonths, monthEnd, monthLabel, monthStart, usd } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { p } from "@/ops/lib/paths"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { TextLink } from "@/ops/components/TextLink"
import { Bar, Tile } from "@/ops/pages/money/parts"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ops/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`
const short = (m: string) => monthLabel(m).split(" ")[0]
const why = (e: unknown) => ({ description: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) })

function Line({ label, sub, value, tone }: { label: string; sub?: React.ReactNode; value: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
      <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span>{sub && <span className="block text-xs text-muted-foreground">{sub}</span>}</span>
      <span className={cn("whitespace-nowrap text-sm font-semibold tabular-nums", tone)}>{value}</span>
    </div>
  )
}

export default function Investors() {
  const { d, reload } = useMoney()
  const [edit, setEdit] = useState(false)
  const x = readInvestors(d.settings)
  if (!x) return <Card><CardHeader><CardTitle>Investors</CardTitle><CardDescription>The investor terms aren't saved yet. They're private, so they go in with a one-time SQL file instead of the app's code.</CardDescription></CardHeader></Card>

  const cur = monthStart(today())
  const last = addMonths(cur, -1)
  const lastReport = x.reports[last] ?? buildReport(d, x, last)
  const owed = investorOwed(d)
  const owedTotal = owed.reduce((s, o) => s + o.amount, 0)
  // The oldest month that counts and hasn't been sent.
  let next = x.start
  while (x.reports[next]) next = addMonths(next, 1)
  const save = async (change: (s: InvestorSetup) => InvestorSetup, said?: string) => {
    try { await saveInvestors(change); await reload(); if (said) toast.success(said) } catch (e) { toast.error("Couldn't save", why(e)) }
  }
  const now = buildReport(d, x, cur)
  return (
    <div className="space-y-6">
      <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm", x.signed_on ? "bg-card" : "border-warning/40 bg-warning/10")}>
        <p className="min-w-0 flex-1">{x.signed_on ? <><b>Signed {shortDate(x.signed_on)}.</b> Finished months count as owed until they're paid, and come out of safe to spend.</> : <><b>Not signed yet.</b> Nothing is owed, and nothing comes out of safe to spend.</>}</p>
        <Button variant="outline" onClick={() => setEdit(true)}><Pencil /> Edit terms</Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={`${short(last)} profit to split`} value={usd(lastReport.total.profit)} sub="After machine payments" tone={lastReport.total.profit < 0 ? "bad" : undefined} />
        <Tile label="Owed to investors" value={usd(owedTotal)} sub={!x.signed_on ? "Starts once it's signed" : owed.length ? `For ${owed.map((o) => short(o.month)).join(", ")}` : "All paid"} />
        <Tile label="Next report due" value={shortDate(reportDue(next))} sub={`For ${short(next)}`} tone={x.signed_on && reportDue(next) < today() ? "bad" : undefined} />
        <Tile label="Put in so far" value={usd(x.people.reduce((s, i) => s + i.put_in, 0), false)} sub={x.people.map((i) => `${i.name} ${usd(i.put_in, false)}`).join(", ")} />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="contents lg:block lg:space-y-6">
          {x.people[0] && <Person x={x} i={0} />}
          <SoFar r={now} month={cur} />
        </div>
        <div className="contents lg:block lg:space-y-6">
          {x.people.slice(1).map((v, i) => <Person key={v.id} x={x} i={i + 1} />)}
          <Takes x={x} />
        </div>
        <div className="contents lg:block lg:space-y-6">
          {x.checklist.length > 0 && !x.signed_on && (
            <Card className="max-lg:order-first">
              <CardHeader><CardTitle>Before you sign</CardTitle><CardAction className="text-xs text-muted-foreground">{x.checklist.filter((c) => !c.done).length || "None"} left</CardAction></CardHeader>
              <CardContent className="divide-y">
                {x.checklist.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                    <Checkbox className="size-5" checked={!!c.done} aria-label={c.text} onCheckedChange={(on) => save((s) => ({ ...s, checklist: s.checklist.map((y) => (y.id === c.id ? { ...y, done: !!on } : y)) }))} />
                    <span className={cn("min-w-0 flex-1", c.done && "opacity-50")}><span className={cn("block text-sm font-semibold", c.done && "line-through")}>{c.text}</span>{c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}</span>
                  </label>
                ))}
              </CardContent>
            </Card>
          )}
          <Out x={x} />
        </div>
      </div>

      <History x={x} last={lastReport} next={next} save={save} />
      {edit && <Terms x={x} onClose={() => setEdit(false)} onSave={async (v) => { await save((s) => ({ ...s, ...v }), "Terms saved"); setEdit(false) }} />}
    </div>
  )
}

function Person({ x, i }: { x: InvestorSetup; i: number }) {
  const v = x.people[i], got = received(x, v.id), dropped = x.people.every((y) => received(x, y.id) >= x.limit)
  const missing = [!v.pay_by && "how to pay", !v.w9 && "W-9"].filter(Boolean)
  return (
    <Card>
      <CardHeader><CardTitle>{v.name}</CardTitle>{v.full_name && <CardAction className="text-xs text-muted-foreground">{v.full_name}</CardAction>}</CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-baseline justify-between gap-3"><span className="font-heading text-3xl font-bold">{usd(got)}</span><span className="text-sm text-muted-foreground">of {usd(x.limit, false)}</span></div>
        <Bar pct={(got / x.limit) * 100} />
        <div className="divide-y border-t pt-2.5">
          <Line label="Put in" sub={v.put_in_note} value={usd(v.put_in)} />
          <Line label="Share now" sub={dropped ? "After the drop, with no end date" : "Everyone gets the same"} value={pct(dropped ? x.after : x.pool / x.people.length)} />
          {!dropped && <Line label={`After ${usd(x.limit, false)} each`} sub="Everyone drops together" value={pct(x.after)} />}
          <Line label="Payment and W-9" sub={missing.length ? `Still need: ${missing.join(" and ")}` : undefined} value={missing.length ? "Missing" : v.pay_by} tone={missing.length ? "text-warning" : undefined} />
        </div>
      </CardContent>
    </Card>
  )
}

function SoFar({ r, month }: { r: Report; month: string }) {
  const t = r.total, earned = t.gross - t.tax - t.cogs - t.cardFees
  return (
    <Card className="max-lg:order-1">
      <CardHeader><CardTitle>{short(month)} so far</CardTitle><CardDescription>The whole month's costs, against sales to date.</CardDescription></CardHeader>
      <CardContent className="divide-y">
        <Line label="Earned by the machines" sub={`${usd(t.gross)} in sales, after tax, goods and card fees`} value={usd(earned)} />
        <Line label="Venue shares" sub="Monthly minimums counted in full" value={usd(-t.venue)} />
        <Line label="Machine payments" value={usd(-t.payment)} />
        <Line label="Machine software" value={usd(-t.software)} />
        <div className="flex items-baseline justify-between gap-3 pt-3"><span className="text-sm font-semibold">{t.profit < 0 ? "Still to cover before a split" : "Profit to split so far"}</span><span className={cn("font-heading text-2xl font-bold tabular-nums", t.profit < 0 && "text-warning")}>{usd(Math.abs(t.profit))}</span></div>
      </CardContent>
    </Card>
  )
}

const STEPS = [500, 1000, 2000, 4000]
function Takes({ x }: { x: InvestorSetup }) {
  const [v, setV] = useState(1000)
  const each = (v * x.pool) / x.people.length
  const left = Math.max(...x.people.map((i) => x.limit - received(x, i.id)))
  const months = Math.ceil(left / each)
  return (
    <Card className="max-lg:order-1">
      <CardHeader><CardTitle>What it takes</CardTitle><CardDescription>If the nicotine machines cleared this much every month:</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        <ToggleGroup type="single" variant="outline" aria-label="Profit in a month" className="grid w-full grid-cols-4" value={String(v)} onValueChange={(k) => k && setV(Number(k))}>
          {STEPS.map((s) => <ToggleGroupItem key={s} value={String(s)} className="w-full">{usd(s, false)}</ToggleGroupItem>)}
        </ToggleGroup>
        <div className="divide-y">
          <Line label="Each investor gets" sub={`${pct(x.pool / x.people.length)} a month`} value={usd(each)} />
          <Line label="You keep" sub={`${pct(1 - x.pool)}, before your own overhead`} value={usd(v * (1 - x.pool))} />
          <Line label={`Everyone reaches ${usd(x.limit, false)} in`} sub={`Then each drops to ${pct(x.after)}`} value={left <= 0 ? "Reached" : months < 24 ? `${months} months` : `${Math.round((months / 12) * 10) / 10} years`} />
        </div>
      </CardContent>
    </Card>
  )
}

function Out({ x }: { x: InvestorSetup }) {
  const e = x.exit
  if (!e) return null
  // A history shorter than the months it's priced on is scaled up.
  const sent = Object.values(x.reports).filter((r) => r.month >= x.start).sort((a, b) => b.month.localeCompare(a.month)).slice(0, e.months)
  const cost = (id: string) => (sent.reduce((s, r) => s + (r.shares.find((y) => y.id === id)?.amount ?? 0), 0) / Math.max(1, sent.length)) * e.months
  return (
    <Card className="max-lg:order-1">
      <CardHeader><CardTitle>If one of them wants out</CardTitle><CardDescription>After {e.after} monthly payouts, either can ask you to buy them out for {e.months} months of their payouts, due within {e.days} days.</CardDescription></CardHeader>
      <CardContent className="divide-y">
        {sent.length < e.after ? <Line label="Would cost today" sub="Neither can ask yet" value={usd(0)} /> : x.people.map((v) => <Line key={v.id} label={v.name} value={usd(cost(v.id))} />)}
      </CardContent>
    </Card>
  )
}

function History({ x, last, next, save }: { x: InvestorSetup; last: Report; next: string; save: (c: (s: InvestorSetup) => InvestorSetup, said?: string) => Promise<void> }) {
  const sent = Object.values(x.reports)
  const practice = last.month < x.start && !x.reports[last.month] ? [last] : []
  const ready = monthEnd(next) < today()
  const open = (m: string) => `/money/investors/report?month=${m.slice(0, 7)}`
  const rows = [...sent, ...practice].sort((a, b) => b.month.localeCompare(a.month))
  return (
    <Card>
      <CardHeader><CardTitle>Reports and payouts</CardTitle><CardAction><Button variant="outline" asChild><Link to={p(open(ready ? next : last.month))}><FileText /> {ready ? `Make ${short(next)}` : `See ${short(last.month)}`}</Link></Button></CardAction></CardHeader>
      <CardContent className="px-0 md:px-6">
        <Table>
          <TableHeader><TableRow><TableHead>Month</TableHead><TableHead>Due</TableHead><TableHead className="text-right">Profit</TableHead>{x.people.map((v) => <TableHead key={v.id} className="text-right">{v.name}</TableHead>)}<TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            <TableRow><TableCell className="font-medium">{monthLabel(next)}</TableCell><TableCell>{shortDate(reportDue(next))}</TableCell><TableCell className="text-right text-muted-foreground">—</TableCell>{x.people.map((v) => <TableCell key={v.id} className="text-right text-muted-foreground">—</TableCell>)}<TableCell><Badge className={ready ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground"}>{ready ? "Ready to send" : `Ready ${shortDate(addMonths(next, 1))}`}</Badge></TableCell></TableRow>
            {rows.map((r) => {
              const s = x.reports[r.month]
              return (
                <TableRow key={r.month} className="align-top">
                  <TableCell className="font-medium"><TextLink to={open(r.month)}>{monthLabel(r.month)}</TextLink></TableCell>
                  <TableCell>{s ? `Sent ${shortDate(s.sent_on)}` : "—"}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.total.profit < 0 && "text-destructive")}>{usd(r.total.profit)}</TableCell>
                  {x.people.map((v) => {
                    const y = r.shares.find((k) => k.id === v.id), paid = s?.paid[v.id]
                    return <TableCell key={v.id} className="text-right tabular-nums">{usd(y?.amount ?? 0)}
                      {s && (y?.amount ?? 0) > 0 && <label className="mt-1 flex cursor-pointer items-center justify-end gap-1.5 text-xs text-muted-foreground"><Checkbox checked={!!paid} aria-label={`${v.name} paid for ${monthLabel(r.month)}`} onCheckedChange={(on) => save((z) => { const was = z.reports[r.month], marks = { ...was.paid }; if (on) marks[v.id] = today(); else delete marks[v.id]; return { ...z, reports: { ...z.reports, [r.month]: { ...was, paid: marks } } } }, on ? "Marked paid" : undefined)} />{paid ? `Paid ${shortDate(paid)}` : "Paid"}</label>}
                    </TableCell>
                  })}
                  <TableCell><Badge className={cn(!s ? "bg-muted text-muted-foreground" : r.shares.every((y) => !y.amount || s.paid[y.id]) ? "bg-success/15 text-success" : "bg-warning/15 text-warning")}>{!s ? "Practice, not owed" : !r.pool ? "Nothing to pay" : r.shares.every((y) => s.paid[y.id]) ? "Paid" : "To pay"}</Badge></TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function Terms({ x, onClose, onSave }: { x: InvestorSetup; onClose: () => void; onSave: (v: Partial<InvestorSetup>) => Promise<void> }) {
  const [signed, setSigned] = useState(x.signed_on ?? "")
  const [start, setStart] = useState(x.start.slice(0, 7))
  const [limit, setLimit] = useState(String(x.limit))
  const [people, setPeople] = useState(x.people.map((v) => ({ ...v, money: String(v.put_in) })))
  const [busy, setBusy] = useState(false)
  const set = (i: number, v: Partial<(typeof people)[number]>) => setPeople(people.map((y, k) => (k === i ? { ...y, ...v } : y)))
  const ok = Number(limit) > 0 && /^\d{4}-\d{2}$/.test(start) && people.every((v) => v.money.trim() !== "" && Number(v.money) >= 0)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Investor terms</DialogTitle><DialogDescription>Reports you've already sent keep their numbers.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5"><Label htmlFor="i-signed">Signed on</Label><Input id="i-signed" type="date" value={signed} onChange={(e) => setSigned(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label htmlFor="i-start">First month</Label><Input id="i-start" type="month" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="col-span-2 grid gap-1.5"><Label htmlFor="i-limit">Each one is paid this much before the drop</Label><Input id="i-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} /></div>
          {people.map((v, i) => (
            <div key={v.id} className="col-span-2 grid grid-cols-2 gap-3 border-t pt-3">
              <div className="grid gap-1.5"><Label htmlFor={`i-in-${v.id}`}>{v.name} put in</Label><Input id={`i-in-${v.id}`} inputMode="decimal" value={v.money} onChange={(e) => set(i, { money: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor={`i-by-${v.id}`}>Paid by</Label><SelectMenu id={`i-by-${v.id}`} value={v.pay_by ?? ""} onChange={(e) => set(i, { pay_by: e.target.value || null })}><option value="">Not asked yet</option><option value="ACH">ACH</option><option value="Check">Check</option><option value="Zelle">Zelle</option></SelectMenu></div>
              <label className="col-span-2 flex items-center gap-2 text-sm"><Checkbox checked={!!v.w9} onCheckedChange={(c) => set(i, { w9: !!c })} /> W-9 received</label>
            </div>
          ))}
        </div>
        <DialogFooter><Button disabled={busy || !ok} onClick={async () => { setBusy(true); await onSave({ signed_on: signed || null, start: `${start}-01`, limit: Number(limit), people: people.map(({ money, ...v }) => ({ ...v, put_in: Number(money) })) }); setBusy(false) }}>{busy && <Spinner />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
