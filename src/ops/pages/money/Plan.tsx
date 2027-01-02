// Plan: what's available, what to pay, what to restock, and the next 8 weeks. The first Money page.
import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { ChevronDown, History, MessageSquare, Pencil, RotateCcw, Upload } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useData } from "@/ops/lib/api"
import { askBoogie } from "@/ops/lib/askBoogie"
import { addDays, daysBetween, hoursSince, plural, shortDate, today, when } from "@/ops/lib/format"
import { markCleared, overview, payBill, undoPayBill, usd, type Bill, type Held } from "@/ops/lib/money"
import { tone, useMoney } from "@/ops/lib/moneyUi"
import { p } from "@/ops/lib/paths"
import { buildPlan, latePayouts, readPlan, savePlan, undoBillPayment, type PlanItem } from "@/ops/lib/plan"
import { isDue, loadRestock, type Restock, type Visit } from "@/ops/lib/restock"
import { healthScore } from "@/ops/lib/score"
import { TextLink } from "@/ops/components/TextLink"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ops/ui/collapsible"
import { Spinner } from "@/ops/ui/spinner"
import { Bar } from "./parts"
import { RulesDialog } from "./Rules"
import { BooksChecklist, FixedCosts } from "./widgets"

const why = (e: unknown) => ({ description: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) })
const big = "font-heading text-xl font-bold tabular-nums"

export default function Plan() {
  const { d, reload } = useMoney()
  const restock = useData(() => loadRestock(d), [d])
  const [editing, setEditing] = useState(false)
  const plan = useMemo(() => readPlan(d), [d])
  const auto = useMemo(() => buildPlan(d, plan), [d, plan])
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[1fr_1fr] xl:grid-cols-[1fr_1fr_1.2fr] xl:gap-5">
        <Link to={p("/money/drop")} className="bg-gold flex items-center gap-4 rounded-xl px-5 py-3.5 text-[#121212] hover:brightness-105">
          <Upload className="size-5 shrink-0" /><span><span className="block font-heading text-lg font-bold uppercase leading-tight">Drop files</span><span className="block text-xs">Several at once, any day of the month</span></span>
        </Link>
        <button type="button" onClick={() => askBoogie()} className="flex items-center gap-4 rounded-xl border border-primary px-5 py-3.5 text-left normal-case tracking-normal hover:bg-primary/5">
          <MessageSquare className="size-5 shrink-0 text-primary" /><span><span className="block font-sans text-sm font-semibold">Ask Boogie what is possible</span><span className="block text-xs text-muted-foreground">Spending, restock runs, paying down debt</span></span>
        </button>
        <Freshness />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Available onRules={() => setEditing(true)} />
        <Pay paydowns={auto.weeks[0].paydowns} />
        <RestockCard r={restock.data} error={restock.error} />
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <Weeks />
        <Health />
      </div>
      {editing && <RulesDialog d={d} plan={plan} spendAuto={auto.pace.spendAuto} minis={restock.data?.minis ?? []} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); await reload() }} />}
    </div>
  )
}

/** The top three cards share one height beside each other, and a longer one scrolls under its title. Phones stack them in full. */
const SAME = "md:h-[35rem] md:pb-0"
const SCROLL = "md:min-h-0 md:flex-1 md:overflow-y-auto md:pb-6 md:[mask-image:linear-gradient(to_bottom,black_calc(100%-1.5rem),transparent)]"

/** Where every number came from and when, so old data can't pass for new. */
function Freshness() {
  const { d } = useMoney()
  const t = today()
  const sync = d.accounts.filter((a) => a.feed === "mercury" && a.balance_updated_at).map((a) => a.balance_updated_at!).sort().pop()
  const sales = d.sales.map((s) => s.updated_at).sort().pop()
  const late = (ts?: string) => !ts || hoursSince(ts) > 6
  const cards = d.accounts.filter((a) => a.feed !== "mercury" && a.kind === "card" && a.balance !== 0)
  const todo = d.updates.length + d.receipts.filter((r) => r.status === "review").length
  return (
    <div className="text-xs leading-relaxed text-muted-foreground md:col-span-2 xl:col-span-1">
      <p>
        <span className={cn(late(sync) && "text-warning")}>Mercury: {sync ? when(sync) : "not synced yet"}.</span>{" "}
        <span className={cn(late(sales) && "text-warning")}>Sales: {sales ? when(sales) : "not synced yet"}.</span>{" "}
        {cards.map((a) => {
          const typed = a.balance_source !== "statement" && a.balance !== null
          const old = typed || !a.balance_as_of || daysBetween(a.balance_as_of, t) > 35
          return <span key={a.id} className={cn(old && "text-warning")}>{a.name}: {a.balance_as_of ? `${typed ? "typed " : ""}${shortDate(a.balance_as_of)}` : "no balance"}. </span>
        })}
      </p>
      {todo > 0 && <TextLink to="/money/check">{plural(todo, "update")} to check off</TextLink>}
    </div>
  )
}

