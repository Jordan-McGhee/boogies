import { useState } from "react"
import { Link } from "react-router-dom"
import { BellRing, Check, Flag, Plus, StickyNote } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { listAccountTrips, listEntries, loadAccounts, openReminders, reminderTitle, setReminderDone, sumDays, weekBlocks, weeklyAverage, type Account, type AccountTrip, type Entry } from "@/ops/lib/accounts"
import { addDays, daysBetween, plural, shortDate, today } from "@/ops/lib/format"
import { dollars } from "@/ops/lib/money"
import { p } from "@/ops/lib/paths"
import { VERTICALS, VerticalIcon } from "@/ops/lib/verticals"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"
import { AccountTabs, DateTile } from "@/ops/pages/accounts/parts"
import { EntryDialog } from "@/ops/pages/accounts/EntryDialog"

/** Nine weeks of sales with a dashed line at the account's weekly average. */
function MiniBars({ account, avg }: { account: Account; avg: number | null }) {
  const weeks = weekBlocks(account.sales, 9)
  const max = Math.max(1, avg ?? 0, ...weeks.map((w) => w.total))
  return (
    <div role="img" aria-label={`${account.name}: last 9 weeks of sales${avg === null ? "" : `, averaging ${dollars(avg)} a week`}`} className="relative flex h-12 w-28 shrink-0 items-end gap-1 sm:w-32">
      {weeks.map((w, i) => <span key={w.from} className={cn("min-h-0.5 flex-1 rounded-t-[2px]", i === 8 ? "bg-primary" : "bg-[#6b6048]")} style={{ height: `${Math.max(0, (w.total / max) * 100)}%` }} />)}
      {avg !== null && <span className="absolute inset-x-0 border-t border-dashed border-[#fefdd3]" style={{ bottom: `${(avg / max) * 100}%` }} />}
    </div>
  )
}

/** The newest thing written about an account: an entry, or a restocker's note from a trip. */
function latest(a: Account, entries: Entry[], trips: AccountTrip[]) {
  const e = entries.find((x) => x.account_id === a.id && x.kind !== "reminder")
  const ids = a.machines.map((m) => m.id)
  const t = trips.map((x) => ({ day: x.trip_date, body: x.machines.find((m) => ids.includes(m.machine_id) && m.note?.trim())?.note ?? (x.machines.some((m) => ids.includes(m.machine_id)) ? x.notes : null) })).find((x) => x.body)
  if (e && (!t || e.entry_on >= t.day)) return { day: e.entry_on, body: e.body, key: e.kind === "key_date" }
  return t ? { day: t.day, body: t.body!, key: false } : null
}

function AccountCard({ a, entries, trips }: { a: Account; entries: Entry[]; trips: AccountTrip[] }) {
  const t = today()
  const now = sumDays(a.sales, addDays(t, -28), 28)
  const newer = !a.opened || a.opened > addDays(t, -56)
  const avg = weeklyAverage(a)
  const restock = a.machines.map((m) => m.last_restock_on).filter((x): x is string => !!x).sort().at(-1) ?? null
  const ago = restock ? daysBetween(restock, t) : null
  const note = latest(a, entries, trips)
  const Icon = VerticalIcon[a.vertical]
  return (
    <Link to={p(`/accounts/${a.id}`)} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50 md:p-5">
      <span className="flex items-center gap-2.5">
        <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate font-heading text-xl font-bold uppercase leading-tight tracking-wide">{a.name}</span>
        {a.machines.length > 1 && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{a.machines.length} machines</span>}
      </span>
      <span className="flex items-end justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-heading text-3xl font-extrabold leading-none">{dollars(now)}</span>
          <span className="mt-1.5 block text-xs text-muted-foreground">
            {!a.opened ? "No sales yet" : newer ? `Opened ${shortDate(a.opened)}` : `${dollars(sumDays(a.sales, addDays(t, -56), 28))} the 28 days before`}
          </span>
        </span>
        <MiniBars account={a} avg={avg} />
      </span>
      <span className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs">
        <span className={ago === null || ago > 10 ? "font-semibold text-warning" : "text-muted-foreground"}>
          {ago === null ? "No restock logged yet" : ago <= 0 ? "Restocked today" : `Restocked ${plural(ago, "day")} ago`}
        </span>
        <span className="font-semibold">{avg === null ? "Average after a week open" : `Avg ${dollars(avg)} a week`}</span>
      </span>
      <span className="mt-auto flex gap-2 border-t pt-3 text-sm">
        {note ? <>
          {note.key ? <Flag className="mt-0.5 size-4 shrink-0 text-primary" /> : <StickyNote className="mt-0.5 size-4 shrink-0 text-primary" />}
          <span className="line-clamp-2 min-w-0"><b className="font-semibold">{shortDate(note.day)}</b> · {note.body}</span>
        </> : <span className="text-muted-foreground">No notes yet</span>}
      </span>
    </Link>
  )
}

