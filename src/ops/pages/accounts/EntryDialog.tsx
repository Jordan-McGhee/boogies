import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { signedPhotoUrls, useData } from "@/ops/lib/api"
import { CHECK_DAYS, addEntries, listAccountTrips, removeEntryPhotos, shareEntry, sharedEntryIds, updateEntry, uploadEntryPhotos, type Entry, type EntryInput, type EntryKind } from "@/ops/lib/accounts"
import { addDays, daysBetween, longDate, shortDate, today } from "@/ops/lib/format"
import { selectCls } from "@/ops/lib/moneyUi"
import { p } from "@/ops/lib/paths"
import { DatePicker } from "@/ops/components/DatePicker"
import { PhotoPicker } from "@/ops/components/PhotoPicker"
import { Choice } from "@/ops/pages/accounts/parts"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { Switch } from "@/ops/ui/switch"
import { Textarea } from "@/ops/ui/textarea"

export type AccountName = { id: string; name: string; machine_ids: string[] }
const lab = "text-xs font-bold uppercase tracking-wider text-primary"
const KINDS = [["key_date", "Key date"], ["note", "Note"], ["reminder", "Reminder"]] as const

export function SwitchRow({ title, sub, checked, onChange, disabled }: { title: string; sub: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center gap-4 border-t py-3">
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-muted-foreground">{sub}</span></span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={title} />
    </label>
  )
}

