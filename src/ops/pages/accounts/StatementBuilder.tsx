import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ChevronDown, ChevronLeft, ChevronUp, Lock, LockOpen, Printer, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { LoadError } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { shortDate, today } from "@/ops/lib/format"
import { monthEnd, monthLabel, usd } from "@/ops/lib/money"
import { selectCls } from "@/ops/lib/moneyUi"
import { p } from "@/ops/lib/paths"
import { preview } from "@/ops/lib/supabase"
import type { SectionId } from "@/ops/lib/statementMath"
import { blockedBy, cantUnlock, draftFor, gapToMoney, isOpenMonth, layoutOf, loadExtras, loadVenue, lockStatement, lockedFor, makeSnapshot, nextMonthFirst, openMonths, ordersFrom, paidBy, refreshOrders, saveCheckNumber, saveContract, saveDraft, SECTIONS, unlockStatement, type Contract, type VenueData } from "@/ops/lib/venue"
import { StatementSheet } from "@/ops/pages/accounts/StatementSheet"
import { cn } from "@/lib/utils"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Switch } from "@/ops/ui/switch"
import { Textarea } from "@/ops/ui/textarea"

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))
const PAGE_W = 816, PAGE_H = 1056

/** Shows a letter-width page scaled to the space there is, and reports how many sheets page one needs. */
function Scaled({ children, onPages }: { children: React.ReactNode; onPages: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null), page = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ k: 1, h: PAGE_H })
  useLayoutEffect(() => {
    const read = () => {
      if (!box.current || !page.current) return
      const k = Math.min(1, box.current.clientWidth / PAGE_W)
      setSize((was) => (was.k === k && was.h === page.current!.offsetHeight ? was : { k, h: page.current!.offsetHeight }))
      const first = page.current.querySelector<HTMLElement>("[data-first]")
      if (first) onPages(Math.max(1, Math.ceil((first.offsetHeight - 4) / PAGE_H)))
    }
    const ro = new ResizeObserver(read)
    if (box.current) ro.observe(box.current)
    if (page.current) ro.observe(page.current)
    read()
    return () => ro.disconnect()
  }, [onPages])
  return (
    <div ref={box} className="overflow-hidden rounded-sm border" style={{ height: size.h * size.k + 2 }}>
      <div ref={page} style={{ width: PAGE_W, transform: `scale(${size.k})`, transformOrigin: "0 0" }}>{children}</div>
    </div>
  )
}

