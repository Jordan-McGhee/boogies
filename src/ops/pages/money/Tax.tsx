// Sales tax: what the machines collected each month, and what went to the Georgia DOR for it.
// Georgia files monthly (ST-3), due the 20th of the next month, so a payment posted in month M+1
// is counted as paying month M. Collected = machine sales tax (VTM rows without tax are estimated
// from the sales tax rate, same as the P&L). Paid = Mercury lines in a tax category.
import { useState } from "react"
import { AlertTriangle, ChevronRight, CircleCheck } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { supabase } from "@/ops/lib/supabase"
import { daysBetween, shortDate, today } from "@/ops/lib/format"
import { useData } from "@/ops/lib/api"
import { addMonths, listSales, monthLabel, monthStart, saveChecks, usd } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { Tile } from "@/ops/pages/money/parts"
import { TaxDetail, type TaxDay, type TaxPay } from "@/ops/pages/money/TaxDetail"
import { TextLink } from "@/ops/components/TextLink"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Input } from "@/ops/ui/input"
import { Skeleton } from "@/ops/ui/skeleton"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/ops/ui/table"

type Elsewhere = Record<string, { amount: number; note: string }>

async function loadTax(taxCats: string[], rate: number) {
  const [sales, pays] = await Promise.all([
    listSales("2000-01-01").then((data) => ({ data, error: null })),
    taxCats.length ? supabase.from("ops_money_txns").select("posted_on, amount, description").in("category_id", taxCats).order("posted_on").limit(2000) : Promise.resolve({ data: [], error: null }),
  ])
  if (sales.error) throw sales.error
  if (pays.error) throw pays.error
  const days: TaxDay[] = []
  const months = new Map<string, { mini: number; nic: number }>()
  for (const r of sales.data ?? []) {
    const m = monthStart(r.day)
    const gross = Number(r.gross) || 0
    const tax = Number(r.tax) || (r.source === "vtm" ? gross - gross / (1 + rate) : 0)
    days.push({ machine_id: r.machine_id, day: r.day, source: r.source, gross, tax, guess: !Number(r.tax) && tax > 0 })
    const row = months.get(m) ?? { mini: 0, nic: 0 }
    if (r.source === "vtm") row.nic += tax; else row.mini += tax
    months.set(m, row)
  }
  const payments: TaxPay[] = (pays.data ?? []).map((x) => ({ posted_on: x.posted_on, amount: -Number(x.amount), description: x.description, fee: /fee/i.test(x.description) }))
  return { months, payments, days }
}

