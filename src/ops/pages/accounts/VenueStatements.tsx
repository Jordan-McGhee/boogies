import { Link } from "react-router-dom"
import { LoadError, PageTitle } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { shortDate, today } from "@/ops/lib/format"
import { addMonths, monthLabel, monthStart, receiptUrl, usd } from "@/ops/lib/money"
import { p } from "@/ops/lib/paths"
import { dayRange, dealsOn, isOpenMonth, loadExtras, loadVenue, makeSnapshot, openMonths, paidBy, type Contract, type VenueData, type VenueStatement } from "@/ops/lib/venue"
import type { Snapshot } from "@/ops/lib/statementMath"
import { AddFiles } from "@/ops/pages/accounts/ContractFiles"
import { AccountTabs } from "@/ops/pages/accounts/parts"
import { toast } from "sonner"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"

type Draft = { c: Contract; month: string; snap: Snapshot }
async function load(): Promise<VenueData & { drafts: Draft[] }> {
  const v = await loadVenue()
  const drafts = await Promise.all(v.contracts.flatMap((c) => openMonths(c).map(async (month) => ({ c, month, snap: makeSnapshot(c, month, await loadExtras(c, month), v.taxRate, v.checks) }))))
  return { ...v, drafts }
}

async function openPdf(s: VenueStatement, c: Contract) {
  const path = c.files.find((f) => f.id === s.file_id)?.storage_path
  if (!path) return
  const w = window.open("", "_blank")
  const url = await receiptUrl(path)
  if (url && w) w.location.href = url
  else { w?.close(); toast.error("Couldn't open the file") }
}

export default function VenueStatements() {
  const v = useData(load)
  const d = v.data
  const months = [...new Set(d?.drafts.map((x) => x.month) ?? [])].sort()
  const sent = (d?.contracts ?? []).flatMap((c) => c.statements.filter((s) => s.status === "locked").map((s) => ({ c, s }))).sort((a, b) => b.s.period_end.localeCompare(a.s.period_end) || a.c.name.localeCompare(b.c.name))
  const waiting = (d?.contracts ?? []).flatMap((c) => c.files).filter((f) => !f.storage_path).length
  return (
    <>
      <PageTitle title="Accounts" sub="Commission statements for the venues you pay.">
        {d && !d.missingSql && d.contracts.length > 0 && <AddFiles contracts={d.contracts} variant={waiting ? "default" : "outline"} onDone={v.reload} />}
      </PageTitle>
      <AccountTabs />
      {v.error && <LoadError message={v.error} retry={v.reload} />}
      {!d && !v.error && <div className="space-y-4"><Skeleton className="shimmer h-56 rounded-xl" /><Skeleton className="shimmer h-56 rounded-xl" /></div>}
      {d?.missingSql && <p className="text-sm text-muted-foreground">Statements aren't set up yet. Run the contracts SQL first.</p>}
      {d && !d.missingSql && (
        <div className="space-y-6">
          {waiting > 0 && <p className="rounded-xl border border-warning/40 bg-card px-4 py-3 text-sm"><b>{waiting} {waiting === 1 ? "PDF" : "PDFs"} still to add.</b> Press Add files and pick them all at once. Each one goes to its account by itself.</p>}
          {months.map((m) => {
            const rows = d.drafts.filter((x) => x.month === m), open = isOpenMonth(m)
            return (
              <Card key={m}>
                <CardHeader><CardTitle>{monthLabel(m)}</CardTitle><CardDescription>{open ? `Still open. Amounts run through ${shortDate(today())}. You can lock them on ${shortDate(addMonths(m, 1))}.` : `Ready to check and lock. Checks are due by ${shortDate(monthStart(addMonths(m, 1)).slice(0, 8) + "15")}.`}</CardDescription></CardHeader>
                <CardContent className="divide-y">
                  {rows.map(({ c, snap }) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0">
                      <div className="min-w-40 flex-1"><p className="font-semibold">{c.name}</p><p className="text-sm text-muted-foreground">{dealsOn(c, snap.period_end).map((x) => x.text).join(" · ")}</p></div>
                      <p className="text-right"><span className="block text-xs text-muted-foreground">Commission</span><b>{usd(snap.due)}</b></p>
                      <Button asChild variant={open ? "outline" : "default"}><Link to={p(`/accounts/statements/${c.id}/${m.slice(0, 7)}`)}>{open ? "Preview" : "Check"}</Link></Button>
                    </div>
                  ))}
                  <p className="flex justify-between pt-3 font-semibold"><span>Total{open ? " so far" : ""}</span><span className="text-primary">{usd(rows.reduce((t, x) => t + Math.round(x.snap.due * 100), 0) / 100)}</span></p>
                </CardContent>
              </Card>
            )
          })}
          <Card>
            <CardHeader><CardTitle>Locked and sent</CardTitle></CardHeader>
            <CardContent className="divide-y">
              {!sent.length && <p className="text-sm text-muted-foreground">None yet.</p>}
              {sent.map(({ c, s }) => {
                const k = paidBy(s, d.checks), pdf = s.source === "imported"
                return (
                  <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                    <div className="w-full sm:w-auto sm:min-w-40 sm:flex-1"><p className="font-semibold">{c.name}</p><p className="text-sm text-muted-foreground">{dayRange(s.period_start, s.period_end)}, {s.period_end.slice(0, 4)}</p></div>
                    <Badge className={k ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}>{k ? `Paid · ${k.number ? `check ${k.number}` : "check"} cleared ${shortDate(k.posted_on)}` : s.check_number ? `Check ${s.check_number} not cleared` : "Check not written"}</Badge>
                    <b className="ml-auto min-w-20 text-right sm:ml-0">{usd(s.amount ?? 0)}</b>
                    {pdf ? <Button variant="outline" disabled={!c.files.find((f) => f.id === s.file_id)?.storage_path} onClick={() => openPdf(s, c)}>PDF</Button>
                      : <Button asChild variant="outline"><Link to={p(`/accounts/statements/${c.id}/${s.period_end.slice(0, 7)}`)}>Open</Link></Button>}
                  </div>
                )
              })}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  )
}
