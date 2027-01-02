// Small pieces shared by the Money pages and Home.
import { useState } from "react"
import { AlertTriangle, CalendarClock, CircleCheck, FileWarning, Receipt as ReceiptIcon, Wallet } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { addDays, shortDate, today } from "@/ops/lib/format"
import { overview, saveChecks, usd, type MoneyData, type NeedIcon } from "@/ops/lib/money"
import { booksChecks, healthScore } from "@/ops/lib/score"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Checkbox } from "@/ops/ui/checkbox"
import { Input } from "@/ops/ui/input"
import { Spinner } from "@/ops/ui/spinner"
import { TooltipProvider } from "@/ops/ui/tooltip"
import { Bar, Tile } from "./parts"

export function DueBadge({ days }: { days: number }) {
  return <Badge className={cn("min-w-12 justify-center", days < 0 || days <= 3 ? "bg-destructive/15 text-destructive" : days <= 14 ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground")}>{days < 0 ? "late" : days === 0 ? "today" : `${days}d`}</Badge>
}

/** Home's money strip: the same figures the Plan page shows. */
export function MoneyTiles({ d }: { d: MoneyData }) {
  const o = overview(d)
  const noBank = !d.accounts.some((a) => a.kind === "bank" && a.balance !== null)
  const score = healthScore(d)
  const tone = o.cardPct === null ? undefined : o.cardPct >= 0.9 ? "bad" : o.cardPct >= 0.5 ? "warn" : undefined
  return (
    <TooltipProvider>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile label="In Mercury" value={noBank ? "—" : usd(o.cash)} sub={noBank ? "Press Sync to load Mercury" : "Bank balance now"} />
        <Tile label="Not yours yet" value={usd(o.setAside)} sub="Owed out of that balance"
          info={<>Sales tax {usd(o.salesTax)}, commissions {usd(o.commissions)}, investor pool {usd(o.investorPool)}{o.teamOwed ? `, restocker pay ${usd(o.teamOwed)}` : ""}{o.held ? `, paid but not cleared ${usd(o.held)}` : ""}</>} />
        <Tile label="Safe to spend" value={noBank ? "—" : usd(Math.max(0, o.safe))} sub={o.safe < 0 ? `${usd(-o.safe)} short of your floor` : `After bills due by ${shortDate(addDays(today(), 14))} and your floor`} tone={noBank ? undefined : o.safe < 0 ? "bad" : undefined}
          info={<>In Mercury, less what isn't yours yet, less {usd(o.billsSoon)} of bills due in 14 days, less your {usd(o.floor, false)} floor.</>} />
        <Tile label="Card use" value={o.cardPct === null ? "—" : `${Math.round(o.cardPct * 100)}%`} sub={o.cardPct === null ? "Add card limits on Bills & debt" : `${usd(o.cardUsed)} of ${usd(o.cardLimit)}`} tone={tone}>
          {o.cardPct !== null && <Bar pct={o.cardPct * 100} tone={tone ?? "good"} />}
        </Tile>
        <Tile label="Health score" value={score.total === null ? "—" : String(score.total)} sub={score.band ?? "Needs more data"} tone={score.total !== null && score.total < 50 ? "warn" : undefined} />
      </div>
    </TooltipProvider>
  )
}

const ICON: Record<NeedIcon, React.ReactNode> = {
  alert: <AlertTriangle className="text-destructive" />, wallet: <Wallet className="text-destructive" />, receipt: <ReceiptIcon className="text-primary" />,
  "receipt-bad": <ReceiptIcon className="text-destructive" />, file: <FileWarning className="text-primary" />, "file-muted": <FileWarning className="text-muted-foreground" />,
  calendar: <CalendarClock className="text-warning" />, paid: <CircleCheck className="text-success" />,
}
export function NeedIconView({ kind }: { kind: NeedIcon }) { return <span className="[&>svg]:size-5">{ICON[kind]}</span> }

/** Fixed costs drive four of the eight areas, so the owner can set the real monthly number. */
export function FixedCosts({ d, reload, score }: { d: MoneyData; reload: () => Promise<void>; score: ReturnType<typeof healthScore> }) {
  const [v, setV] = useState(score.fixedIsSet ? String(score.fixed) : "")
  const [busy, setBusy] = useState(false)
  const save = async (clear?: boolean) => {
    setBusy(true)
    try {
      const n = Number(v.replace(/[$,]/g, ""))
      await saveChecks({ ...d.settings.checks, fixed_monthly: clear || !n ? null : n })
      if (clear) setV("")
      await reload()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <div className={cn("rounded-lg border p-3", !score.fixedIsSet && "border-warning/40 bg-warning/5")}>
      <p className="mb-1 text-2xs font-bold uppercase tracking-widest text-primary">Fixed costs per month</p>
      <p className="mb-2 text-xs text-muted-foreground">
        {score.fixedIsSet
          ? <>Using your number. The ledger alone shows {score.ledgerFixed === null ? "too little history" : `${usd(score.ledgerFixed, false)}/mo`}.</>
          : <span className="text-warning">Using the ledger only ({score.ledgerFixed === null ? "too little history" : `${usd(score.ledgerFixed, false)}/mo`}). It misses fees taken out of payouts, restock labor and the {score.uncategorized} uncategorized costs, so Liquidity, Cash generation, Debt load and New commitments score too high. Enter your real monthly number.</span>}
      </p>
      <div className="flex gap-2">
        <Input aria-label="Fixed costs per month" inputMode="decimal" placeholder="e.g. 1,800" value={v} onChange={(e) => setV(e.target.value)} className="h-9" />
        <Button size="sm" className="h-9" disabled={busy || !v.trim()} onClick={() => save()}>{busy ? <Spinner /> : "Save"}</Button>
        {score.fixedIsSet && <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => save(true)}>Use ledger</Button>}
      </div>
    </div>
  )
}

export function BooksChecklist({ d, reload }: { d: MoneyData; reload: () => Promise<void> }) {
  const checks = booksChecks(d)
  const manual: Record<string, (on: boolean) => Record<string, unknown>> = {
    inventory: (on) => ({ inventory_counted_on: on ? today() : null }),
    autopay: (on) => ({ autopay: on }),
    tax: (on) => ({ sales_tax_squared: on }),
  }
  const toggle = async (key: string, on: boolean) => {
    try { await saveChecks({ ...d.settings.checks, ...manual[key](on) }); await reload() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }
  return (
    <div className="rounded-lg border bg-secondary/40 p-3">
      <p className="mb-2 text-2xs font-bold uppercase tracking-widest text-primary">Books checklist</p>
      {checks.map((c) => (
        <label key={c.key} className={cn("flex items-start gap-2 py-1 text-sm", manual[c.key] ? "cursor-pointer" : "")}>
          <Checkbox className="mt-0.5" checked={c.passed} disabled={!manual[c.key]} onCheckedChange={(v) => manual[c.key] && toggle(c.key, !!v)} />
          <span className="flex-1">{c.label}{!c.passed && <span className="block text-xs text-muted-foreground">{c.fix}</span>}</span>
        </label>
      ))}
    </div>
  )
}
