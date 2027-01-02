// One month of sales tax (or all of it): by machine, then by day, and the payments that covered it.
import { useState } from "react"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { longDate, plural, shortDate } from "@/ops/lib/format"
import { monthLabel, usd, type SalesDay } from "@/ops/lib/money"
import type { Machine } from "@/ops/lib/api"
import { TextLink } from "@/ops/components/TextLink"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/ops/ui/sheet"

export type TaxDay = Pick<SalesDay, "machine_id" | "day" | "source" | "gross"> & { tax: number; /** Worked out from the tax rate: VTM had none on it. */ guess: boolean }
export type TaxPay = { posted_on: string; amount: number; description: string; fee: boolean }
export type TaxMonth = {
  m: string; collected: number; paid: number; due: string; status: string; ps: TaxPay[]
  /** Paid inside a later payment, on this day. */ coveredBy: string | null
  /** Older months this month's payment also covered. */ covers: { m: string; amount: number }[]
  elsewhere?: { amount: number; note: string }
}
type Sum = { gross: number; tax: number; /** Real sales with no tax on them. */ untaxed: number; guess: number }

const add = (xs: TaxDay[]): Sum => xs.reduce((s, x) => ({ gross: s.gross + x.gross, tax: s.tax + x.tax, untaxed: s.untaxed + (x.tax === 0 && x.gross >= 1 ? x.gross : 0), guess: s.guess + (x.guess ? x.tax : 0) }), { gross: 0, tax: 0, untaxed: 0, guess: 0 })
const rate = (s: Sum) => (s.gross - s.tax > 0 ? `${((s.tax / (s.gross - s.tax)) * 100).toFixed(1)}%` : "—")
const group = <K,>(xs: TaxDay[], key: (x: TaxDay) => K) => { const g = new Map<K, TaxDay[]>(); for (const x of xs) g.set(key(x), [...(g.get(key(x)) ?? []), x]); return g }
const COLS = "grid grid-cols-[minmax(0,1fr)_5rem_4.5rem] items-baseline gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_3.5rem_5.5rem]"