function ComingUp({ accounts, entries, onChange }: { accounts: Account[]; entries: Entry[]; onChange: () => void }) {
  const t = today()
  // The same reminder added to several accounts shows once.
  const groups = new Map<string, Entry[]>()
  for (const e of openReminders(entries)) {
    const k = `${e.remind_on}|${e.kind}|${e.body}`
    groups.set(k, [...(groups.get(k) ?? []), e])
  }
  const rows = [...groups.values()]
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  const finish = async (ids: string[]) => {
    try {
      await setReminderDone(ids, true); onChange()
      toast.success("Reminder done", { action: { label: "Undo", onClick: () => setReminderDone(ids, false).then(onChange).catch(() => toast.error("Couldn't undo")) } })
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }
  const acc = (id: string) => accounts.find((a) => a.id === id)
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><BellRing className="size-4 text-primary" /> Coming up</CardTitle></CardHeader>
      <CardContent className="divide-y">
        {rows.slice(0, all ? undefined : 5).map((g) => {
          const e = g[0], due = e.remind_on! <= t
          return (
            <div key={e.id} className="flex items-center gap-3.5 py-3 first:pt-0 last:pb-0">
              <DateTile day={e.remind_on!} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{reminderTitle(e)}{due && <span className="font-semibold text-warning"> · {e.remind_on === t ? "Today" : "Past due"}</span>}</p>
                <p className="flex flex-wrap gap-x-3 text-xs">
                  {g.map((x) => { const a = acc(x.account_id); const Icon = a ? VerticalIcon[a.vertical] : null; return <Link key={x.id} to={p(`/accounts/${x.account_id}`)} className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-[3px]">{Icon && <Icon className="size-3" aria-hidden="true" />}{a?.name ?? "Account"}</Link> })}
                </p>
              </div>
              {due && <Button variant="outline" size="sm" onClick={() => finish(g.map((x) => x.id))}><Check /> Done</Button>}
            </div>
          )
        })}
        {rows.length > 5 && <button type="button" onClick={() => setAll(!all)} className="pt-3 text-xs font-semibold text-primary underline underline-offset-[3px]">{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
      </CardContent>
    </Card>
  )
}

export default function AccountsList() {
  const accounts = useData(loadAccounts)
  const entries = useData(listEntries)
  const ids = (accounts.data ?? []).flatMap((a) => a.machines.map((m) => m.id))
  const trips = useData(() => listAccountTrips(ids, 120), [ids.join()])
  const [adding, setAdding] = useState(false)
  const t = today()
  const err = accounts.error ?? entries.error

  return (
    <>
      <PageTitle title="Accounts" sub={`Every place you have machines. Sales are the last 28 full days, ${shortDate(addDays(t, -28))} to ${shortDate(addDays(t, -1))}, after refunds.`}>
        <Button size="lg" disabled={!accounts.data} onClick={() => setAdding(true)}><Plus /> Add entry</Button>
      </PageTitle>
      <AccountTabs />
      {err && <div className="mb-4"><LoadError message={err} retry={() => { accounts.reload(); entries.reload() }} /></div>}
      {!accounts.data && !err && <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-52 rounded-xl" />)}</div>}
      {accounts.data && (
        <div className="space-y-7">
          <ComingUp accounts={accounts.data} entries={entries.data ?? []} onChange={entries.reload} />
          {VERTICALS.map(([v, label, Icon]) => {
            const list = accounts.data!.filter((a) => a.vertical === v)
              .sort((a, b) => sumDays(b.sales, addDays(t, -28), 28) - sumDays(a.sales, addDays(t, -28), 28))
            if (!list.length) return null
            const avgs = list.map((a) => weeklyAverage(a)).filter((x): x is number => x !== null)
            return (
              <section key={v} aria-label={label}>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 className="flex items-center gap-2 text-xl"><Icon className="size-5 text-primary" aria-hidden="true" />{label}</h2>
                  {avgs.length > 0 && <p className="text-sm text-muted-foreground">Average <b className="font-heading text-lg text-foreground">{dollars(avgs.reduce((s, x) => s + x, 0) / avgs.length)}</b> a week per account</p>}
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {list.map((a) => <AccountCard key={a.id} a={a} entries={entries.data ?? []} trips={trips.data ?? []} />)}
                </div>
              </section>
            )
          })}
          <CardDescription>Bars are the last 9 weeks, newest in gold. The dashed line is that account's average week over the last 28 days, or since it opened.</CardDescription>
        </div>
      )}
      {adding && accounts.data && <EntryDialog accounts={accounts.data.map((a) => ({ id: a.id, name: a.name, machine_ids: a.machines.map((m) => m.id) }))} onClose={() => setAdding(false)} onSaved={entries.reload} />}
    </>
  )
}
