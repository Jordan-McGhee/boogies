import { useEffect, useRef, useState } from "react"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"
import { BookOpen, CalendarRange, ChartNoAxesCombined, CreditCard, FileText, FolderOpen, Handshake, History, ListChecks, Lock, Percent, ReceiptText, RefreshCw, Upload, type LucideIcon } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { LoadError, PageTitle } from "@/ops/Layout"
import { PageActions, PageMenu } from "@/ops/components/PageMenu"
import type { SubPage } from "@/ops/components/SubPages"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { useAiReview } from "@/ops/lib/ai"
import { LINKS, moneyBrief } from "@/ops/lib/aiData"
import { useData } from "@/ops/lib/api"
import { startDrop, useDrop, working } from "@/ops/lib/drop"
import { ANY_FILE, useFileDrop } from "@/ops/lib/fileDrop"
import { todayLong } from "@/ops/lib/format"
import { BOOKS_START, loadMoney, monthLabel, syncNow, type MoneyCategory } from "@/ops/lib/money"
import { type MoneyCtx } from "@/ops/lib/moneyUi"
import { p } from "@/ops/lib/paths"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { InfoTip } from "@/ops/ui/tooltip"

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

const TABS: { to: string; label: string; icon: LucideIcon; end?: boolean; also?: string[]; sub?: SubPage[] }[] = [
  { to: "/money", label: "Plan", icon: CalendarRange, end: true },
  { to: "/money/ledger", label: "Ledger", icon: BookOpen, sub: [
    { to: "/money/check", label: "Check off updates", icon: ListChecks },
    { to: "/money/ledger?show=before", label: `Before ${monthLabel(BOOKS_START).split(" ")[0]}`, icon: History },
  ] },
  { to: "/money/bills", label: "Bills & debt", icon: CreditCard },
  { to: "/money/pnl", label: "P&L", icon: ChartNoAxesCombined },
  { to: "/money/tax", label: "Sales tax", icon: Percent },
  { to: "/money/investors", label: "Investors", icon: Handshake, sub: [{ to: "/money/investors/report", label: "Monthly report", icon: FileText }] },
  { to: "/money/records", label: "Records", icon: FolderOpen, also: ["/money/drop"], sub: [
    { to: "/money/close", label: "Month close", icon: Lock },
    { to: "/money/records/receipts", label: "All receipts", icon: ReceiptText },
  ] },
]

export default function MoneyShell() {
  const data = useData(loadMoney)
  const [syncing, setSyncing] = useState(false)
  const d = data.data
  const { pathname } = useLocation()
  const go = useNavigate()
  const drop = useDrop()
  const { reload } = data
  // Files keep filing while other pages are open. Each one that lands brings the numbers up to date.
  const seen = useRef(drop.filed)
  useEffect(() => { if (drop.filed !== seen.current) { seen.current = drop.filed; void reload() } }, [drop.filed, reload])
  // Files can be dropped anywhere on the Money pages.
  const { over, bind } = useFileDrop({ accept: ANY_FILE, disabled: !d?.filesReady, onFiles: (files) => { startDrop(files); go(p("/money/drop")) } })
  const busy = drop.items.filter(working).length
  const toCheck = d ? d.updates.length + d.receipts.filter((r) => r.status === "review").length : 0
  const unfiled = d ? d.statements.filter((s) => s.status === "review" || s.status === "error").length : 0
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
  // The Plan and Drop pages have their own, bigger one.
  const hasOwn = pathname === p("/money/drop") || pathname.replace(/\/$/, "") === p("/money")
  return (
    <div {...bind} className={cn("min-h-[70svh] rounded-xl", over && "outline-2 outline-offset-8 outline-dashed outline-primary")}>
      <PageTitle title="Money" sub={todayLong()}>
        <PageActions main={!hasOwn && <Button asChild><Link to={p("/money/drop")}>{busy ? <Spinner /> : <Upload />} {busy ? `Filing ${busy}` : "Drop files"}</Link></Button>}>
          {d && ai.button}
          <Button variant="outline" onClick={sync} disabled={syncing}>{syncing ? <Spinner /> : <RefreshCw />} Sync</Button>
        </PageActions>
      </PageTitle>
      <PageMenu tabs={TABS.map((t) => ({ ...t, count: t.to === "/money/ledger" ? toCheck : t.to === "/money/records" ? unfiled : 0 }))} />
      {ai.panel}
      {data.error && <LoadError message={data.error} retry={data.reload} />}
      {!d && !data.error && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="shimmer h-64 rounded-xl" />)}</div>}
      {d && <Outlet context={{ d, reload: data.reload } satisfies MoneyCtx} />}
    </div>
  )
}
