import { useMemo, useState } from "react"
import { ArrowDown, ArrowUp, AlertTriangle, CircleCheck, Info, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useData } from "@/ops/lib/api"
import { addDays, longDate, shortDate, today } from "@/ops/lib/format"
import { payBill, usd, type MoneyData } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { buildPlan, candidates, promoPace, readPlan, recentBillPayments, savePlan, undoBillPayment, type PlanItem, type PlanSettings } from "@/ops/lib/plan"
import { DatePicker } from "@/ops/components/DatePicker"
import { LoadError } from "@/ops/Layout"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"

const HINT: Record<PlanItem["kind"], string> = {
  must: "Must pay · never cut",
  setaside: "Already set aside · doesn't touch free cash",
  card: "Charged to a card · shows up on that card's bill",
  paydown: "Safe amount: keeps free cash at your floor now and in every week ahead",
}

export default function Plan() {
  const { d, reload } = useMoney()
  const pays = useData(recentBillPayments, [d])
  const [low, setLow] = useState(false)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const plan = useMemo(() => readPlan(d), [d])
  const res = useMemo(() => pays.data ? buildPlan(d, plan, pays.data, low ? 0.8 : 1) : null, [d, plan, pays.data, low])

  if (pays.error) return <LoadError message={pays.error} retry={pays.reload} />
  if (!res) return <div className="grid grid-cols-1 gap-4 lg:grid-cols-5"><Skeleton className="shimmer h-80 rounded-xl lg:col-span-3" /><Skeleton className="shimmer h-80 rounded-xl lg:col-span-2" /></div>

  const now = res.weeks[0]
  const thisWeek = [...now.items, ...now.paydowns].sort((a, b) => Number(!!a.paid) - Number(!!b.paid) || a.due.localeCompare(b.due))
  const worst = res.weeks.reduce((a, w) => (w.freeAfter - w.floor < a.freeAfter - a.floor ? w : a), res.weeks[0])
  const last = res.weeks[res.weeks.length - 1]
  const acct = new Map(d.accounts.map((a) => [a.id, a]))

  const tick = async (x: PlanItem, on: boolean) => {
    setBusy(x.key)
    try {
      if (x.kind === "paydown") {
        const paid = on
          ? [...plan.paid, { key: x.key, account_id: x.account!.id, amount: x.amount, paid_on: today() }]
          : plan.paid.filter((p) => p.key !== x.key)
        await savePlan(d, { ...plan, paid })
      } else if (on && x.bill) await payBill({ ...x.bill, next_due: x.due }, x.amount)
      else if (!on && x.payment) await undoBillPayment(x.payment)
      await reload()
      if (on) toast.success(`${x.what} marked paid`, { description: x.kind === "paydown" ? "Comes off the card balance now. Free cash catches up when Mercury shows it." : "Moved to its next due date." })
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(null) }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="self-start lg:col-span-3 lg:self-stretch">
          <CardHeader>
            <CardTitle>This week · Fri {shortDate(now.friday)}</CardTitle>
            <CardDescription>Pay these and tick them off. The plan is worked out again from your real balance every time Mercury syncs, so if sales come in light, Friday's paydown gets smaller by itself.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col divide-y">
            {!thisWeek.length && <p className="py-3 text-sm text-muted-foreground">Nothing due and no safe paydown this week. Hold the cash.</p>}
            {thisWeek.map((x) => (
              <label key={x.key} className="flex cursor-pointer items-center gap-3 py-3">
                {busy === x.key ? <Spinner className="size-5 text-primary" /> : <Checkbox className="size-5" checked={!!x.paid} disabled={!!busy || (x.paid && x.kind !== "paydown" && !x.payment)} onCheckedChange={(c) => tick(x, !!c)} aria-label={`Mark ${x.what} paid`} />}
                <div className={cn("min-w-0 flex-1", x.paid && "line-through opacity-50")}>
                  <p className="text-sm font-semibold">{x.what}{x.kind !== "paydown" && <span className="font-normal text-muted-foreground"> · {x.due < today() ? <span className="text-destructive">was due {longDate(x.due)}</span> : longDate(x.due)}</span>}</p>
                  <p className="text-xs text-muted-foreground">{x.paid ? `Paid ${longDate(x.paidOn!)}` : HINT[x.kind]}{x.bill?.autopay && !x.paid ? " · autopay" : ""}</p>
                </div>
                <span className={cn("font-heading text-lg font-bold tabular-nums", x.kind === "paydown" && "text-gold", x.kind === "card" && "text-muted-foreground")}>{usd(x.amount)}</span>
              </label>
            ))}
            <p className="mt-auto pt-3 text-sm">Free cash after Friday: <b className={cn(now.under ? "text-destructive" : "text-gold")}>{usd(now.freeAfter)}</b> <span className="text-muted-foreground">(floor {usd(now.floor, false)})</span></p>
          </CardContent>
        </Card>

        <Card className="self-start lg:col-span-2">
          <CardHeader>
            <CardTitle>The rules</CardTitle>
            <CardDescription>Change any of them and the plan reworks itself.</CardDescription>
            <CardAction><Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil /> Edit</Button></CardAction>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ol className="list-decimal space-y-2 pl-5">
              <li><b>Must-pays first, never cut:</b> every bill on <span className="whitespace-nowrap">Bills & debt</span>. Sales tax, commissions and the investor pool come out of what's set aside.</li>
              <li><b>Keep free cash at the floor:</b> <span className="text-gold font-semibold">{usd(d.settings.free_cash_floor, false)}</span>
                {plan.steps.filter((s) => s.from > today()).map((s) => <span key={s.from}>, then <span className="text-gold font-semibold">{usd(s.floor, false)}</span> from {shortDate(s.from)}</span>)}.</li>
              <li><b>Then pay down, in this order, on Fridays:</b>
                <ol className="mt-1.5 space-y-1.5">
                  {plan.targets.map((tg, i) => {
                    const a = acct.get(tg.account_id)
                    if (!a) return null
                    const pp = promoPace(a, now.balances[tg.account_id] ?? a.balance ?? 0, tg.carry)
                    return (
                      <li key={tg.account_id} className="flex gap-2">
                        <span className="text-gold font-heading font-bold">{i + 1}.</span>
                        <span><b>{a.name}</b> down to {tg.carry ? usd(tg.carry, false) : "$0"}{i > 0 && <span className="text-muted-foreground"> (keeps {usd(plan.cushion, false)} above the floor)</span>}
                          {pp && <span className="block text-xs text-muted-foreground">{a.rate_note ?? "0% promo"} · needs about {usd(pp.perMonth, false)}/mo to get there in time</span>}</span>
                      </li>
                    )
                  })}
                  {!plan.targets.length && <li className="text-muted-foreground">No cards picked. Tap Edit.</li>}
                </ol>
              </li>
            </ol>
            <div className="space-y-1 rounded-lg bg-secondary/50 p-3 text-xs text-muted-foreground">
              <p className="flex gap-2"><RefreshCw className="mt-0.5 size-3.5 shrink-0" />Worked out from your last 8 weeks:</p>
              <p className="pl-5.5">Cash in <b className="text-foreground">{usd(res.pace.cashIn, false)}/wk</b> · tax and commissions set aside <b className="text-foreground">{usd(res.pace.setAside, false)}/wk</b> · everyday spending <b className="text-foreground">{usd(res.pace.spend, false)}/wk</b>{plan.spend !== null && " (your number)"}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Next 8 weeks</CardTitle>
          <CardDescription>
            {worst.under
              ? <span className="text-destructive">Free cash dips to {usd(worst.freeAfter)} the week of {shortDate(worst.friday)}, under the {usd(worst.floor, false)} floor. No paydowns until it recovers.</span>
              : <>Tightest week: {shortDate(worst.friday)}, with {usd(worst.freeAfter)} free ({usd(worst.freeAfter - worst.floor, false)} over the floor).</>}
          </CardDescription>
          <CardAction>
            <ToggleGroup type="single" size="sm" value={low ? "low" : "base"} onValueChange={(v) => v && setLow(v === "low")} className="rounded-lg border p-0.5">
              <ToggleGroupItem value="base" className="h-7 px-2.5 text-[11px] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Usual sales</ToggleGroupItem>
              <ToggleGroupItem value="low" className="h-7 px-2.5 text-[11px] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Sales 20% low</ToggleGroupItem>
            </ToggleGroup>
          </CardAction>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-widest text-primary">
              {["Friday", "Cash in (est)", "Must-pays", "Paydowns", "Free cash after", ""].map((h) => <th key={h} className="pb-2 font-bold">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y">
              {res.weeks.map((w, i) => (
                <tr key={w.friday} className={cn(i === 0 && "bg-secondary/40")}>
                  <td className="py-2.5 font-semibold">{shortDate(w.friday)}{i === 0 && <span className="ml-2 text-xs text-muted-foreground">This week</span>}</td>
                  <td className="tabular-nums text-success">+{usd(w.cashIn, false)}</td>
                  <td className="tabular-nums" title={w.items.filter((x) => x.kind === "must").map((x) => `${x.what} ${usd(x.amount)}`).join("\n")}>{w.mustOut ? `−${usd(w.mustOut, false)}` : "—"}</td>
                  <td className="tabular-nums text-gold">{w.paydowns.length ? w.paydowns.map((p) => <span key={p.key} className="block">−{usd(p.amount, false)} <span className="text-xs text-muted-foreground">{p.account?.name.split(" ").slice(0, 2).join(" ")}</span></span>) : "—"}</td>
                  <td className={cn("font-heading text-base font-bold tabular-nums", w.under && "text-destructive")}>{usd(w.freeAfter, false)}<span className="ml-1 text-xs font-normal text-muted-foreground">/ {usd(w.floor, false)}</span></td>
                  <td>{w.under ? <Badge className="bg-destructive/15 text-destructive"><AlertTriangle className="size-3" /> Under floor</Badge> : <CircleCheck className="size-4 text-success" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" />
            <span>After 8 weeks: {plan.targets.map((tg) => `${acct.get(tg.account_id)?.name ?? "Card"} ${usd(last.balances[tg.account_id] ?? 0, false)}`).join(" · ") || "no cards picked"}.
              Cash in is an estimate from your average; each week's real payouts replace it as they land. Hover a must-pays number to see what's in it.</span></p>
        </CardContent>
      </Card>

      {editing && <RulesDialog d={d} plan={plan} spendAuto={res.pace.spendAuto} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); await reload() }} />}
    </div>
  )
}

function RulesDialog({ d, plan, spendAuto, onClose, onSaved }: { d: MoneyData; plan: PlanSettings; spendAuto: number; onClose: () => void; onSaved: () => Promise<void> }) {
    const [floor, setFloor] = useState(String(d.settings.free_cash_floor))
    const [steps, setSteps] = useState(plan.steps.map((s) => ({ from: s.from, floor: String(s.floor) })))
    const [cushion, setCushion] = useState(String(plan.cushion))
    const [spend, setSpend] = useState(plan.spend === null ? "" : String(plan.spend))
    const [targets, setTargets] = useState(plan.targets.map((t) => ({ account_id: t.account_id, carry: String(t.carry) })))
    const [saving, setSaving] = useState(false)
    const pickable = [...candidates(d.accounts), ...d.accounts.filter((a) => a.kind === "card" && a.credit_limit && !(a.balance && a.balance > 0))]
      .filter((a) => !targets.some((t) => t.account_id === a.id))
    const move = (i: number, by: number) => { const x = [...targets]; const [it] = x.splice(i, 1); x.splice(i + by, 0, it); setTargets(x) }
    const num = (s: string) => Math.max(0, Number(s.replace(/[$,]/g, "")) || 0)
    const save = async () => {
      setSaving(true)
      try {
        await savePlan(d, {
          ...plan,
          steps: steps.filter((s) => s.from).map((s) => ({ from: s.from, floor: num(s.floor) })),
          cushion: num(cushion),
          spend: spend.trim() === "" ? null : num(spend),
          targets: targets.map((t) => ({ account_id: t.account_id, carry: num(t.carry) })),
        }, num(floor))
        await onSaved()
        toast.success("Plan updated")
      } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
      finally { setSaving(false) }
    }
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[90svh] overflow-y-auto">
          <DialogHeader><DialogTitle>Plan rules</DialogTitle><DialogDescription>Paydowns go to the first card until it's at its carry, then the next.</DialogDescription></DialogHeader>
          <div className="grid gap-5">
            <div className="grid gap-2">
              <Label htmlFor="p-floor">Free cash floor</Label>
              <Input id="p-floor" inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} />
              {steps.map((s, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Change to</span>
                  <Input aria-label="New floor" inputMode="decimal" className="w-28" value={s.floor} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, floor: e.target.value } : x)))} />
                  <span className="text-muted-foreground">from</span>
                  <DatePicker label="Starting" value={s.from} min={today()} onChange={(v) => setSteps(steps.map((x, j) => (j === i ? { ...x, from: v } : x)))} />
                  <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => setSteps(steps.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              ))}
              <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setSteps([...steps, { from: addDays(today(), 30), floor: floor }])}><Plus /> Change the floor later</Button>
            </div>

            <div className="grid gap-2">
              <Label>Pay down, in this order</Label>
              {targets.map((t, i) => {
                const a = d.accounts.find((x) => x.id === t.account_id)
                return (
                  <div key={t.account_id} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
                    <span className="text-gold font-heading font-bold">{i + 1}.</span>
                    <div className="min-w-0 flex-1"><p className="truncate font-semibold">{a?.name}</p><p className="text-xs text-muted-foreground">{[a?.balance !== null && a?.balance !== undefined && `Owes ${usd(a.balance, false)}`, a?.rate_note].filter(Boolean).join(" · ")}</p></div>
                    <Label className="sr-only" htmlFor={`c-${t.account_id}`}>Carry</Label>
                    <span className="text-xs text-muted-foreground">down to</span>
                    <Input id={`c-${t.account_id}`} inputMode="decimal" className="w-20" value={t.carry} onChange={(e) => setTargets(targets.map((x, j) => (j === i ? { ...x, carry: e.target.value } : x)))} />
                    <Button size="icon" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                    <Button size="icon" variant="ghost" aria-label="Move down" disabled={i === targets.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                    <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => setTargets(targets.filter((_, j) => j !== i))}><Trash2 /></Button>
                  </div>
                )
              })}
              {pickable.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {pickable.map((a) => <Button key={a.id} size="sm" variant="outline" onClick={() => setTargets([...targets, { account_id: a.id, carry: "0" }])}><Plus /> {a.name}</Button>)}
                </div>
              )}
              <p className="text-xs text-muted-foreground">Cards with interest should usually go first. Of the 0% cards, pay the one whose promo ends soonest first.</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="p-cush">Cushion before card 2+</Label><Input id="p-cush" inputMode="decimal" value={cushion} onChange={(e) => setCushion(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="p-spend">Everyday spending / wk</Label><Input id="p-spend" inputMode="decimal" value={spend} placeholder={`Auto: ${usd(spendAuto, false)}`} onChange={(e) => setSpend(e.target.value)} /></div>
            </div>
            <p className="-mt-3 text-xs text-muted-foreground">Leave spending blank to use the last 8 weeks of stock and costs paid from Mercury.</p>
          </div>
          <DialogFooter><Button disabled={saving} onClick={save}>{saving && <Spinner />} Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }
