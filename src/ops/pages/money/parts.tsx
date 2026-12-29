import { SelectMenu } from "@/ops/components/SelectMenu"
import { InfoTip } from "@/ops/ui/tooltip"
import { NavLink, Outlet } from "react-router-dom"
import { useRef, useState } from "react"
import { BookOpen, CalendarRange, Camera, ChartNoAxesCombined, CreditCard, FileText, FileUp, LayoutDashboard, Percent, Receipt, RefreshCw, type LucideIcon } from "lucide-react"
import { PageActions, PageMenu } from "@/ops/components/PageMenu"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { LoadError, PageTitle } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { p } from "@/ops/lib/paths"
import { PHOTOS_PDF, useFileDrop } from "@/ops/lib/fileDrop"
import { when, todayLong } from "@/ops/lib/format"
import { addReceipts, listProducts, loadMoney, needsAttention, syncNow, type MoneyCategory } from "@/ops/lib/money"
import { type MoneyCtx } from "@/ops/lib/moneyUi"
import { useAiReview } from "@/ops/lib/ai"
import { LINKS, moneyBrief } from "@/ops/lib/aiData"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"


export function CatSelect({ cats, value, onChange, className, label = "Category" }: { cats: MoneyCategory[]; value: string | null; onChange: (v: string | null) => void; className?: string; label?: string }) {
  return (
    <SelectMenu aria-label={label} className={className} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Uncategorized</option>
      {cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
    </SelectMenu>
  )
}

export function Tile({ label, value, sub, tone, info, children }: { label: string; value: string; sub: React.ReactNode; tone?: "warn" | "bad"; info?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <Card className="gap-2 py-4">
      <CardContent className="space-y-1.5 px-3.5 md:px-4">
        <p className="flex items-center gap-1.5 text-2xs font-bold uppercase tracking-widest text-muted-foreground">{label}{info && <InfoTip label={`About ${label}`}>{info}</InfoTip>}</p>
        <p className={cn("font-heading text-2xl font-bold md:text-3xl", tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground")}>{value}</p>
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

/** Hidden file input + button that opens the camera on phones. Receipts can also be dropped on the button. */
export function ReceiptButton({ onDone, variant = "default" }: { onDone?: () => void; variant?: "default" | "outline" }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const add = async (files: File[]) => {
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
  const { over, bind } = useFileDrop({ accept: PHOTOS_PDF, onFiles: add, disabled: busy })
  return (
    <>
      <input ref={ref} type="file" accept={PHOTOS_PDF} multiple className="hidden" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void add(f) }} />
      <Button {...bind} variant={variant} disabled={busy} className={cn(over && "ring-2 ring-primary ring-offset-2 ring-offset-background")} onClick={() => ref.current?.click()}>{busy ? <Spinner /> : <Camera />} Add receipt</Button>
    </>
  )
}

const TABS: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: "/money", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/money/plan", label: "Plan", icon: CalendarRange },
  { to: "/money/receipts", label: "Receipts", icon: Receipt },
  { to: "/money/ledger", label: "Ledger", icon: BookOpen },
  { to: "/money/statements", label: "Statements", icon: FileText },
  { to: "/money/bills", label: "Bills & debt", icon: CreditCard },
  { to: "/money/pnl", label: "P&L", icon: ChartNoAxesCombined },
  { to: "/money/tax", label: "Tax", icon: Percent },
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
        <PageActions main={<ReceiptButton onDone={data.reload} />}>
          {d && ai.button}
          <Button variant="outline" onClick={sync} disabled={syncing}>{syncing ? <Spinner /> : <RefreshCw />} Sync</Button>
          <Button variant="outline" asChild><NavLink to={p("/money/statements")}><FileUp /> Statement</NavLink></Button>
        </PageActions>
      </PageTitle>
      <PageMenu tabs={TABS.map((t) => ({ ...t, count: t.to.endsWith("receipts") ? toCheck : t.to.endsWith("ledger") ? needs : t.to.endsWith("statements") ? stmts : 0 }))} />
      {ai.panel}
      {data.error && <LoadError message={data.error} retry={data.reload} />}
      {!d && !data.error && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-28 rounded-xl" />)}</div>}
      {d && <Outlet context={{ d, reload: data.reload } satisfies MoneyCtx} />}
    </>
  )
}
