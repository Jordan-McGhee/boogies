// Plan rules: the floor, which cards to pay down first, spending and how often each account is visited.
import { useState } from "react"
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { addDays, today } from "@/ops/lib/format"
import { usd, type MoneyData } from "@/ops/lib/money"
import { candidates, savePlan, type PlanSettings } from "@/ops/lib/plan"
import type { Visit } from "@/ops/lib/restock"
import { DatePicker } from "@/ops/components/DatePicker"
import { Button } from "@/ops/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"

export function RulesDialog({ d, plan, spendAuto, minis, onClose, onSaved }: { d: MoneyData; plan: PlanSettings; spendAuto: number; minis: Visit[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [floor, setFloor] = useState(String(d.settings.free_cash_floor))
  const [steps, setSteps] = useState(plan.steps.map((s) => ({ from: s.from, floor: String(s.floor) })))
  const [cushion, setCushion] = useState(String(plan.cushion))
  const [spend, setSpend] = useState(plan.spend === null ? "" : String(plan.spend))
  const [targets, setTargets] = useState(plan.targets.map((t) => ({ account_id: t.account_id, carry: String(t.carry) })))
  const [every, setEvery] = useState<Record<string, string>>(Object.fromEntries(minis.map((v) => [v.id, v.set && v.every ? String(v.every) : ""])))
  const [saving, setSaving] = useState(false)
  const pickable = [...candidates(d.accounts), ...d.accounts.filter((a) => a.kind === "card" && a.credit_limit && !(a.balance && a.balance > 0))]
    .filter((a) => !targets.some((t) => t.account_id === a.id))
  const move = (i: number, by: number) => { const x = [...targets]; const [it] = x.splice(i, 1); x.splice(i + by, 0, it); setTargets(x) }
  const num = (s: string) => Math.max(0, Number(s.replace(/[$,]/g, "")) || 0)
  const save = async () => {
    setSaving(true)
    try {
      // Blank goes back to the usual gap between past visits.
      const cadence = { ...((d.settings.checks.cadence ?? {}) as Record<string, number>) }
      for (const v of minis) { const n = Math.round(num(every[v.id] ?? "")); if (n > 0) cadence[v.id] = n; else delete cadence[v.id] }
      await savePlan({ ...d, settings: { ...d.settings, checks: { ...d.settings.checks, cadence } } }, {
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
        <DialogHeader><DialogTitle>Plan rules</DialogTitle><DialogDescription>Change one and every page works its numbers out again.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-5">
          <div className="grid grid-cols-1 gap-2">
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

          <div className="grid grid-cols-1 gap-2">
            <Label>Pay down, in this order</Label>
            {targets.map((t, i) => {
              const a = d.accounts.find((x) => x.id === t.account_id)
              return (
                <div key={t.account_id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border p-2 text-sm">
                  <span className="text-gold font-heading font-bold">{i + 1}.</span>
                  <div className="min-w-0 flex-1 max-sm:basis-[85%]"><p className="truncate font-semibold">{a?.name}</p><p className="text-xs text-muted-foreground">{[a?.balance !== null && a?.balance !== undefined && `Owes ${usd(a.balance, false)}`, a?.rate_note].filter(Boolean).join(" · ")}</p></div>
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
          <p className="-mt-3 text-xs text-muted-foreground">Leave spending blank to use what sells now plus your usual costs.</p>

          {minis.length > 0 && (
            <div className="grid grid-cols-1 gap-2">
              <Label>Days between mini market visits</Label>
              {minis.map((v) => (
                <div key={v.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{v.name}</span>
                  <Input aria-label={`Days between ${v.name} visits`} inputMode="numeric" className="w-28" value={every[v.id] ?? ""} placeholder={v.set || !v.every ? "Auto" : `Auto: ${v.every}`} onChange={(e) => setEvery({ ...every, [v.id]: e.target.value })} />
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Leave one blank to use the usual gap between your past visits.</p>
            </div>
          )}
        </div>
        <DialogFooter><Button disabled={saving} onClick={save}>{saving && <Spinner />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
