import { useState } from "react"
import { Lock, LockOpen, Settings2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { supabase } from "@/ops/lib/supabase"
import { today } from "@/ops/lib/format"
import { useData, type Machine } from "@/ops/lib/api"
import { addMonths, closeMonth, closedMonths, expensesBetween, machinePnl, monthEnd, monthLabel, monthShort, monthStart, reopenMonth, usd, type Terms } from "@/ops/lib/money"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/ops/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"
import { selectCls, useMoney } from "@/ops/lib/moneyUi"

export default function Pnl() {
  const { d, reload } = useMoney()
  const t = today()
  const months = [3, 2, 1, 0].map((k) => addMonths(t, -k))
  const [month, setMonth] = useState(monthStart(t))
  const [vert, setVert] = useState("all")
  const [terms, setTerms] = useState(false)
  const [busy, setBusy] = useState(false)
  const closed = useData(closedMonths)
  const isCurrent = month === monthStart(t)
  const to = isCurrent ? t : monthEnd(month)
  const isClosed = closed.data?.has(month) ?? false
  const machines = d.machines.filter((m) => vert === "all" || m.kind === vert)
  const rows = machinePnl(machines, d.sales, d.terms, month, to, d.settings.sales_tax_rate, !isCurrent)
  const sum = (k: "gross" | "tax" | "net" | "cogs" | "fees" | "commission" | "contrib") => rows.reduce((s, r) => s + r[k], 0)
  const expenses = expensesBetween(d.txns, d.cats, month, to)
  const fixed = expenses.reduce((s, e) => s + e.amount, 0)
  const ranked = [...rows].filter((r) => r.hasSales).sort((a, b) => b.contrib - a.contrib)
  const max = Math.max(1, ...ranked.map((r) => Math.abs(r.contrib)))
  const missing = rows.reduce((s, r) => s + r.cogsMissing, 0)
  const noVtm = machines.some((m) => m.kind === "nicotine_tobacco") && !d.sales.some((s) => s.source === "vtm")

  const toggleClose = async () => {
    setBusy(true)
    try {
      if (isClosed) { await reopenMonth(month); toast(`${monthLabel(month)} reopened`, { description: "Its ledger lines can be changed again. The edit log keeps the history." }) }
      else { const all = machinePnl(d.machines, d.sales, d.terms, month, to, d.settings.sales_tax_rate, true); await closeMonth(month, { machines: all.map((r) => ({ machine_id: r.machine.id, name: r.machine.name, gross: r.gross, tax: r.tax, net: r.net, cogs: r.cogs, fees: r.fees, commission: r.commission, profit: r.contrib })), expenses, operating_profit: all.reduce((s, r) => s + r.contrib, 0) - fixed }); toast.success(`${monthLabel(month)} closed`, { description: "Its ledger lines are locked. Reopen it here if something needs fixing." }) }
      await closed.reload(); await reload()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup type="single" size="sm" value={month} onValueChange={(v) => v && setMonth(v)} className="rounded-lg border p-0.5">
          {months.map((m) => <ToggleGroupItem key={m} value={m} className="h-8 px-3 text-[11px] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{closed.data?.has(m) && <Lock className="size-3" />}{monthShort(m)}{m === monthStart(t) ? " · so far" : ""}</ToggleGroupItem>)}
        </ToggleGroup>
        <ToggleGroup type="single" size="sm" value={vert} onValueChange={(v) => v && setVert(v)} className="rounded-lg border p-0.5">
          {[["all", "All"], ["nicotine_tobacco", "Nicotine & Tobacco"], ["mini_market", "Mini market"]].map(([v, l]) => <ToggleGroupItem key={v} value={v} className="h-8 px-3 text-[11px] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{l}</ToggleGroupItem>)}
        </ToggleGroup>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={() => setTerms(true)}><Settings2 /> Machine terms</Button>
          {!isCurrent && <Button variant={isClosed ? "outline" : "default"} disabled={busy} onClick={toggleClose}>{busy ? <Spinner /> : isClosed ? <LockOpen /> : <Lock />} {isClosed ? "Reopen" : "Close"} {monthShort(month)}</Button>}
        </div>
      </div>

      {(noVtm || missing > 0) && (
        <p className="rounded-lg border border-dashed border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning">
          {noVtm && "Nicotine & Tobacco sales aren't connected yet (VTM), so those machines show $0. "}
          {missing > 0 && `${missing} units sold have no cost price in HaHa, so goods costs are a little low.`}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>By machine · {monthLabel(month)}</CardTitle>
          <CardDescription>Sales from HaHa{d.sales.some((s) => s.source === "vtm") ? " and VTM" : ""} · goods at cost price · venue terms applied</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Machine</TableHead><TableHead className="text-right">Gross</TableHead><TableHead className="text-right">Less tax</TableHead><TableHead className="text-right">Goods</TableHead><TableHead className="text-right">Venue</TableHead><TableHead className="text-right">Fees</TableHead><TableHead className="text-right">Profit</TableHead><TableHead className="text-right">Margin</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.machine.id}>
                  <TableCell><p className="font-semibold">{r.machine.name}</p><p className="text-[11px] text-muted-foreground">{r.machine.kind === "nicotine_tobacco" ? "Nicotine & Tobacco" : "Mini market"}</p></TableCell>
                  <TableCell className="text-right tabular-nums">{usd(r.gross)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{usd(r.net)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{usd(r.cogs)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{usd(r.commission)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{usd(r.fees)}</TableCell>
                  <TableCell className={cn("text-right font-semibold tabular-nums", r.contrib < 0 && "text-destructive")}>{usd(r.contrib)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.margin !== null && r.margin < 0.1 ? "text-warning" : "text-muted-foreground")}>{r.margin === null ? "—" : `${Math.round(r.margin * 100)}%`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow><TableCell className="font-semibold">Machines</TableCell><TableCell className="text-right">{usd(sum("gross"))}</TableCell><TableCell className="text-right">{usd(sum("net"))}</TableCell><TableCell className="text-right">{usd(sum("cogs"))}</TableCell><TableCell className="text-right">{usd(sum("commission"))}</TableCell><TableCell className="text-right">{usd(sum("fees"))}</TableCell><TableCell className="text-right font-bold">{usd(sum("contrib"))}</TableCell><TableCell /></TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Bottom line</CardTitle><CardDescription>{monthLabel(month)}{isCurrent ? " so far" : ""}{isClosed ? " · closed" : ""}</CardDescription>
            <CardAction><span className={cn("font-heading text-3xl font-bold", sum("contrib") - fixed < 0 ? "text-destructive" : "text-gold")}>{usd(sum("contrib") - fixed)}</span></CardAction></CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <div className="flex justify-between font-semibold"><span>Machine profit</span><span>{usd(sum("contrib"))}</span></div>
            {expenses.map((e) => <div key={e.id} className="flex justify-between text-muted-foreground"><span>{e.label}</span><span>−{usd(e.amount)}</span></div>)}
            {!expenses.length && <p className="text-xs text-muted-foreground">No business costs in the ledger for this month yet.</p>}
            <div className="flex justify-between border-t pt-2 font-semibold"><span>Operating profit</span><span>{usd(sum("contrib") - fixed)}</span></div>
            <p className="pt-2 text-xs text-muted-foreground">Stock purchases aren't counted again here: goods are costed per item sold. Loan payments, card payments and owner money show on Bills & debt and the ledger, not as costs.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Ranked</CardTitle><CardDescription>Profit per machine</CardDescription></CardHeader>
          <CardContent className="space-y-2.5">
            {!ranked.length && <p className="text-sm text-muted-foreground">No sales this month yet.</p>}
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
      {terms && <TermsDialog machines={d.machines} terms={d.terms} onClose={() => setTerms(false)} onSaved={async () => { setTerms(false); await reload() }} />}
    </div>
  )
}

const COMMISSION: [Terms["commission"], string][] = [["none", "No commission"], ["pct_net_sales", "% of sales less tax"], ["pct_profit", "% of profit"], ["pct_profit_min", "Greater of % of profit or a monthly minimum"]]

function TermsDialog({ machines, terms, onClose, onSaved }: { machines: Machine[]; terms: Map<string, Terms>; onClose: () => void; onSaved: () => Promise<void> }) {
  const [rows, setRows] = useState(() => machines.map((m) => {
    const t = terms.get(m.id)
    return { machine_id: m.id, name: m.name, commission: t?.commission ?? "none", pct: t ? String(Math.round(t.pct * 1000) / 10) : "", monthly_min: t?.monthly_min ? String(t.monthly_min) : "", processing_pct: t ? String(Math.round(t.processing_pct * 1000) / 10) : "", monthly_fee: t?.monthly_fee ? String(t.monthly_fee) : "", equipment_cost: t?.equipment_cost ? String(t.equipment_cost) : "" }
  }))
  const [busy, setBusy] = useState(false)
  const up = (i: number, k: string, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const save = async () => {
    setBusy(true)
    try {
      const { error } = await supabase.from("ops_money_machine_terms").upsert(rows.map((r) => ({
        machine_id: r.machine_id, commission: r.commission, pct: (Number(r.pct) || 0) / 100, monthly_min: Number(r.monthly_min) || 0,
        processing_pct: (Number(r.processing_pct) || 0) / 100, monthly_fee: Number(r.monthly_fee) || 0, equipment_cost: r.equipment_cost ? Number(r.equipment_cost) : null, updated_at: new Date().toISOString(),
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
