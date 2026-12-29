import { useState } from "react"
import { Link, useParams } from "react-router-dom"
import { BellRing, Check, ChevronLeft, Eye, Flag, Percent, Pencil, Plus, Route, StickyNote, Trash2, UserRound } from "lucide-react"
import { toast } from "sonner"
import { LoadError } from "@/ops/Layout"
import { signedPhotoUrls, useData } from "@/ops/lib/api"
import { CHECK_DAYS, commissionText, compareAround, deleteEntry, holidaysBetween, listAccountTrips, listEntries, loadAccounts, openReminders, reminderTitle, saveAccountDetails, setReminderDone, sharedEntryIds, type Account, type AccountTrip, type Entry, type EntryKind } from "@/ops/lib/accounts"
import { addDays, fullDate, longDate, plural, shortDate, today, tsDay } from "@/ops/lib/format"
import { dollars } from "@/ops/lib/money"
import { p } from "@/ops/lib/paths"
import { VERTICALS, VerticalIcon } from "@/ops/lib/verticals"
import { TextLink } from "@/ops/components/TextLink"
import { Choice, DateTile, SalesChart, type Mark } from "@/ops/pages/accounts/parts"
import { ContractSection } from "@/ops/pages/accounts/ContractCard"
import { EntryDialog } from "@/ops/pages/accounts/EntryDialog"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/ops/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Textarea } from "@/ops/ui/textarea"

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))
const pct = (f: number) => `${f >= 0 ? "up" : "down"} ${Math.abs(Math.round(f * 100))}%`