/** Add a key date, note or reminder to one or more accounts, or edit one. */
export function EntryDialog({ accounts, accountId, kind: startKind = "key_date", entry, onClose, onSaved }: {
  accounts: AccountName[]; accountId?: string; kind?: EntryKind; entry?: Entry; onClose: () => void; onSaved: () => void
}) {
  const nav = useNavigate()
  const t = today()
  const [kind, setKind] = useState<EntryKind>(entry?.kind ?? startKind)
  const [picked, setPicked] = useState<string[]>(entry ? [entry.account_id] : accountId ? [accountId] : [])
  const [body, setBody] = useState(entry?.body ?? "")
  const [day, setDay] = useState(entry?.entry_on ?? t)
  const [remind, setRemind] = useState(entry ? !!entry.remind_on : true)
  const [remindOn, setRemindOn] = useState(entry?.remind_on ?? "")
  // null = follow the date: whichever restock happened that day.
  const [tripPick, setTripPick] = useState<string | null>(entry ? entry.trip_id ?? "" : null)
  const [files, setFiles] = useState<File[]>([])
  const [kept, setKept] = useState<{ path: string; url: string }[]>((entry?.photo_paths ?? []).map((path) => ({ path, url: "" })))
  const [share, setShare] = useState(false)
  const [wasShared, setWasShared] = useState(false)
  const [busy, setBusy] = useState(false)

  const entryId = entry?.id, photoKey = entry?.photo_paths.join("|") ?? ""
  useEffect(() => {
    if (!entryId) return
    sharedEntryIds().then((s) => { setShare(s.has(entryId)); setWasShared(s.has(entryId)) }).catch(() => null)
    const paths = photoKey ? photoKey.split("|") : []
    if (paths.length) signedPhotoUrls(paths).then((urls) => setKept((x) => x.map((k) => ({ ...k, url: urls[paths.indexOf(k.path)] ?? "" }))))
  }, [entryId, photoKey])

  const one = picked.length === 1 ? accounts.find((a) => a.id === picked[0]) : undefined
  const trips = useData(() => (one ? listAccountTrips(one.machine_ids) : Promise.resolve([])), [one?.id])
  const near = (trips.data ?? []).filter((x) => Math.abs(daysBetween(x.trip_date, day)) <= 21 || x.id === tripPick)
    .sort((a, b) => Math.abs(daysBetween(a.trip_date, day)) - Math.abs(daysBetween(b.trip_date, day)))
  const sameDay = near.find((x) => x.trip_date === day)
  const trip = one && kind !== "reminder" ? (tripPick ?? sameDay?.id ?? "") : ""
  const checkDay = remindOn || addDays(day, CHECK_DAYS)
  const reminderDay = kind === "reminder" ? remindOn : kind === "key_date" && remind ? checkDay : null
  const ready = !!body.trim() && picked.length > 0 && (kind !== "reminder" || !!remindOn)

  const save = async (logTrip = false) => {
    setBusy(true)
    try {
      const up = await uploadEntryPhotos(files)
      if (up.length < files.length) toast.warning(`${files.length - up.length} photo${files.length - up.length === 1 ? "" : "s"} didn't upload`, { description: "Edit the entry to add them again." })
      const input: EntryInput = { kind, body: body.trim(), entry_on: kind === "reminder" ? entry?.entry_on ?? t : day, trip_id: trip || null, photo_paths: [...kept.map((k) => k.path), ...up], remind_on: reminderDay || null }
      let saved: { id: string; account_id: string }[]
      if (entry) {
        await updateEntry(entry, input)
        const gone = entry.photo_paths.filter((x) => !input.photo_paths.includes(x))
        await removeEntryPhotos(gone)
        saved = [entry]
      } else saved = await addEntries(picked.map((account_id) => ({ ...input, account_id })))
      if (share || wasShared) {
        try { for (const s of saved) await shareEntry({ id: s.id, body: input.body, trip_id: input.trip_id }, accounts.find((a) => a.id === s.account_id)?.machine_ids ?? [], share) }
        catch (e) { toast.warning("Saved, but restockers' view didn't update", { description: e instanceof Error ? e.message : String(e) }) }
      }
      toast.success(entry ? "Entry updated" : `${KINDS.find(([k]) => k === kind)![1]} saved`)
      onSaved(); onClose()
      if (logTrip && saved[0]) nav(p(`/log?entry=${saved[0].id}`))
    } catch (e) {
      toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) })
    } finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92svh] grid-cols-[minmax(0,1fr)] overflow-y-auto bg-card p-5 sm:max-w-lg sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="font-heading uppercase tracking-wider">{entry ? "Edit entry" : "Add entry"}</DialogTitle>
          <DialogDescription>{kind === "key_date" ? "Something that could move sales. It gets a marker on the sales chart." : kind === "note" ? "Anything worth remembering about this place." : "You get an email that morning, and it shows on Home until you mark it done."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Choice label="Entry type" value={kind} options={KINDS} onChange={setKind} className="grid grid-cols-3" />
          <div className="space-y-1.5">
            <Label className={lab}>Account</Label>
            {entry ? <p className="text-sm font-semibold">{one?.name}</p> : (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Accounts">
                {accounts.map((a) => {
                  const on = picked.includes(a.id)
                  return <button key={a.id} type="button" aria-pressed={on} onClick={() => { setPicked(on ? picked.filter((x) => x !== a.id) : [...picked, a.id]); setTripPick(null) }}
                    className={cn("h-10 rounded-md border px-3 text-xs font-semibold", on ? "border-primary bg-primary text-primary-foreground" : "text-[#d8d1bf] hover:border-primary/50")}>{a.name}</button>
                })}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="entry-body" className={lab}>{kind === "key_date" ? "What happened" : kind === "note" ? "Note" : "Remind me to"}</Label>
            {kind === "key_date"
              ? <Input id="entry-body" maxLength={120} value={body} placeholder="Posters delivered" onChange={(e) => setBody(e.target.value)} className="h-11 text-base" />
              : <Textarea id="entry-body" rows={3} maxLength={500} value={body} placeholder={kind === "note" ? "Who to ask for, where to park, what they said" : "Ask about the monthly minimum"} onChange={(e) => setBody(e.target.value)} className="text-base" />}
          </div>
          {kind === "reminder"
            ? <div className="space-y-1.5"><Label className={lab}>Remind me on</Label><DatePicker value={remindOn} min={entry?.remind_on && entry.remind_on < t ? entry.remind_on : t} label="Remind me on" className="h-11 w-full" onChange={setRemindOn} /></div>
            : <div className="space-y-1.5"><Label className={lab}>Date</Label><DatePicker value={day} max={t} label="Date" className="h-11 w-full" onChange={(v) => { setDay(v); if (!entry) setTripPick(null) }} /></div>}
          {one && kind !== "reminder" && (
            <div className="space-y-1.5">
              <Label htmlFor="entry-trip" className={lab}>Trip</Label>
              <select id="entry-trip" value={trip} onChange={(e) => setTripPick(e.target.value)} className={cn(selectCls, "h-11 w-full text-base")}>
                <option value="">{sameDay || trip ? "Not tied to a trip" : `No ${one.name} trip on ${shortDate(day)}`}</option>
                {near.map((x) => <option key={x.id} value={x.id}>{longDate(x.trip_date)}{x.who ? ` · ${x.who}` : ""}</option>)}
              </select>
              {!entry && !trip && !trips.loading && !sameDay && <Button type="button" variant="outline" size="sm" disabled={!ready || busy} onClick={() => save(true)}>Save and log this trip</Button>}
            </div>
          )}
          {kind !== "reminder" && (
            <div className="space-y-1.5"><Label className={lab}>Photos <span className="font-normal normal-case tracking-normal text-muted-foreground">optional</span></Label>
              <PhotoPicker files={files} onChange={setFiles} disabled={busy} saved={kept} onRemoveSaved={(path) => setKept((x) => x.filter((k) => k.path !== path))} />
            </div>
          )}
          <div>
            {kind === "key_date" && <SwitchRow title="Remind me to check sales" sub={remind ? `On ${longDate(checkDay)}` : "After 4 weeks of sales are in"} checked={remind} onChange={setRemind} disabled={busy} />}
            <SwitchRow title="Show to restockers" sub="On Pack for mini markets, on Log for bars, until someone clears it" checked={share} onChange={setShare} disabled={busy} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => save()} disabled={busy || !ready}>{busy ? <><Spinner /> Saving…</> : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
