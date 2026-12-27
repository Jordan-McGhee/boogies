import { NavLink, Outlet } from "react-router-dom"
import { useRef, useState } from "react"
import { Camera, FileUp, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { LoadError, PageTitle } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { p } from "@/ops/lib/paths"
import { when, todayLong } from "@/ops/lib/format"
import { addReceipts, listProducts, loadMoney, needsAttention, syncNow, type MoneyCategory } from "@/ops/lib/money"
import { selectCls, type MoneyCtx } from "@/ops/lib/moneyUi"
import { useAiReview } from "@/ops/lib/ai"
import { LINKS, moneyBrief } from "@/ops/lib/aiData"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"


export function CatSelect({ cats, value, onChange, className, label = "Category" }: { cats: MoneyCategory[]; value: string | null; onChange: (v: string | null) => void; className?: string; label?: string }) {
  return (
    <select aria-label={label} className={cn(selectCls, className)} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Uncategorized</option>
      {cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
    </select>
  )
}

export function Tile({ label, value, sub, tone, children }: { label: string; value: string; sub: React.ReactNode; tone?: "warn" | "bad"; children?: React.ReactNode }) {
  return (
    <Card className="gap-2 py-4">
      <CardContent className="space-y-1.5 px-4">
        <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
        <p className={cn("font-heading text-3xl font-bold", tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground")}>{value}</p>
        <div className="text-xs text-muted-foreground">{sub}</div>
        {children}
      </CardContent>
    </Card>
  )
}

export function Bar({ pct, tone }: { pct: number; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full", tone === "bad" ? "bg-destructive" : tone === "warn" ? "bg-warning" : tone === "good" ? "bg-success" : "bg-gold")} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  )
}

/** Hidden file input + button that opens the camera on phones. */
export function ReceiptButton({ onDone, variant = "default" }: { onDone?: () => void; variant?: "default" | "outline" }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])]; e.target.value = ""
    if (!files.length) return
    setBusy(true)
    try {
      await addReceipts(files, "photo", await listProducts())
      toast.success(files.length === 1 ? "Receipt added" : `${files.length} receipts added`, { description: "Reading now. They'll show under Receipts to check in about a minute." })
      onDone?.()
    } catch (err) {
      toast.error("Couldn't upload", { description: err instanceof Error ? err.message : String(err) })
    } finally { setBusy(false) }
  }
  return (
    <>
      <input ref={ref} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={pick} />
      <Button variant={variant} disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Spinner /> : <Camera />} Add receipt</Button>
    </>
  )
}

const TABS = [
  { to: "/money", label: "Overview", end: true },
  { to: "/money/plan", label: "Plan" },
  { to: "/money/receipts", label: "Receipts" },
  { to: "/money/ledger", label: "Ledger" },
  { to: "/money/statements", label: "Statements" },
  { to: "/money/bills", label: "Bills & debt" },
  { to: "/money/pnl", label: "P&L" },
  { to: "/money/tax", label: "Tax" },
]

export default function MoneyShell() {
  const data = useData(loadMoney)
  const [syncing, setSyncing] = useState(false)
  const d = data.data
  const toCheck = d ? d.receipts.filter((r) => r.status === "review").length : 0
  const needs = d ? needsAttention(d.txns, d.cats).length : 0
  const stmts = d ? d.statements.filter((s) => s.status === "review").length : 0
  const ai = useAiReview("money", () => (d ? moneyBrief(d) : {}), LINKS.money)
  const sync = async () => {
    setSyncing(true)
    try {
      // The hourly sync only re-reads 4 days. Until the books have some history, read back 120.
      const backfill = !d || d.txns.length < 100 || d.sales.length < 200
      const r = await syncNow(backfill ? 120 : undefined)
      const errs = [r.mercury?.error && `Mercury: ${r.mercury.error}`, r.haha?.error && `HaHa: ${r.haha.error}`, r.vtm?.error && `VTM: ${r.vtm.error}`].filter(Boolean)
      if (errs.length) toast.error("Sync had a problem", { description: errs.join(" · ") })
      else toast.success(backfill ? "Synced the last 120 days" : "Synced", { description: r.mercury?.skipped ? `${r.mercury.skipped}. Sales are current.` : "Mercury, HaHa and VTM are current." })
      await data.reload()
    } catch (e) {
      toast.error("Couldn't sync", { description: e instanceof Error ? e.message : String(e) })
    } finally { setSyncing(false) }
  }
  return (
    <>
      <PageTitle title="Money" sub={<>{todayLong()}{d?.accounts.some((a) => a.balance_source === "mercury") && <> · Mercury synced {when(d.accounts.filter((a) => a.balance_source === "mercury").map((a) => a.balance_updated_at!).sort().pop()!)}</>}</>}>
        <div className="flex flex-wrap gap-2">
          {d && ai.button}
          <Button variant="outline" onClick={sync} disabled={syncing}>{syncing ? <Spinner /> : <RefreshCw />} Sync</Button>
          <Button variant="outline" asChild><NavLink to={p("/money/statements")}><FileUp /> Statement</NavLink></Button>
          <ReceiptButton onDone={data.reload} />
        </div>
      </PageTitle>
      <div className="no-print -mx-4 mb-6 overflow-x-auto px-4 md:mx-0 md:px-0">
        <nav className="flex w-max gap-1 rounded-xl border bg-card p-1">
          {TABS.map((t) => {
            const count = t.to.endsWith("receipts") ? toCheck : t.to.endsWith("ledger") ? needs : t.to.endsWith("statements") ? stmts : 0
            return (
              <NavLink key={t.to} to={p(t.to)} end={t.end} className={({ isActive }) => cn("flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 font-heading text-[15px] font-semibold uppercase tracking-wider",
                isActive ? "bg-gold text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {({ isActive }) => <>{t.label}{count > 0 && <span className={cn("rounded-full px-1.5 text-[11px] font-bold", isActive ? "bg-black/20" : "bg-secondary text-primary")}>{count}</span>}</>}
              </NavLink>
            )
          })}
        </nav>
      </div>
      {ai.panel}
      {data.error && <LoadError message={data.error} retry={data.reload} />}
      {!d && !data.error && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-28 rounded-xl" />)}</div>}
      {d && <Outlet context={{ d, reload: data.reload } satisfies MoneyCtx} />}
    </>
  )
}