function Builder({ v, c, month, reload }: { v: VenueData; c: Contract; month: string; reload: () => Promise<void> }) {
  const go = useNavigate()
  const saved = lockedFor(c, month)
  const row = saved ?? draftFor(c, month)
  const open = isOpenMonth(month)
  const [layout, setLayout] = useState(() => layoutOf(c))
  const [message, setMessage] = useState(row?.message ?? "")
  const [checkNo, setCheckNo] = useState(row?.check_number ?? "")
  const [sync, setSync] = useState<{ state: "busy" | "done" | "failed"; error?: string }>({ state: saved ? "done" : "busy" })
  const [busy, setBusy] = useState(false)
  const [pages, setPages] = useState(1)
  const extras = useData(() => loadExtras(c, month))
  const reloadExtras = extras.reload

  // A draft re-reads VTM when it opens, so refunds made since the last sync are in before it's locked.
  const refresh = useCallback(async () => {
    setSync({ state: "busy" })
    try { await refreshOrders(ordersFrom(c, month)); await reloadExtras(); setSync({ state: "done" }) }
    catch (e) { setSync({ state: "failed", error: errText(e) }) }
  }, [c, month, reloadExtras])
  const started = useRef(false)
  useEffect(() => { if (!saved && !started.current) { started.current = true; void refresh() } }, [saved, refresh])

  const withLayout = { ...c, layout }
  const snap = saved?.snapshot ?? (extras.data ? makeSnapshot(withLayout, month, extras.data, v.taxRate, v.checks) : null)
  if (extras.error && !snap) return <LoadError message={extras.error} retry={extras.reload} />
  if (!snap) return <Skeleton className="shimmer h-[70svh] rounded-xl" />

  const paid = saved ? paidBy(saved, v.checks) : null
  const stuck = saved ? cantUnlock(c, saved, v.checks) : null
  const gap = saved ? 0 : gapToMoney(snap, v.sales.filter((s) => s.day >= snap.period_start))
  const loose = saved ? null : { ...snap }
  const items = snap.machines.reduce((t, m) => t + m.items, 0)
  const number = saved ? checkNo.trim() || paid?.number || null : null

  const put = async (next: typeof layout) => {
    setLayout(next)
    try { await saveContract(c.id, { layout: next }) } catch (e) { toast.error("Sections didn't save", { description: errText(e) }) }
  }
  const flip = (id: SectionId, on: boolean) => put({ ...layout, on: on ? [...layout.on, id] : layout.on.filter((x) => x !== id) })
  const shown = layout.order.filter((id) => id !== "list" && layout.on.includes(id) && !blockedBy(id, snap))
  const move = (id: SectionId, by: number) => {
    const other = shown[shown.indexOf(id) + by]
    if (other) void put({ ...layout, order: layout.order.map((x) => (x === id ? other : x === other ? id : x)) })
  }
  const act = async (f: () => Promise<void>, fail: string) => { setBusy(true); try { await f() } catch (e) { toast.error(fail, { description: errText(e) }) } finally { setBusy(false) } }
  const lock = () => act(async () => {
    const bill = await lockStatement(c, month, snap, message)
    toast.success("Statement locked", { description: bill ? `${bill} in Money is now ${usd(snap.due)}.` : "Its bill in Money wasn't changed. Check the amount there." })
    await reload()
  }, "Couldn't finish locking")
  const unlock = () => act(async () => { await unlockStatement(saved!); toast.success("Unlocked", { description: "It's a draft again, worked out from today's numbers." }); await reload() }, "Couldn't unlock")
  const print = () => {
    // The browser offers the page title as the file name.
    const was = document.title
    document.title = `${snap.venue} ${monthLabel(month)} statement`
    window.addEventListener("afterprint", () => { document.title = was }, { once: true })
    window.print()
  }

  const sheet = <StatementSheet s={snap} draft={!saved} checkNumber={number} message={message} />
  const choices = [...new Set([...openMonths(c), month])].sort().reverse()
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold md:text-3xl">{c.name}, {monthLabel(month)}</h1>
          <Badge className={cn("mt-1.5", paid || saved ? "bg-success/10 text-success" : "bg-warning/10 text-warning")}>{paid ? `Paid · check cleared ${shortDate(paid.posted_on)}` : saved ? "Locked" : open ? "Month still open" : "Draft"}</Badge>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Button variant="outline" onClick={print} disabled={sync.state === "busy"}><Printer /> Print or save PDF</Button>
          {saved
            ? <Button variant="outline" disabled={busy || !!stuck} title={stuck ?? undefined} onClick={unlock}>{busy ? <Spinner /> : <LockOpen />} Unlock</Button>
            : <Button disabled={busy || open || sync.state === "busy" || preview.on} onClick={lock}>{busy ? <Spinner /> : <Lock />} Lock statement</Button>}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card><CardContent className="space-y-4">
            {!saved && <div className="grid gap-1.5"><Label htmlFor="st-month">Month</Label><select id="st-month" className={cn(selectCls, "h-11 w-full text-base")} value={month} onChange={(e) => go(p(`/accounts/statements/${c.id}/${e.target.value.slice(0, 7)}`))}>{choices.map((m) => <option key={m} value={m}>{monthLabel(m)}{isOpenMonth(m) ? " (so far)" : ""}</option>)}</select></div>}
            {saved && <div className="grid gap-1.5"><Label htmlFor="st-check">Check number</Label>
              <div className="flex gap-2"><Input id="st-check" inputMode="numeric" maxLength={20} value={checkNo} onChange={(e) => setCheckNo(e.target.value.replace(/\D/g, ""))} placeholder="Add it when you write the check" className="h-11 text-base" />
                <Button variant="outline" className="h-11" disabled={busy || checkNo === (saved.check_number ?? "")} onClick={() => act(async () => { await saveCheckNumber(saved.id, checkNo); toast.success("Check number saved"); await reload() }, "Couldn't save")}>Save</Button></div>
              <p className="text-xs text-muted-foreground">It prints on the statement, and it's how ops knows the check cleared.</p></div>}
            <div className="flex items-baseline justify-between border-t pt-3"><span className="text-sm text-muted-foreground">Commission{open ? " so far" : ""}</span><span className="font-heading text-2xl font-bold text-primary">{usd(snap.due)}</span></div>
          </CardContent></Card>
          {!saved && <Card className="gap-3">
            <CardHeader><CardTitle>Sections</CardTitle><CardDescription>Saved for this account, so next month starts the same way.</CardDescription></CardHeader>
            <CardContent className="divide-y">
              {layout.order.map((id) => {
                const s = SECTIONS.find((x) => x.id === id)!
                const why = blockedBy(id, snap), must = id === "list" && c.list_required, on = layout.on.includes(id) && !why
                return (
                  <div key={id} className="flex items-center gap-1 py-2">
                    <div className="min-w-0 flex-1"><p id={`sec-${id}`} className={cn("text-sm font-semibold", why && "text-muted-foreground")}>{s.label}</p><p className="text-xs text-muted-foreground">{why ?? (must ? "The contract asks for it. Always on." : s.hint)}</p></div>
                    {on && id !== "list" && <>
                      <Button variant="ghost" size="icon" aria-label={`Move ${s.label} up`} disabled={shown[0] === id} onClick={() => move(id, -1)}><ChevronUp /></Button>
                      <Button variant="ghost" size="icon" aria-label={`Move ${s.label} down`} disabled={shown.at(-1) === id} onClick={() => move(id, 1)}><ChevronDown /></Button>
                    </>}
                    {!s.fixed && !must && !why && <Switch aria-labelledby={`sec-${id}`} checked={on} onCheckedChange={(x) => flip(id, x)} />}
                  </div>
                )
              })}
            </CardContent>
          </Card>}
          {!saved && layout.on.includes("message") && <Card><CardContent className="grid gap-1.5"><Label htmlFor="st-msg">Your note to the venue</Label>
            <Textarea id="st-msg" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} className="text-base"
              onBlur={() => { if (message.trim() !== (row?.message ?? "")) saveDraft(c, month, message).then(reload).catch((e) => toast.error("Your note didn't save", { description: errText(e) })) }} /></CardContent></Card>}
        </div>

        <div className="min-w-0 space-y-3">
          <div className="space-y-1.5 rounded-xl border bg-card px-4 py-3 text-sm">
            {saved ? <p>Locked. These numbers won't change if a refund comes in later; it comes off the next statement instead.{stuck && ` ${stuck} It can't be unlocked.`}</p> : <>
              {sync.state === "busy" && <p className="flex items-center gap-2"><Spinner /> Checking VTM for late refunds…</p>}
              {sync.state === "failed" && <p className="text-warning">Couldn't check VTM just now ({sync.error}). These numbers are from the last hourly sync. <button type="button" className="font-semibold underline" onClick={refresh}><RefreshCw className="mr-1 inline size-3" />Try again</button></p>}
              {sync.state === "done" && <p>From VTM: {items} sold{loose!.refunds > 0 && `, ${usd(loose!.refunds)} of refunds left out`}{loose!.tests > 0 && `, ${loose!.tests} test ${loose!.tests === 1 ? "sale" : "sales"} left out`}.</p>}
              {sync.state !== "busy" && Math.abs(gap) > 0.05 && <p className="text-warning">These sales are {usd(Math.abs(gap))} {gap > 0 ? "more" : "less"} than Money shows for the same days. Check that before you lock it.</p>}
              {loose!.missingCost > 0 && snap.machines.some((m) => m.deal.commission.startsWith("pct_profit")) && <p className="text-warning">{loose!.missingCost} {loose!.missingCost === 1 ? "sale has" : "sales have"} no product cost in VTM, so profit is too high. Add the cost in VTM, then reopen this.</p>}
              {open && <p className="text-muted-foreground">You can lock it on {shortDate(nextMonthFirst(month))}, once {monthLabel(month).split(" ")[0]} is over.</p>}
            </>}
          </div>
          <Scaled onPages={setPages}>{sheet}</Scaled>
          <p className={cn("text-sm", pages > 1 ? "text-warning" : "text-muted-foreground")}>{pages > 1 ? `The first part needs ${pages} pages. Turn a section off to get back to one.` : "The first part fits on one letter page."}{snap.sections.includes("list") && " The sales list prints after it."}</p>
        </div>
      </div>
      <style>{"@page { size: letter; margin: 0 }"}</style>
      {createPortal(<div className="stmt-print" aria-hidden="true">{sheet}</div>, document.body)}
    </>
  )
}

export default function StatementBuilder() {
  const { contractId, month: m = "" } = useParams()
  const v = useData(loadVenue)
  const c = v.data?.contracts.find((x) => x.id === contractId)
  const ok = /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
  const month = ok ? `${m}-01` : ""
  const has = !!c && ok && month <= today() && (!!lockedFor(c, month)?.snapshot || (!lockedFor(c, month) && c.machines.some((x) => x.liveFrom && x.liveFrom <= monthEnd(month))))
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="-ml-3 mb-2"><Link to={p("/accounts/statements")}><ChevronLeft /> Statements</Link></Button>
      {v.error && <LoadError message={v.error} retry={v.reload} />}
      {!v.data && !v.error && <Skeleton className="shimmer h-[70svh] rounded-xl" />}
      {v.data && (has ? <Builder key={`${c!.id}|${month}|${lockedFor(c!, month)?.id ?? "draft"}`} v={v.data} c={c!} month={month} reload={v.reload} /> : <p className="text-sm text-muted-foreground">There's no statement for that account and month.</p>)}
    </>
  )
}