export default function Tax() {
  const { d, reload } = useMoney()
  const t = today()
  const taxCats = d.cats.filter((c) => c.kind === "tax").map((c) => c.id)
  const data = useData(() => loadTax(taxCats, d.settings.sales_tax_rate), [taxCats.join(), d.settings.sales_tax_rate])
  const elsewhere = (d.settings.checks.tax_paid_elsewhere ?? {}) as Elsewhere
  const [editing, setEditing] = useState<string | null>(null)
  /** The month open in the side panel, or "all". */
  const [open, setOpen] = useState<string | null>(null)
  const taxBill = d.bills.filter((b) => b.active && b.kind === "tax").sort((a, b) => a.next_due.localeCompare(b.next_due))[0]

  if (data.error) return <p className="text-sm text-destructive">Couldn't load tax: {data.error}</p>
  if (!data.data) return <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-96 w-full" /></div>

  const { months, payments, days } = data.data
  const keys = [...months.keys()].sort().reverse()
  const rows = keys.map((m) => {
    const c = months.get(m)!
    const collected = c.mini + c.nic
    const paidIn = addMonths(m, 1).slice(0, 7)
    const ps = payments.filter((p) => p.posted_on.slice(0, 7) === paidIn)
    const paid = ps.filter((p) => !p.fee).reduce((s, p) => s + p.amount, 0) + (elsewhere[m]?.amount ?? 0)
    const fees = ps.filter((p) => p.fee).reduce((s, p) => s + p.amount, 0)
    const due = addMonths(m, 1).slice(0, 8) + "20"
    const open = m === monthStart(t) || (paid === 0 && due >= t)
    const status: "paid" | "open" | "missing" | "short" =
      open && paid === 0 ? "open" : paid === 0 ? "missing" : collected - paid > Math.max(5, collected * 0.05) ? "short" : "paid"
    return { m, ...c, collected, paid, fees, ps, due, status: status as "paid" | "open" | "missing" | "short" | "late", coveredBy: null as string | null, covers: [] as { m: string; amount: number }[] }
  })
  // Months paid together: a payment well over the month it follows pays for older months with nothing paid,
  // oldest first (Feb-May 2026 were paid together in June after an account issue, not late). What's left is shown as extra.
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]
    let extra = r.paid - r.collected
    for (let j = rows.length - 1; j > i && extra > 0; j--) {
      const o = rows[j]
      if (o.status !== "missing" || extra < o.collected * 0.9) continue
      o.status = "late"
      o.coveredBy = r.ps[0]?.posted_on ?? null
      o.paid = o.collected
      r.covers.unshift({ m: o.m, amount: o.collected })
      r.paid -= o.collected
      extra -= o.collected
    }
  }
  const opened = rows.find((x) => x.m === open)
  const year = t.slice(0, 4)
  const ytd = rows.filter((r) => r.m.startsWith(year))
  const collectedYtd = ytd.reduce((s, r) => s + r.collected, 0)
  const paidYtd = payments.filter((p) => !p.fee && p.posted_on.startsWith(year)).reduce((s, p) => s + p.amount, 0)
    + Object.entries(elsewhere).filter(([m]) => m.startsWith(year)).reduce((s, [, v]) => s + v.amount, 0)
  const feesYtd = payments.filter((p) => p.fee && p.posted_on.startsWith(year)).reduce((s, p) => s + p.amount, 0)
  const openRows = rows.filter((r) => r.status === "open")
  const owedNow = openRows.reduce((s, r) => s + r.collected, 0)
  const missing = rows.filter((r) => r.status === "missing")
  // Over every filed month, so an overpayment in one month and a shortfall in another net out.
  const filed = rows.filter((r) => r.status !== "open")
  const balance = filed.reduce((s, r) => s + r.paid - r.collected, 0)

  const saveElsewhere = async (m: string, amount: number | null, note: string) => {
    const next = { ...elsewhere }
    if (amount === null) delete next[m]; else next[m] = { amount, note }
    try { await saveChecks({ ...d.settings.checks, tax_paid_elsewhere: next }); setEditing(null); await reload(); toast.success("Saved") }
    catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={`Collected in ${year}`} value={usd(collectedYtd)} sub="Sales tax in machine sales, both lines" />
        <Tile label={`Paid to DOR in ${year}`} value={usd(paidYtd)} sub={feesYtd ? `Plus ${usd(feesYtd)} in card fees` : "From Mercury"} />
        <Tile label="Owed now" value={usd(owedNow)} sub={openRows.length ? `${openRows.map((r) => monthLabel(r.m).split(" ")[0]).join(" + ")} · not filed yet` : "Nothing open"} />
        <Tile label="Next filing" value={taxBill ? shortDate(taxBill.next_due) : "—"} sub={taxBill ? `${daysBetween(t, taxBill.next_due)} days · ST-3 in GTC` : "Add the sales tax bill on Bills & debt"} tone={taxBill && daysBetween(t, taxBill.next_due) <= 3 ? "bad" : undefined} />
      </div>

      {missing.length > 0 && (
        <div className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" />
          <p>
            <b>No DOR payment found for {missing.map((r) => monthLabel(r.m).split(" ")[0] + " " + r.m.slice(0, 4)).join(", ")}</b> ({usd(missing.reduce((s, r) => s + r.collected, 0))} collected).
            If you paid these from another account or they were filed with no tax due, add them with <b>Paid elsewhere</b>. If not, check GTC: unfiled months add penalties and interest.
          </p>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>By month</CardTitle>
          <CardDescription>
            Tap a month to see it by machine. Each month is filed and paid by the 20th of the next month. "Paid" is what left Mercury in a tax category that next month. Collected comes from HaHa and VTM, so a small gap from your ST-3 is normal; a big one is worth a look on the <TextLink to="/money/ledger">Ledger</TextLink>.
           <b className={cn(Math.abs(balance) < 25 ? "text-success" : balance < 0 ? "text-warning" : "text-foreground")}>Across every filed month you've paid {usd(Math.abs(balance))} {balance >= 0 ? "more" : "less"} than collected.</b></CardDescription>
        </CardHeader>
        <CardContent className="px-0 md:px-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Mini markets</TableHead>
                <TableHead className="text-right">Nicotine</TableHead>
                <TableHead className="text-right">Collected</TableHead>
                <TableHead className="text-right">Paid to DOR</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.m} className="cursor-pointer align-top" onClick={(e) => { if (!(e.target as HTMLElement).closest("button, input")) setOpen(r.m) }}>
                  <TableCell className="font-medium"><Opener onOpen={() => setOpen(r.m)}>{monthLabel(r.m)}</Opener></TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{r.mini ? usd(r.mini) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{r.nic ? usd(r.nic) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(r.collected)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.paid ? usd(r.paid) : "—"}
                    {r.ps.filter((p) => !p.fee).map((p) => <span key={p.posted_on + p.amount} className="block text-xs text-muted-foreground">{shortDate(p.posted_on)}</span>)}
                    {elsewhere[r.m] && <span className="block text-xs text-muted-foreground">{usd(elsewhere[r.m].amount)} elsewhere{elsewhere[r.m].note ? ` · ${elsewhere[r.m].note}` : ""}</span>}
                    {r.fees > 0 && <span className="block text-xs text-muted-foreground">+ {usd(r.fees)} fee</span>}
                  </TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.status === "short" && "text-warning")}>{r.status === "open" || r.status === "missing" ? "—" : usd(r.paid - r.collected)}</TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      {r.status === "paid" && <Badge className="bg-success/15 text-success"><CircleCheck className="size-3" />Paid</Badge>}
                      {r.status === "short" && <Badge className="bg-warning/15 text-warning">Paid less</Badge>}
                      {r.status === "open" && <Badge className="bg-muted text-muted-foreground">Due {shortDate(r.due)}</Badge>}
                      {r.status === "missing" && <Badge className="bg-destructive/15 text-destructive">No payment found</Badge>}
                      {r.status === "late" && <Badge className="bg-warning/15 text-warning" title="Paid together with a later month's return">Paid with {r.coveredBy ? shortDate(r.coveredBy) : "a later"} payment</Badge>}
                      {(r.status === "missing" || elsewhere[r.m]) && editing !== r.m && (
                        <button type="button" onClick={() => setEditing(r.m)} className="text-xs text-primary underline underline-offset-2">{elsewhere[r.m] ? "Edit" : "Paid elsewhere"}</button>
                      )}
                      {editing === r.m && <ElsewhereForm init={elsewhere[r.m]} onSave={(a, n) => saveElsewhere(r.m, a, n)} onCancel={() => setEditing(null)} />}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell><Opener onOpen={() => setOpen("all")}>All time</Opener></TableCell>
                <TableCell className="text-right tabular-nums">{usd(rows.reduce((s, r) => s + r.mini, 0))}</TableCell>
                <TableCell className="text-right tabular-nums">{usd(rows.reduce((s, r) => s + r.nic, 0))}</TableCell>
                <TableCell className="text-right tabular-nums">{usd(rows.reduce((s, r) => s + r.collected, 0))}</TableCell>
                <TableCell className="text-right tabular-nums">{usd(rows.reduce((s, r) => s + r.paid, 0))}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>
      {open && <TaxDetail month={opened ? { ...opened, elsewhere: elsewhere[opened.m] } : null} days={opened ? days.filter((x) => monthStart(x.day) === opened.m) : days} machines={d.machines} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Opener({ onOpen, children }: { onOpen: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onOpen} className="flex items-center gap-1 text-left font-sans text-sm font-semibold normal-case tracking-normal underline decoration-primary underline-offset-4">{children}<ChevronRight className="size-4 shrink-0 text-primary" /></button>
}

function ElsewhereForm({ init, onSave, onCancel }: { init?: { amount: number; note: string }; onSave: (amount: number | null, note: string) => void; onCancel: () => void }) {
  const [amount, setAmount] = useState(init ? String(init.amount) : "")
  const [note, setNote] = useState(init?.note ?? "")
  const n = Number(amount)
  return (
    <div className="mt-1 w-48 space-y-1.5">
      <Input inputMode="decimal" placeholder="Amount paid (0 if none due)" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-8" />
      <Input placeholder="Note, e.g. personal card" value={note} onChange={(e) => setNote(e.target.value)} className="h-8" />
      <div className="flex gap-1.5">
        <Button size="sm" disabled={amount.trim() === "" || !Number.isFinite(n) || n < 0} onClick={() => onSave(n, note.trim())}>Save</Button>
        {init && <Button size="sm" variant="ghost" onClick={() => onSave(null, "")}>Remove</Button>}
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}