/** Four weeks before a key date next to the four after. It never says the date caused anything. */
function BeforeAfter({ account, accounts, entry, entries }: { account: Account; accounts: Account[]; entry: Entry; entries: Entry[] }) {
  const c = compareAround(account, entry.entry_on, accounts)
  const from = addDays(entry.entry_on, -CHECK_DAYS), to = addDays(entry.entry_on, CHECK_DAYS - 1)
  const also = [
    ...entries.filter((e) => e.account_id === account.id && e.kind === "key_date" && e.id !== entry.id && e.entry_on >= from && e.entry_on <= to).map((e) => ({ day: e.entry_on, name: e.body })),
    ...holidaysBetween(from, to),
  ].sort((a, b) => a.day.localeCompare(b.day))
  const max = c ? Math.max(1, ...c.before.map((b) => b.total), ...c.after.map((b) => b.total)) : 1
  const row = (key: string, label: string, total: number, gold: boolean) => (
    <div key={key} className="grid grid-cols-[6.5rem_minmax(0,1fr)_3.25rem] items-center gap-2.5 text-sm">
      <span className={gold ? "font-semibold text-primary" : "text-muted-foreground"}>{label}</span>
      <span className="h-3"><span className={cn("block h-full rounded-[3px]", gold ? "bg-primary" : "bg-[#7d7159]")} style={{ width: `${Math.max(0, (total / max) * 100)}%` }} /></span>
      <span className="text-right font-semibold tabular-nums">{dollars(total)}</span>
    </div>
  )
  const inside = !!c && c.afterAvg >= c.low && c.afterAvg <= c.high
  return (
    <Card className="gap-4">
      <CardHeader><CardTitle>Before and after</CardTitle><p className="text-sm text-muted-foreground">{entry.body} · {longDate(entry.entry_on)}</p></CardHeader>
      <CardContent className="space-y-3.5">
        {!c ? <p className="text-sm">{account.name} wasn't open a full week before this date, so there's nothing to compare it with.</p> : <>
          {!c.done
            ? <p className="text-sm"><b>Too early to tell.</b> {c.daysIn} of {CHECK_DAYS} days are in. This fills in on {shortDate(c.ready)}.</p>
            : <p className="text-sm">Sales averaged <b>{dollars(c.afterAvg)} a week</b> after, against <b>{dollars(c.beforeAvg)}</b> before{c.beforeAvg > 0 && <> ({pct(c.afterAvg / c.beforeAvg - 1)})</>}.</p>}
          <div className="space-y-2">
            {c.before.map((b) => row(b.from, `Week ${shortDate(b.from)}`, b.total, false))}
            {c.after.map((b) => row(b.from, b.days === 7 ? `Week ${shortDate(b.from)}` : `${plural(b.days, "day")} so far`, b.total, true))}
          </div>
          <p className="text-sm text-[#cfc7b3]">
            {c.before.length > 1 ? <>Weeks here already ran from {dollars(c.low)} to {dollars(c.high)} before this date. </> : <>There's only one full week before this date, so take this lightly. </>}
            {!c.done ? (c.before.length > 1 && "A small change won't stand out from that.")
              : c.before.length > 1 && (inside ? "The new average sits inside that range, so it could be a normal swing." : "The new average is outside that range. Check what else changed before you credit it.")}
          </p>
          {c.others !== null && <p className="text-sm text-[#cfc7b3]">Your other {VERTICALS.find(([v]) => v === account.vertical)![1].toLowerCase()} accounts were {pct(c.others)} over the same weeks.</p>}
        </>}
        {also.length > 0 && (
          <div className="border-t pt-3 text-sm">
            <p className="font-semibold">Also going on</p>
            <ul className="mt-1 space-y-0.5">{also.map((x) => <li key={x.day + x.name}><span className="text-muted-foreground">{shortDate(x.day)}</span> · {x.name}</li>)}</ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Photos({ paths }: { paths: string[] }) {
  const urls = useData(() => signedPhotoUrls(paths), [paths.join()])
  return <div className="mt-2 flex flex-wrap gap-2">{paths.map((path, i) => <a key={path} href={urls.data?.[i]} target="_blank" rel="noreferrer" className="block size-16 overflow-hidden rounded-md bg-muted">{urls.data?.[i] && <img src={urls.data[i]} alt={`Photo ${i + 1}`} loading="lazy" className="size-full object-cover" />}</a>)}</div>
}

type Item = { key: string; day: string; type: "key" | "note" | "trip" | "opened"; entry?: Entry; trip?: AccountTrip }
const FILTERS = [["all", "All"], ["key", "Key dates"], ["note", "Notes"], ["trip", "Restocks"]] as const

function History({ account, entries, trips, shared, onEdit, onDelete }: { account: Account; entries: Entry[]; trips: AccountTrip[]; shared: Set<string>; onEdit: (e: Entry) => void; onDelete: (e: Entry) => void }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all")
  const [count, setCount] = useState(12)
  const mName = (id: string) => account.machines.find((m) => m.id === id)?.name ?? "Machine"
  const tripNotes = (t: AccountTrip) => [...t.machines.filter((m) => m.note?.trim()).map((m) => ({ who: account.machines.length > 1 ? mName(m.machine_id) : null, text: m.note! })), ...(t.notes ? [{ who: null, text: t.notes }] : [])]
  const items: Item[] = [
    // A reminder joins the history once it's done.
    ...entries.filter((e) => e.kind !== "reminder" || e.done_at).map((e) => ({ key: e.id, day: e.kind === "reminder" ? tsDay(e.done_at!) : e.entry_on, type: e.kind === "key_date" ? "key" as const : "note" as const, entry: e })),
    ...trips.map((t) => ({ key: t.id, day: t.trip_date, type: "trip" as const, trip: t })),
    ...(account.opened ? [{ key: "opened", day: account.opened, type: "opened" as const }] : []),
  ].filter((i) => filter === "all" || i.type === filter || (filter === "key" && i.type === "opened") || (filter === "note" && i.type === "trip" && tripNotes(i.trip!).length > 0))
    .sort((a, b) => b.day.localeCompare(a.day) || Number(a.type === "trip") - Number(b.type === "trip"))
  const thisYear = today().slice(0, 4)
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3"><CardTitle>History</CardTitle><Choice label="Show" value={filter} options={FILTERS} onChange={(v) => { setFilter(v); setCount(12) }} /></CardHeader>
      <CardContent>
        {!items.length && <p className="text-sm text-muted-foreground">Nothing here yet.</p>}
        <ol>
          {items.slice(0, count).map((i, n) => {
            const { entry: e, trip: t } = i
            const gold = i.type === "key" || i.type === "opened"
            const Icon = gold ? Flag : i.type === "trip" ? Route : e?.kind === "reminder" ? Check : StickyNote
            const tied = e?.trip_id ? trips.find((x) => x.id === e.trip_id) : undefined
            return (
              <li key={i.key} className="flex gap-3.5">
                <span className="flex flex-col items-center">
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", gold ? "bg-gold text-primary-foreground" : "bg-secondary text-[#d8d1bf]")}><Icon className="size-4" /></span>
                  {n < Math.min(count, items.length) - 1 && <span className="w-px flex-1 bg-input" />}
                </span>
                <div className="min-w-0 flex-1 pb-5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 whitespace-pre-line break-words pt-1 text-[0.9375rem] font-semibold leading-snug">{e ? e.body : i.type === "opened" ? "Opened" : "Restock"}</p>
                    <span className="shrink-0 pt-1.5 text-xs text-muted-foreground">{i.day.slice(0, 4) === thisYear ? longDate(i.day) : fullDate(i.day)}</span>
                  </div>
                  {i.type === "opened" && <p className="text-sm text-muted-foreground">First day of sales. Added automatically.</p>}
                  {t && <>
                    <p className="text-sm text-[#cfc7b3]">{[t.who, t.hours && plural(t.hours, "hour"), t.miles && `${t.miles} miles`].filter(Boolean).join(" · ")} · <TextLink to={`/trips/${t.id}`}>Open trip</TextLink></p>
                    {tripNotes(t).map((x, k) => <p key={k} className="mt-1 whitespace-pre-line text-sm">{x.who && <b className="font-semibold">{x.who}: </b>}{x.text}</p>)}
                  </>}
                  {e && <>
                    {e.kind === "reminder" && <p className="text-sm text-muted-foreground">Reminder done</p>}
                    {e.kind !== "reminder" && (e.trip_id
                      ? <p className="text-sm text-[#cfc7b3]"><TextLink to={`/trips/${e.trip_id}`}>{tied ? `${shortDate(tied.trip_date)} trip` : "Open trip"}</TextLink></p>
                      : e.kind === "key_date" && <p className="text-sm text-muted-foreground">Not tied to a trip. <TextLink to={`/log?entry=${e.id}`}>Log the trip</TextLink></p>)}
                    {e.photo_paths.length > 0 && <Photos paths={e.photo_paths} />}
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-4 text-xs font-semibold text-muted-foreground">
                      <button type="button" onClick={() => onEdit(e)} className="inline-flex h-7 items-center gap-1 hover:text-primary"><Pencil className="size-3" /> Edit</button>
                      <button type="button" onClick={() => onDelete(e)} className="inline-flex h-7 items-center gap-1 hover:text-destructive"><Trash2 className="size-3" /> Delete</button>
                      {shared.has(e.id) && <span className="inline-flex items-center gap-1 font-normal"><Eye className="size-3" /> Restockers can see this</span>}
                    </p>
                  </>}
                </div>
              </li>
            )
          })}
        </ol>
        {items.length > count && <Button variant="outline" className="w-full" onClick={() => setCount(count + 24)}>Show more ({items.length - count})</Button>}
      </CardContent>
    </Card>
  )
}

function DetailsDialog({ account, onClose, onSaved }: { account: Account; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(account.contact_name ?? "")
  const [info, setInfo] = useState(account.contact_info ?? "")
  const [note, setNote] = useState(account.pinned_note ?? "")
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await saveAccountDetails(account.id, { contact_name: name.trim() || null, contact_info: info.trim() || null, pinned_note: note.trim() || null }); toast.success("Saved"); onSaved(); onClose() }
    catch (e) { toast.error("Couldn't save", { description: errText(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto bg-card sm:max-w-md">
        <DialogHeader className="text-left"><DialogTitle className="font-heading uppercase tracking-wider">{account.name}</DialogTitle><DialogDescription>Only you can see these.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="acc-name">Contact</Label><Input id="acc-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name and role" className="h-11 text-base" /></div>
          <div className="space-y-1.5"><Label htmlFor="acc-info">Phone or email</Label><Input id="acc-info" maxLength={200} value={info} onChange={(e) => setInfo(e.target.value)} className="h-11 text-base" /></div>
          <div className="space-y-1.5"><Label htmlFor="acc-note">Pinned note</Label><Textarea id="acc-note" rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Access, hours, anything you always need" className="text-base" /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? <><Spinner /> Saving…</> : "Save"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function KeepHandy({ account, onEdit }: { account: Account; onEdit: () => void }) {
  const add = (t: string) => <button type="button" onClick={onEdit} className="font-semibold text-primary underline underline-offset-[3px]">{t}</button>
  const row = (Icon: typeof Percent, label: string, body: React.ReactNode) => (
    <div className="flex gap-3 py-3 first:pt-0 last:pb-0"><Icon className="mt-0.5 size-4 shrink-0 text-primary" /><div className="min-w-0 text-sm"><p className="text-xs text-muted-foreground">{label}</p><div className="whitespace-pre-line break-words">{body}</div></div></div>
  )
  return (
    <Card className="gap-4">
      <CardHeader><CardTitle>Keep handy</CardTitle><CardAction><button type="button" onClick={onEdit} className="text-xs font-semibold text-primary underline underline-offset-[3px]">Edit</button></CardAction></CardHeader>
      <CardContent className="divide-y">
        {row(Percent, "Commission", commissionText(account.terms))}
        {row(UserRound, "Contact", account.contact_name || account.contact_info ? [account.contact_name, account.contact_info].filter(Boolean).join("\n") : add("Add a name and number"))}
        {row(StickyNote, "Pinned note", account.pinned_note ?? add("Add a note"))}
      </CardContent>
    </Card>
  )
}

export default function AccountPage() {
  const { id = "" } = useParams()
  const accounts = useData(loadAccounts)
  const entries = useData(listEntries)
  const shared = useData(sharedEntryIds)
  const a = accounts.data?.find((x) => x.id === id)
  const machineKey = a?.machines.map((m) => m.id).join() ?? ""
  const trips = useData(() => listAccountTrips(machineKey ? machineKey.split(",") : []), [machineKey])
  // A phone starts on weeks: 63 daily bars get thin there.
  const [mode, setMode] = useState<"day" | "week">(() => (window.matchMedia("(max-width: 767px)").matches ? "week" : "day"))
  const [focus, setFocus] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ entry?: Entry; kind?: EntryKind } | null>(null)
  const [details, setDetails] = useState(false)
  const [deleting, setDeleting] = useState<Entry | null>(null)
  const [busy, setBusy] = useState(false)

  const back = <Button asChild variant="ghost" size="sm" className="-ml-3 mb-2"><Link to={p("/accounts")}><ChevronLeft /> Accounts</Link></Button>
  const err = accounts.error ?? entries.error
  if (err) return <>{back}<LoadError message={err} retry={() => { accounts.reload(); entries.reload() }} /></>
  if (!accounts.data || !entries.data) return <div className="space-y-4"><Skeleton className="shimmer h-9 w-64" /><Skeleton className="shimmer h-72 rounded-xl" /><Skeleton className="shimmer h-48 rounded-xl" /></div>
  if (!a) return <>{back}<p className="text-sm text-muted-foreground">That account doesn't exist.</p></>

  const t = today()
  const mine = entries.data.filter((e) => e.account_id === a.id)
  const keys = mine.filter((e) => e.kind === "key_date")
  const looked = keys.find((e) => e.id === focus) ?? keys[0]
  const marks: Mark[] = [...(a.opened ? [{ id: "opened", day: a.opened, label: "Opened" }] : []), ...keys.map((e) => ({ id: e.id, day: e.entry_on, label: e.body.length > 26 ? `${e.body.slice(0, 25).trim()}…` : e.body }))]
  const reminders = openReminders(mine)
  const Icon = VerticalIcon[a.vertical]
  const reload = () => { entries.reload(); shared.reload() }

  const finish = async (e: Entry) => {
    try {
      await setReminderDone([e.id], true); entries.reload()
      toast.success("Reminder done", { action: { label: "Undo", onClick: () => setReminderDone([e.id], false).then(entries.reload).catch(() => toast.error("Couldn't undo")) } })
    } catch (x) { toast.error("Couldn't save", { description: errText(x) }) }
  }
  const remove = async () => {
    if (!deleting) return
    setBusy(true)
    try { await deleteEntry(deleting); toast.success("Entry deleted"); setDeleting(null); reload() }
    catch (x) { toast.error("Couldn't delete", { description: errText(x) }) }
    finally { setBusy(false) }
  }

  return (
    <>
      {back}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold md:text-3xl">{a.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground"><Icon className="size-4 text-primary" aria-hidden="true" />{VERTICALS.find(([v]) => v === a.vertical)![1]} · {a.machines.length > 1 ? a.machines.map((m) => m.name).join(", ") : a.machines[0].type}{a.opened ? ` · Open since ${a.opened.slice(0, 4) === t.slice(0, 4) ? shortDate(a.opened) : fullDate(a.opened)}` : ""}</p>
        </div>
        <Button size="lg" className="w-full sm:w-auto" onClick={() => setDialog({})}><Plus /> Add entry</Button>
      </div>

      <div className="space-y-6">
        <Card className="gap-4">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3"><CardTitle>Sales and key dates</CardTitle><Choice label="Group sales" value={mode} options={[["day", "By day"], ["week", "By week"]] as const} onChange={setMode} /></CardHeader>
          <CardContent>
            <SalesChart sales={a.sales} opened={a.opened} mode={mode} marks={marks} restocks={(trips.data ?? []).map((x) => x.trip_date)} />
            {keys.length > 0 && (
              <div className="mt-3 border-t pt-3">
                <p className="mb-2 text-xs text-muted-foreground">{keys.length > 1 ? "Pick a key date to compare sales before and after it." : "Compared below, before and after."}</p>
                <div className="flex flex-wrap gap-1.5">
                  {keys.slice(0, 12).map((e) => (
                    <button key={e.id} type="button" aria-pressed={e.id === looked?.id} onClick={() => setFocus(e.id)}
                      className={cn("flex min-h-9 max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1 text-left text-xs font-semibold normal-case tracking-normal", e.id === looked?.id ? "border-primary text-primary" : "text-[#d8d1bf] hover:border-primary/50")}>
                      <Flag className="size-3 shrink-0" /><span className="truncate">{shortDate(e.entry_on)} · {e.body}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-5">
          <div className="min-w-0 space-y-6 lg:order-2 lg:col-span-2">
            {looked && <BeforeAfter account={a} accounts={accounts.data} entry={looked} entries={mine} />}
            <Card className="gap-4">
              <CardHeader><CardTitle className="flex items-center gap-2"><BellRing className="size-4 text-primary" /> Reminders</CardTitle><CardAction><button type="button" onClick={() => setDialog({ kind: "reminder" })} className="text-xs font-semibold text-primary underline underline-offset-[3px]">Add</button></CardAction></CardHeader>
              <CardContent className="divide-y">
                {!reminders.length && <p className="text-sm text-muted-foreground">None set.</p>}
                {reminders.map((e) => (
                  <div key={e.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <DateTile day={e.remind_on!} />
                    <button type="button" onClick={() => setDialog({ entry: e })} className="min-w-0 flex-1 text-left text-sm font-semibold normal-case tracking-normal hover:text-primary">{reminderTitle(e)}{e.remind_on! <= t && <span className="block text-xs text-warning">{e.remind_on === t ? "Today" : "Past due"}</span>}</button>
                    <Button variant="outline" size="sm" onClick={() => finish(e)}><Check /> Done</Button>
                  </div>
                ))}
              </CardContent>
            </Card>
            <KeepHandy account={a} onEdit={() => setDetails(true)} />
          </div>
          <div className="min-w-0 lg:col-span-3">
            <div className="mb-6 space-y-6"><ContractSection accountId={a.id} accountName={a.name} onChange={accounts.reload} /></div>
            {trips.error && <div className="mb-4"><LoadError message={trips.error} retry={trips.reload} /></div>}
            <History account={a} entries={mine} trips={trips.data ?? []} shared={shared.data ?? new Set()} onEdit={(entry) => setDialog({ entry })} onDelete={setDeleting} />
          </div>
        </div>
      </div>

      {dialog && <EntryDialog accounts={accounts.data.map((x) => ({ id: x.id, name: x.name, machine_ids: x.machines.map((m) => m.id) }))} accountId={a.id} entry={dialog.entry} kind={dialog.kind} onClose={() => setDialog(null)} onSaved={reload} />}
      {details && <DetailsDialog account={a} onClose={() => setDetails(false)} onSaved={accounts.reload} />}
      {deleting && (
        <Dialog open onOpenChange={(o) => !o && setDeleting(null)}>
          <DialogContent className="bg-card sm:max-w-sm">
            <DialogHeader className="text-left"><DialogTitle className="font-heading uppercase tracking-wider">Delete this entry?</DialogTitle><DialogDescription>"{deleting.body}" goes for good, with its photos, its reminder and anything restockers see from it. Trips stay.</DialogDescription></DialogHeader>
            <DialogFooter><Button variant="outline" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Button><Button variant="destructive" onClick={remove} disabled={busy}>{busy && <Spinner />}Delete</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
