// Month close: four steps, then the month is locked with a copy of its P&L.
import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { CircleCheck, Lock } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { LoadError } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { closeSteps, loadClose, lockMonth, monthProfit, monthRows, owedFor } from "@/ops/lib/closing"
import { shortDate, today, tsDay } from "@/ops/lib/format"
import { addMonths, monthEnd, monthLabel, monthShort, monthStart, reopenMonth, usd } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { p } from "@/ops/lib/paths"
import { lockedFor } from "@/ops/lib/venue"
import { FilterMenu } from "@/ops/components/Filters"
import { TextLink } from "@/ops/components/TextLink"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"

export default function Close() {
  const { d, reload } = useMoney()
  const [q, setQ] = useSearchParams()
  const cur = monthStart(today())
  const asked = q.get("month")
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && `${asked}-01` <= cur ? `${asked}-01` : addMonths(cur, -1)
  const data = useData(() => loadClose(d, month), [d, month])
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const x = data.data?.month === month ? data.data : null
  const steps = x ? closeSteps(x) : []
  const open = steps.filter((s) => !s.done)
  const over = monthEnd(month) < today()
  const run = async (what: () => Promise<void>, said: string) => {
    setBusy(true)
    try { await what(); toast.success(said); setSure(false); await reload() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) }) }
    finally { setBusy(false) }
  }
  const rows = x ? monthRows(x) : []
  const owed = x ? owedFor(x.contracts, month) : []
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-heading text-2xl font-bold uppercase">Close {monthLabel(month)}</h2><p className="text-sm text-muted-foreground">{x?.closedAt ? `Closed ${shortDate(tsDay(x.closedAt))}. Its lines are locked.` : x ? (open.length ? `${open.length} of 4 steps left.` : "Everything is done. Lock it.") : "Checking"}</p></div>
        <FilterMenu ordered label="Month" value={month} onPick={(m) => { setSure(false); setQ({ month: m.slice(0, 7) }, { replace: true }) }} options={Array.from({ length: 8 }, (_, i) => addMonths(cur, -i - 1)).map((m) => [m, `${monthShort(m)} ${m.slice(0, 4)}`] as const)} />
      </div>
      {data.error && <LoadError message={data.error} retry={data.reload} />}
      {!x && !data.error && <Skeleton className="shimmer h-96 rounded-xl" />}
      {x && <>
        {steps.map((s, i) => (
          <Card key={s.key}>
            <CardHeader>
              <CardTitle className="flex items-center gap-3"><span className={cn("grid size-7 shrink-0 place-items-center rounded-full border text-sm", s.done ? "border-success text-success" : "border-primary text-primary")}>{s.done ? <CircleCheck className="size-5" /> : i + 1}</span>{s.title}</CardTitle>
              {s.done && <CardAction className="text-xs text-success">{s.ok}</CardAction>}
            </CardHeader>
            {(s.left.length > 0 || s.key === "sales" || (s.key === "venues" && owed.length > 0)) && (
              <CardContent className="divide-y">
                {s.key === "sales" && rows.length > 0 && <>
                  {rows.map((r) => <div key={r.machine.id} className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0"><span className="min-w-0 flex-1 truncate">{r.machine.name}</span><span className="text-xs text-muted-foreground tabular-nums">{usd(r.gross)} sold</span><span className="w-24 text-right font-semibold tabular-nums">{usd(r.contrib)}</span></div>)}
                  <div className="flex items-baseline justify-between gap-3 py-2 text-sm font-semibold"><span>Left after every cost</span><span className={cn("tabular-nums", monthProfit(x) < 0 && "text-destructive")}>{usd(monthProfit(x))}</span></div>
                </>}
                {s.key === "venues" && owed.filter((c) => lockedFor(c, month)).map((c) => { const st = lockedFor(c, month)!; return <div key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0"><span>{c.name}</span><span className="tabular-nums text-muted-foreground">{usd(st.amount)}{st.check_number ? `, check ${st.check_number}` : ""}</span></div> })}
                {s.left.map((l) => <div key={l.text} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0"><span className={cn(!s.done && "text-warning")}>{l.text}</span><Button size="sm" variant="outline" asChild><Link to={p(l.to)}>{l.action}</Link></Button></div>)}
              </CardContent>
            )}
          </Card>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          {x.closedAt
            ? <Button variant="outline" disabled={busy} onClick={() => run(() => reopenMonth(month), `${monthLabel(month)} reopened`)}>{busy && <Spinner />} Reopen {monthShort(month)}</Button>
            : <Button disabled={busy || !over} variant={open.length ? "outline" : "default"} onClick={() => (open.length && !sure ? setSure(true) : run(() => lockMonth(x), `${monthLabel(month)} closed`))}>{busy ? <Spinner /> : <Lock />} {open.length ? (sure ? `Yes, close with ${open.length} left` : "Close anyway") : `Lock ${monthShort(month)}`}</Button>}
          <p className="flex-1 text-xs text-muted-foreground">Locking keeps a copy of the <TextLink to="/money/pnl">P&L</TextLink> and stops changes to that month's lines. You can reopen it here.</p>
        </div>
      </>}
    </div>
  )
}