function Line({ label, sub, amount, children }: { label: React.ReactNode; sub?: React.ReactNode; amount: string; children?: React.ReactNode }) {
  return <div className="py-3"><div className="flex items-baseline justify-between gap-3"><span className="text-sm font-semibold">{label}</span><span className="text-sm font-semibold tabular-nums">{amount}</span></div>{sub && <div className="text-xs text-muted-foreground">{sub}</div>}{children}</div>
}
const names = (xs: string[]) => [...new Set(xs)].join(", ")

function Available({ onRules }: { onRules: () => void }) {
  const { d, reload } = useMoney()
  const o = overview(d)
  const t = today()
  const end = shortDate(addDays(t, 14))
  const next = readPlan(d).steps.filter((s) => s.from > t && s.floor !== o.floor).sort((a, b) => a.from.localeCompare(b.from))[0]
  const parts: [string, number, string?][] = [
    ["Sales tax collected", o.salesTax, `Since ${shortDate(o.taxFrom)}`],
    ...o.commDue.map((b): [string, number] => [b.name, b.amount ?? 0]),
    ["Commissions so far this month", o.commSoFar], ["Investor pool", o.investorPool], ["Restocker pay", o.teamOwed],
  ]
  const clear = async (h: Held) => { try { await markCleared(d, h); await reload() } catch (e) { toast.error("Couldn't save", why(e)) } }
  return (
    <Card className={SAME}>
      <CardHeader><CardTitle>Available</CardTitle><CardAction><Button size="sm" variant="ghost" onClick={onRules}><Pencil /> Rules</Button></CardAction></CardHeader>
      <CardContent className={cn("divide-y", SCROLL)}>
        <Line label="In Mercury" sub={o.lastSync ? `Bank, ${when(o.lastSync)}` : "Press Sync to load it"} amount={usd(o.cash)} />
        <Line label="Not yours yet" amount={`−${usd(o.setAside)}`}>
          <Collapsible>
            <CollapsibleTrigger className="group flex items-center gap-1 text-xs font-semibold normal-case tracking-normal text-primary">What's in this <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" /></CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-1.5 text-xs text-muted-foreground">
              {parts.filter(([, v]) => v >= 0.005).map(([l, v, s]) => <div key={l} className="flex justify-between gap-3"><span>{l}{s && `. ${s}`}</span><span className="tabular-nums">{usd(v)}</span></div>)}
              {d.held.map((h) => (
                <div key={h.key} className="flex justify-between gap-3"><span>{h.name}, paid {shortDate(h.paid_on)}, not cleared. <button type="button" className="font-semibold normal-case tracking-normal text-primary underline underline-offset-2" onClick={() => clear(h)}>It cleared</button></span><span className="tabular-nums">{usd(h.amount)}</span></div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        </Line>
        <Line label={`Bills due by ${end}`} sub={o.soon.length ? names(o.soon.map((b) => b.name)) : "None"} amount={`−${usd(o.billsSoon)}`} />
        <Line label="Floor" sub={`Your rule.${next ? ` Goes to ${usd(next.floor, false)} on ${shortDate(next.from)}` : ""}`} amount={`−${usd(o.floor)}`} />
        <div className="flex items-end justify-between gap-3 border-t-2 border-foreground/40! pt-3">
          <span className="text-sm font-semibold">{o.safe < 0 ? "Short of your floor" : "Safe to spend now"}</span>
          <span className={cn("font-heading text-3xl font-extrabold tabular-nums", o.safe < 0 ? "text-destructive" : "text-gold")}>{usd(Math.abs(o.safe))}</span>
        </div>
        {latePayouts(d).map((x) => <p key={x.category_id} className="pt-3 text-xs text-muted-foreground">A {x.category_id === "payout_nicotine" ? "nicotine" : "mini market"} payout of about {usd(x.amount, false)} hasn't landed yet. It was expected around {shortDate(x.expected)}. It's in the 8 weeks, but not in safe to spend.</p>)}
      </CardContent>
    </Card>
  )
}

const SOON = 21
function Pay({ paydowns }: { paydowns: PlanItem[] }) {
  const { d, reload } = useMoney()
  const [busy, setBusy] = useState<string | null>(null)
  const plan = readPlan(d)
  const t = today()
  const due = d.bills.filter((b) => b.active && b.next_due <= addDays(t, SOON) && b.amount !== 0).sort((a, b) => a.next_due.localeCompare(b.next_due))
  const mine = due.filter((b) => !b.autopay), auto = due.filter((b) => b.autopay && (d.accounts.find((a) => a.id === b.account_id)?.kind !== "card"))
  const later = d.bills.filter((b) => b.active && !b.autopay && b.amount && b.next_due > addDays(t, SOON) && b.next_due <= addDays(t, 45)).sort((a, b) => a.next_due.localeCompare(b.next_due))
  const from = (b: Bill) => d.accounts.find((a) => a.id === b.account_id)
  const act = async (key: string, run: () => Promise<unknown>, said?: string, undo?: () => Promise<unknown>) => {
    setBusy(key)
    try { await run(); await reload(); if (said) toast.success(said, undo && { action: { label: "Undo", onClick: async () => { await undo().catch((e) => toast.error("Couldn't undo", why(e))); await reload() } } }) }
    catch (e) { toast.error("Couldn't save", why(e)) }
    finally { setBusy(null) }
  }
  const sub = (b: Bill) => {
    const a = from(b)
    return <>{b.next_due < t ? <span className="text-destructive">Was due {shortDate(b.next_due)}</span> : `By ${shortDate(b.next_due)}`}.{" "}
      {["tax", "commission", "investor"].includes(b.kind) ? "Already set aside" : a?.kind === "card" ? `Charge it to ${a.name}` : b.next_due <= addDays(t, 14) ? "Already taken out" : "Not taken out yet"}{b.amount_is_estimate && !b.live ? ". Estimate" : ""}</>
  }
  const tickPaydown = (x: PlanItem, on: boolean) => act(x.key, () => savePlan(d, { ...plan, paid: on ? [...plan.paid, { key: x.key, account_id: x.account!.id, amount: x.amount, paid_on: today() }] : plan.paid.filter((q) => q.key !== x.key) }), on ? "Counted. The card's balance drops now" : undefined)
  return (
    <Card className={SAME}>
      <CardHeader><CardTitle>Pay</CardTitle><CardDescription>Tick when paid.</CardDescription>{d.payments.some((x) => x.paid_on >= addDays(t, -30)) && <CardAction><Button size="sm" variant="ghost" onClick={() => document.getElementById("paid")?.scrollIntoView({ behavior: "smooth", block: "start" })}><History /> See paid</Button></CardAction>}</CardHeader>
      <CardContent className={SCROLL}>
        <div className="divide-y">
          {!mine.length && <p className="pb-3 text-sm text-muted-foreground">Nothing to pay by hand in the next {SOON} days.</p>}
          {mine.map((b) => (
            <label key={b.id} className="flex cursor-pointer items-center gap-3 py-2.5 first:pt-0">
              {busy === b.id ? <Spinner className="size-5 text-primary" /> : <Checkbox className="size-5" checked={false} disabled={!!busy} aria-label={`Mark ${b.name} paid`} onCheckedChange={(c) => c && act(b.id, () => payBill(b, b.amount), `${b.name} marked paid`, () => undoPayBill(b))} />}
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{b.name}</span><span className="block text-xs text-muted-foreground">{sub(b)}</span></span>
              <span className="text-sm font-semibold tabular-nums">{b.amount === null ? "Varies" : usd(b.amount)}</span>
            </label>
          ))}
          {paydowns.map((x) => (
            <label key={x.key} className="flex cursor-pointer items-center gap-3 py-2.5">
              {busy === x.key ? <Spinner className="size-5 text-primary" /> : <Checkbox className="size-5" checked={!!x.paid} disabled={!!busy} aria-label={`Mark ${x.what} paid`} onCheckedChange={(c) => tickPaydown(x, !!c)} />}
              <span className={cn("min-w-0 flex-1", x.paid && "line-through opacity-50")}><span className="block text-sm font-semibold">{x.what}</span><span className="block text-xs text-muted-foreground">Optional. Every week ahead stays over your floor</span></span>
              <span className="text-sm font-semibold tabular-nums text-gold">{usd(x.amount)}</span>
            </label>
          ))}
        </div>
        <div className="mt-3 space-y-1 text-xs text-muted-foreground">
          {auto.length > 0 && <p><b className="text-foreground">Pays itself:</b> {auto.map((b) => `${b.name} ${b.amount === null ? "" : `${usd(b.amount)} `}on ${shortDate(b.next_due)}`).join(", ")}.</p>}
          {later.length > 0 && <p><b className="text-foreground">Later:</b> {later.map((b) => `${b.name} ${usd(b.amount)}, ${b.amount_is_estimate ? "around " : ""}${shortDate(b.next_due)}`).join("; ")}.</p>}
          {d.teamOwed > 0 && <p><b className="text-foreground">Restocker pay:</b> {usd(d.teamOwed)} owed. <TextLink to="/trips">Open Trips</TextLink></p>}
        </div>
        <Paid busy={busy} act={act} weekly={new Set(paydowns.map((x) => x.key))} />
      </CardContent>
    </Card>
  )
}

/** Everything ticked in the last 30 days, and anything older the bank still hasn't shown. */
function Paid({ busy, act, weekly }: { busy: string | null; act: (key: string, run: () => Promise<unknown>, said?: string) => Promise<void>; weekly: Set<string> }) {
  const { d } = useMoney()
  const [all, setAll] = useState(false)
  const plan = readPlan(d)
  const from = addDays(today(), -30)
  const name = (id?: string | null) => d.accounts.find((a) => a.id === id)?.name
  const held = new Set(d.held.map((h) => h.key))
  const bills = d.payments.map((x) => ({ ...x, key: `${x.bill_id}:${x.due_on}` })).filter((x) => x.bill && (x.paid_on >= from || held.has(x.key))).map((x) => {
    const landed = d.landed[x.key], card = d.accounts.find((a) => a.id === x.bill!.account_id)?.kind === "card"
    // Only the newest payment of a bill goes back: an older one would move the bill to a month that's already done.
    const newest = !d.payments.some((y) => y.bill_id === x.bill_id && y.due_on > x.due_on)
    return {
      key: x.key, name: x.bill!.name, amount: x.amount, paid_on: x.paid_on,
      note: landed ? `On ${name(x.bill!.account_id) ?? "the bank"} ${shortDate(landed)}` : held.has(x.key) ? "Held until Mercury shows it" : card ? `Charged to ${name(x.bill!.account_id)}` : null,
      // Once the charge is in the books, Ops would only mark it paid again.
      undo: landed || !newest ? null : () => undoBillPayment(x),
    }
  })
  const extra = plan.paid.filter((x) => x.paid_on >= from && !weekly.has(x.key)).map((x) => ({
    key: x.key, name: `${name(x.account_id) ?? "Card"}, extra`, amount: x.amount as number | null, paid_on: x.paid_on, note: null,
    undo: () => savePlan(d, { ...plan, paid: plan.paid.filter((q) => q.key !== x.key) }),
  }))
  const rows = [...bills, ...extra].sort((a, b) => b.paid_on.localeCompare(a.paid_on))
  if (!rows.length) return null
  return (
    <section id="paid" className="mt-5 scroll-mt-20 border-t pt-4 md:scroll-mt-0">
      <h3 className="font-heading text-sm font-bold uppercase">Paid in the last 30 days</h3>
      <ul className="divide-y">
        {(all ? rows : rows.slice(0, 5)).map((r) => (
          <li key={r.key} className="flex items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{r.name}</span><span className="block text-xs text-muted-foreground">Paid {shortDate(r.paid_on)}{r.note && `. ${r.note}`}</span></span>
            <span className="text-sm tabular-nums">{r.amount === null ? "—" : usd(r.amount)}</span>
            {r.undo && <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Put back ${r.name}`} onClick={() => act(r.key, r.undo!, `${r.name} put back`)}>{busy === r.key ? <Spinner /> : <RotateCcw />} Put back</Button>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs">
        {rows.length > 5 && <button type="button" className="font-semibold normal-case tracking-normal text-primary underline underline-offset-2" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
        <TextLink to="/completed?show=bill">Every bill ever paid</TextLink>
      </div>
    </section>
  )
}

const usual = (v: Visit) => `${v.set ? "Your rule is" : "You go about"} every ${v.every === 1 ? "day" : `${v.every} days`}${v.last ? `, last ${shortDate(v.last)}` : ""}`
function RestockCard({ r, error }: { r: Restock | null; error: string | null }) {
  const { d } = useMoney()
  const o = overview(d)
  const t = today()
  if (!r) return <Card className={cn(SAME, "md:max-xl:col-span-2 md:max-xl:h-auto")}><CardHeader><CardTitle>Restock</CardTitle></CardHeader><CardContent>{error ? <p className="text-sm text-destructive">{error}</p> : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Working out what sold</p>}</CardContent></Card>
  const due = r.minis.filter((v) => isDue(v, t)), next = r.minis.filter((v) => !isDue(v, t))
  const total = due.reduce((s, v) => s + v.cost, 0) + r.nicotineCost
  const after = o.safe - total
  const noPrice = r.nicotine.filter((l) => l.line === null).length
  return (
    <Card className={cn(SAME, "md:max-xl:col-span-2 md:max-xl:h-auto")}>
      <CardHeader>
        <CardTitle>Restock</CardTitle>
        <CardDescription className={cn(total > 0 && after < 0 && "text-warning")}>{!total ? "Nothing is due. Hold the cash." : after >= 0 ? `Only what sold since the last refill. Leaves ${usd(after)} safe to spend.` : o.safe > 0 ? `That's ${usd(-after)} more than is safe. Buy the fastest sellers first.` : "Nothing is safe to spend right now. Use what's in storage first."}</CardDescription>
        {total > 0 && <CardAction className={big}>Up to {usd(total)}</CardAction>}
      </CardHeader>
      <CardContent className={cn("divide-y", SCROLL)}>
        {due.map((v) => <Line key={v.id} label={v.name} sub={`${daysBetween(v.due!, t) > 0 ? `Due ${shortDate(v.due!)}` : "Due today"}. ${usual(v)}`} amount={usd(v.cost)} />)}
        {r.nicotine.length > 0 && <Line label="Nicotine, under par" sub={r.nicotine.map((l) => `${l.name}, ${l.packs} ${l.packLabel}`).join("; ") + (noPrice ? `. ${noPrice} with no price yet` : "")} amount={usd(r.nicotineCost)} />}
        <div className="space-y-1.5 pt-3 text-xs text-muted-foreground">
          {next.filter((v) => v.every).length > 0 && <p><b className="text-foreground">Next:</b> {next.filter((v) => v.every).map((v) => `${v.name} ${v.due && v.due > t ? `around ${shortDate(v.due)}` : "when something sells"}`).join(", ")}.</p>}
          {r.slow.length > 0 && <p><b className="text-foreground">Not buying:</b> {r.slow.map((x) => x.name).join(", ")}. None sold in 30 days.</p>}
          {r.countStale && <p className="text-warning">Count storage first. {r.lastCount ? `The last count was ${shortDate(r.lastCount)}, before your latest trip.` : "It hasn't been counted yet."}</p>}
          <p><TextLink to="/shopping">Open the shopping list</TextLink></p>
        </div>
      </CardContent>
    </Card>
  )
}

function Weeks() {
  const { d } = useMoney()
  const [low, setLow] = useState(false)
  const plan = useMemo(() => readPlan(d), [d])
  const res = useMemo(() => buildPlan(d, plan, low ? 0.8 : 1), [d, plan, low])
  const ws = res.weeks
  const sum = (k: "cashIn" | "out") => ws.reduce((s, w) => s + w[k], 0) + (k === "out" ? ws.reduce((s, w) => s + w.paydowns.filter((x) => !x.paid).reduce((a, x) => a + x.amount, 0), 0) : 0)
  const worst = ws.reduce((a, w) => (w.freeAfter - w.floor < a.freeAfter - a.floor ? w : a), ws[0])
  const max = Math.max(1, ...ws.flatMap((w) => [w.cashIn, w.out]))
  const inn = sum("cashIn"), out = sum("out")
  return (
    <Card className="xl:col-span-3">
      <CardHeader>
        <CardTitle>Next 8 weeks</CardTitle>
        <CardDescription className="text-sm text-foreground">
          About {usd(inn, false)} comes in and {usd(out, false)} goes out{out > inn ? `, so you end ${usd(out - inn, false)} lower` : ""}.{" "}
          {worst.under ? <span className="text-warning">The tightest week ends {shortDate(worst.friday)}, with {usd(worst.freeAfter, false)} free. Your floor is {usd(worst.floor, false)}.</span> : <>Every week stays over your floor. The tightest ends {shortDate(worst.friday)}, with {usd(worst.freeAfter, false)} free.</>}
        </CardDescription>
        <CardAction><Button size="sm" variant={low ? "default" : "outline"} aria-pressed={low} onClick={() => setLow(!low)}>Sales 20% low</Button></CardAction>
      </CardHeader>
      <CardContent>
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-full bg-success" /> In, {usd(res.pace.cashIn * (low ? 0.8 : 1), false)} a week</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-full bg-[#c8792b]" /> Out</span>
          <span className="ml-auto">Left in Mercury</span>
        </div>
        <div className="divide-y">
          {ws.map((w, i) => {
            const top = [...new Map([...w.items].sort((a, b) => b.amount - a.amount).map((x) => [x.what, x])).values()].slice(0, 3)
            return (
              <div key={w.friday} className="grid grid-cols-[3.25rem_1fr_auto] items-center gap-3 py-2">
                <span className="text-sm font-semibold">{shortDate(w.friday)}{i === 0 && <span className="block text-3xs font-normal text-muted-foreground">this week</span>}</span>
                <div className="min-w-0 space-y-1">
                  <div className="h-1.5 rounded-full bg-success" style={{ width: `${(w.cashIn / max) * 100}%` }} />
                  <div className="h-1.5 rounded-full bg-[#c8792b]" style={{ width: `${(w.out / max) * 100}%` }} />
                  <p className="truncate text-xs text-muted-foreground" title={[...w.items.map((x) => `${x.what} ${usd(x.amount)}`), `Stock and everyday ${usd(w.spend)}`].join("\n")}>Out {usd(w.out, false)}: {top.length ? top.map((x) => x.what).join(", ") : "stock only"}</p>
                  {w.late > 0 && <p className="text-xs text-muted-foreground">In includes a late payout, about {usd(w.late, false)}</p>}
                </div>
                <span className={cn("text-right text-sm font-bold tabular-nums", w.under && "text-warning")}>{usd(w.bank, false)}</span>
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">In is your average machine payouts over the last 8 weeks. Investor money isn't counted. Out is every dated bill, plus {usd(res.pace.spend, false)} a week to replace what sells and everyday costs. Amber means what's really yours falls under your floor. It's an estimate, worked out again after every drop.</p>
      </CardContent>
    </Card>
  )
}

function Health() {
  const { d, reload } = useMoney()
  const score = healthScore(d)
  return (
    <Card className="xl:col-span-2">
      <CardHeader><CardTitle>Health score</CardTitle><CardDescription>{score.band ? `${score.band}. ` : ""}Updates with the plan after every drop.</CardDescription>
        <CardAction className="text-gold font-heading text-4xl font-extrabold leading-none">{score.total ?? "—"}</CardAction></CardHeader>
      <CardContent className="space-y-3">
        {score.areas.map((a) => (
          <div key={a.key} className="space-y-1">
            <div className="flex justify-between text-sm"><span className="font-medium">{a.area}</span><span className="tabular-nums text-muted-foreground">{a.score === null ? "—" : `${Math.round((a.score / 5) * a.weight)}/${a.weight}`}</span></div>
            <Bar pct={a.score === null ? 0 : (a.score / 5) * 100} tone={tone(a.score)} />
            <p className="text-xs text-muted-foreground">{a.detail}</p>
          </div>
        ))}
        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1 text-sm font-semibold normal-case tracking-normal text-primary">Fixed costs and books checklist <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" /></CollapsibleTrigger>
          <CollapsibleContent className="mt-3 space-y-3"><FixedCosts d={d} reload={reload} score={score} /><BooksChecklist d={d} reload={reload} /></CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  )
}