export function TaxDetail({ month, days, machines, onClose }: { month: TaxMonth | null; days: TaxDay[]; machines: Machine[]; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const name = new Map(machines.map((m) => [m.id, m.name]))
  const sold = days.filter((x) => x.gross > 0 || x.tax > 0)
  const all = add(sold)
  const rows = [...group(sold, (x) => x.machine_id)].map(([id, xs]) => ({ id, name: name.get(id) ?? "Removed machine", nicotine: xs[0].source === "vtm", xs, ...add(xs) })).sort((a, b) => b.tax - a.tax)
  const own = month?.ps.filter((p) => !p.fee) ?? [], fees = month?.ps.filter((p) => p.fee) ?? []
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader className="border-b p-5 pr-12">
          <SheetTitle className="font-heading text-xl font-bold uppercase tracking-wider">{month ? monthLabel(month.m) : "All time"}</SheetTitle>
          <SheetDescription>{usd(all.tax)} collected on {usd(all.gross - all.tax)} of sales before tax</SheetDescription>
        </SheetHeader>

        <section className="p-5">
          <h3 className="font-heading text-sm font-bold uppercase tracking-wider">By machine</h3>
          <p className="mt-1 text-xs text-muted-foreground">Tap a machine to see it {month ? "day by day" : "month by month"}.</p>
          {rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No sales yet.</p> : (
            <div className="mt-3 text-sm">
              <div className={cn(COLS, "border-b pb-2 text-xs text-muted-foreground")}><span>Machine</span><span className="text-right">Before tax</span><span className="text-right max-sm:hidden">Rate</span><span className="text-right">Tax</span></div>
              {rows.map((r) => {
                const on = open === r.id
                const parts = [...group(r.xs, (x) => (month ? x.day : x.day.slice(0, 7) + "-01"))].sort((a, b) => b[0].localeCompare(a[0]))
                return (
                  <div key={r.id} className="border-b">
                    <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.id)} className={cn(COLS, "w-full py-3 text-left font-sans text-sm normal-case tracking-normal hover:bg-muted/40")}>
                      <span className="flex min-w-0 items-start gap-1.5">
                        <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-primary transition-transform", on && "rotate-90")} />
                        <span className="min-w-0"><span className="block truncate font-semibold">{r.name}</span><span className="block text-xs text-muted-foreground">{r.nicotine ? "Nicotine" : "Mini market"}<span className="sm:hidden">, {rate(r)}</span></span></span>
                      </span>
                      <span className="text-right tabular-nums text-muted-foreground">{usd(r.gross - r.tax)}</span>
                      <span className="text-right tabular-nums text-muted-foreground max-sm:hidden">{rate(r)}</span>
                      <span className="text-right font-semibold tabular-nums">{usd(r.tax)}</span>
                    </button>
                    {on && (
                      <div className="pb-3 text-xs text-muted-foreground">
                        {parts.map(([k, xs]) => { const s = add(xs); return (
                          <div key={k} className={cn(COLS, "py-1")}><span className="pl-5.5">{month ? longDate(k) : monthLabel(k)}</span><span className="text-right tabular-nums">{usd(s.gross - s.tax)}</span><span className="text-right tabular-nums max-sm:hidden">{rate(s)}</span><span className="text-right tabular-nums text-foreground">{usd(s.tax)}</span></div>
                        ) })}
                      </div>
                    )}
                  </div>
                )
              })}
              <div className={cn(COLS, "pt-3 font-semibold")}><span>Total</span><span className="text-right tabular-nums">{usd(all.gross - all.tax)}</span><span className="text-right tabular-nums max-sm:hidden">{rate(all)}</span><span className="text-right tabular-nums">{usd(all.tax)}</span></div>
            </div>
          )}
          {all.guess >= 0.01 && <p className="mt-3 text-xs text-warning">{usd(all.guess)} of this is an estimate. VTM didn't record tax on some sales, so ops worked it out from your tax rate.</p>}
          {all.untaxed > 0 && <p className="mt-3 text-xs text-warning">{usd(all.untaxed)} of sales had no tax recorded on them.</p>}
        </section>

        {month && (
          <section className="border-t p-5 text-sm">
            <h3 className="font-heading text-sm font-bold uppercase tracking-wider">Paid to DOR</h3>
            <div className="mt-2 divide-y">
              {month.coveredBy && <Row label={`Part of the ${shortDate(month.coveredBy)} payment`} sub="Paid together with other months" amount={usd(month.paid)} />}
              {!month.coveredBy && own.map((p, i) => <Row key={i} label={longDate(p.posted_on)} sub={p.description} amount={usd(p.amount)} />)}
              {month.covers.map((c) => <Row key={c.m} label={`Also covered ${monthLabel(c.m)}`} sub="Matched by ops and taken off this month" amount={`−${usd(c.amount)}`} />)}
              {month.elsewhere && <Row label="Paid elsewhere" sub={month.elsewhere.note || "Added by you"} amount={usd(month.elsewhere.amount)} />}
              {fees.map((p, i) => <Row key={`f${i}`} label={`Service fee, ${shortDate(p.posted_on)}`} sub="Not counted as tax" amount={usd(p.amount)} muted />)}
              {!own.length && !month.coveredBy && !month.elsewhere && <p className="py-3 text-muted-foreground">{month.status === "open" ? `Nothing paid yet. Due ${shortDate(month.due)}.` : "No payment found in Mercury."}</p>}
              {month.paid > 0 && Math.abs(month.paid - month.collected) >= 0.01 && <Row label={month.paid >= month.collected ? "Paid over what was collected" : "Paid under what was collected"} amount={usd(Math.abs(month.paid - month.collected))} />}
            </div>
            {own.length > 0 && <p className="mt-3 text-xs text-muted-foreground">{plural(own.length, "payment")} from Mercury. <TextLink to="/money/ledger">Open the Ledger</TextLink></p>}
          </section>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Row({ label, sub, amount, muted }: { label: string; sub?: string; amount: string; muted?: boolean }) {
  return <div className="flex items-start justify-between gap-3 py-3"><div className="min-w-0"><p className={cn("font-semibold", muted && "text-muted-foreground")}>{label}</p>{sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}</div><span className={cn("shrink-0 font-semibold tabular-nums", muted && "text-muted-foreground")}>{amount}</span></div>
}
