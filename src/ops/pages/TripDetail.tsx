import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { ChevronLeft, X, Camera, PencilLine, StickyNote, Refrigerator, CalendarClock, PackageX, CircleCheck, Undo2, FileText, Archive, ArchiveRestore, ShoppingCart } from "lucide-react"
import { toast } from "sonner"
import { LoadError } from "@/ops/Layout"
import { KindBadge } from "@/ops/pages/MyTrips"
import { TripEntries } from "@/ops/components/AccountExtras"
import { TextLink } from "@/ops/components/TextLink"
import { MachinePicker } from "@/ops/components/MachinePicker"
import { DatePicker } from "@/ops/components/DatePicker"
import { archiveTrips, deleteTripPhotos, logPhotoChanges, type Photo, getMachineNotes, getTrip, getTripExtras, updateMachineNotes, listMachines, markPaid, updateTrip, uploadPhotos, useData, type Edit } from "@/ops/lib/api"
import { fullDate, longDate, money, num, owedFor, shortDate, today, tsDay, when } from "@/ops/lib/format"
import { useAuth } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { PhotoDrop } from "@/ops/components/DropBox"
import { usd } from "@/ops/lib/money"
import { linkReceipts, looseReceipts, tripReceipts, type RunReceipt } from "@/ops/lib/shoppingRuns"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/ops/ui/card"
import { Badge } from "@/ops/ui/badge"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Textarea } from "@/ops/ui/textarea"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"

const FIELD: Record<string, string> = { trip_date: "Date", hours: "Hours", miles: "Miles", notes: "Notes", paid_at: "Paid", archived_at: "Archived" }
const show = (k: string, v: unknown) => {
  if (v === null || v === undefined || v === "") return "none"
  if (k === "trip_date") return shortDate(String(v))
  if (k === "paid_at" || k === "archived_at") return shortDate(tsDay(String(v)))
  return String(v)
}

export default function TripDetail() {
  const { id = "" } = useParams()
  const { member, session } = useAuth()
  const owner = member?.role === "owner"
  const trip = useData(() => getTrip(id), [id])
  const extras = useData(() => getTripExtras(id), [id])
  const machines = useData(() => listMachines("all"))
  const mnotes = useData(() => getMachineNotes(id), [id])
  const shopping = trip.data?.kind === "shopping"
  const receipts = useData(() => (shopping ? tripReceipts(id) : Promise.resolve([] as RunReceipt[])), [id, shopping])
  const loose = useData(() => (shopping && trip.data ? looseReceipts(trip.data.trip_date) : Promise.resolve([] as RunReceipt[])), [id, shopping, trip.data?.trip_date])
  const [linking, setLinking] = useState(false)
  const [editing, setEditing] = useState(false)
  const [paying, setPaying] = useState(false)
  const [adding, setAdding] = useState(false)
  const [archiving, setArchiving] = useState(false)

  const t = trip.data
  const reload = () => { trip.reload(); extras.reload(); mnotes.reload(); receipts.reload(); loose.reload() }
  const locked = (!!t?.paid_at || !!t?.archived_at) && !owner
  const mName = (mid: string | null) => machines.data?.find((m) => m.id === mid)?.name ?? ""

  if (trip.error) return <LoadError message={trip.error} retry={trip.reload} />
  if (!t) {
    if (trip.loading) return <div className="space-y-4"><Skeleton className="shimmer h-9 w-64" /><Skeleton className="shimmer h-48 rounded-xl" /><Skeleton className="shimmer h-32 rounded-xl" /></div>
    return <p className="text-sm text-muted-foreground">This trip doesn't exist, or it isn't one of yours. Back to <TextLink to="/trips">Trips</TextLink>.</p>
  }

  const who = (e: Edit) => (e.editor === session?.user.id ? "You" : owner ? (t.member_name ?? "Restocker") : "Jordan")
  const addLoose = async () => {
    const ls = loose.data ?? []
    setLinking(true)
    try {
      await linkReceipts(t.id, ls.map((r) => r.id))
      const all = [...(receipts.data ?? []), ...ls]
      await updateTrip(t.id, { notes: all.map((r) => `${r.vendor ?? "Receipt"} ${usd(r.total, true)}`).join(" · ") })
      toast.success(`${ls.length} receipt${ls.length === 1 ? "" : "s"} added to this run`); reload()
    } catch (e) { toast.error("Couldn't add", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setLinking(false) }
  }
  const togglePaid = async () => {
    setPaying(true)
    try { await markPaid([t.id], !t.paid_at); toast.success(t.paid_at ? "Marked unpaid" : "Marked paid"); reload() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setPaying(false) }
  }
  const toggleArchived = async () => {
    setArchiving(true)
    try { await archiveTrips([t.id], !t.archived_at); toast.success(t.archived_at ? "Trip unarchived" : "Trip archived", { description: t.archived_at ? "It's back in the trip list and totals." : "It's out of the trip list and totals. Find it under Archived." }); reload() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setArchiving(false) }
  }
  const addPhotos = async (files: File[]) => {
    if (!files.length) return
    setAdding(true)
    try {
      const n = await uploadPhotos(t.id, files)
      if (n < files.length) toast.warning(`${files.length - n} photo${files.length - n === 1 ? "" : "s"} didn't upload`)
      else toast.success(`${n} photo${n === 1 ? "" : "s"} added`)
      reload()
    } finally { setAdding(false) }
  }

  const flags = extras.data?.flags ?? []
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="-ml-3 mb-2"><Link to={p("/trips")}><ChevronLeft /> Trips</Link></Button>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Trip · {longDate(t.trip_date)}</h1>
          <div className="mt-2"><KindBadge kind={t.kind} /></div>
          {owner && t.member_name && <p className="mt-1 text-sm text-muted-foreground">{t.member_name}{t.source === "backfill" ? " · added from past records" : ""}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {owner && (
            <Button variant="outline" disabled={archiving} onClick={toggleArchived}>
              {archiving ? <Spinner /> : t.archived_at ? <ArchiveRestore /> : <Archive />}{t.archived_at ? "Unarchive" : "Archive"}
            </Button>
          )}
          {owner && !t.owner_trip && (
            <Button variant="outline" disabled={paying} onClick={togglePaid}>
              {paying ? <Spinner /> : t.paid_at ? <Undo2 /> : <CircleCheck />}{t.paid_at ? "Mark unpaid" : "Mark paid"}
            </Button>
          )}
          <Button disabled={locked} onClick={() => setEditing(true)}><PencilLine /> Edit this trip</Button>
        </div>
      </div>
      {t.archived_at && (
        <p className="-mt-3 mb-5 flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          <Archive className="size-4 shrink-0" />Archived {shortDate(tsDay(t.archived_at))}. It doesn't count toward owed totals or last restock dates.
        </p>
      )}
      {locked && !t.archived_at && <p className="-mt-3 mb-5 text-xs text-muted-foreground">This trip is paid, so it can't be changed. Ask Jordan if something's off.</p>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card className="gap-0 overflow-hidden py-0">
            {shopping ? (
              <div className="border-b bg-secondary/60 px-6 py-5">
                <p className="mb-3 text-2xs font-bold uppercase tracking-wider text-muted-foreground">Receipts on this run</p>
                {(receipts.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No receipts linked yet. Upload one in <TextLink to="/money/receipts">Receipts</TextLink> and tick "Log as a shopping run".</p>}
                <div className="divide-y">
                  {(receipts.data ?? []).map((r) => (
                    <div key={r.id} className="flex items-center gap-3 py-2 text-sm">
                      <ShoppingCart className="size-4 text-primary" /><span className="flex-1 font-semibold">{r.vendor ?? "Receipt"}</span><span className="tabular-nums">{usd(r.total, true)}</span>
                    </div>
                  ))}
                </div>
                {(receipts.data ?? []).length > 1 && <p className="mt-2 text-right text-sm font-semibold">Total {usd((receipts.data ?? []).reduce((a, r) => a + (r.total ?? 0), 0), true)}</p>}
                {(loose.data ?? []).length > 0 && (
                  <Button variant="outline" size="sm" className="mt-3" disabled={linking} onClick={addLoose}>{linking && <Spinner />}Add {(loose.data ?? []).length} more receipt{(loose.data ?? []).length === 1 ? "" : "s"} from this day</Button>
                )}
                <p className="mt-3 text-xs"><TextLink to="/money/receipts">Open Receipts</TextLink></p>
              </div>
            ) : (
            <div className="border-b bg-secondary/60 px-6 py-5">
              <p className="mb-3 text-2xs font-bold uppercase tracking-wider text-muted-foreground">Machines restocked</p>
              <div className="flex flex-wrap gap-2.5">
                {t.machine_ids.length === 0 && <span className="text-sm text-muted-foreground">None listed</span>}
                {t.machine_ids.map((m) => (
                  <span key={m} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 font-heading text-lg font-bold uppercase tracking-wide text-primary-foreground shadow-[3px_3px_0_#fad458]">
                    <Refrigerator className="size-4 opacity-80" />{mName(m) || "…"}
                  </span>
                ))}
              </div>
            </div>
            )}
            <div className="grid grid-cols-3 divide-x">
              {([["Hours", String(t.hours), "× $20"], ["Miles", String(t.miles), "× $0.70"], [t.owner_trip ? "Tracked" : "Owed", money(t.owed), t.paid_at ? `Paid ${shortDate(tsDay(t.paid_at))}` : t.owner_trip ? "Owner trip · not paid out" : "Unpaid"]] as const).map(([k, v, sub]) => (
                <div key={k} className="px-4 py-5 text-center sm:px-6">
                  <p className="text-2xs font-bold uppercase tracking-wider text-muted-foreground">{k}</p>
                  <p className={`mt-1 font-heading text-2xl font-bold sm:text-3xl ${k === "Owed" || k === "Tracked" ? "text-primary" : ""}`}>{v}</p>
                  <p className={`mt-0.5 text-xs ${k === "Owed" && t.paid_at ? "text-success" : "text-muted-foreground"}`}>{sub}</p>
                </div>
              ))}
            </div>
          </Card>

          {Object.keys(mnotes.data ?? {}).length > 0 && (
            <Card className="gap-3">
              <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><StickyNote className="size-4 text-primary" /> Machine notes</CardTitle></CardHeader>
              <CardContent className="divide-y">
                {t.machine_ids.filter((m) => mnotes.data?.[m]).map((m) => (
                  <div key={m} className="py-2.5">
                    <p className="text-2xs font-bold uppercase tracking-wider text-primary">{mName(m) || "Machine"}</p>
                    <p className="mt-0.5 whitespace-pre-line text-sm">{mnotes.data![m]}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {t.notes && (
            <Card className="gap-3 border-l-4 border-l-brand-pink">
              <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><StickyNote className="size-4 text-primary" /> {t.kind === "shopping" ? "Stores" : "Restocker's note"}</CardTitle></CardHeader>
              <CardContent><p className="whitespace-pre-line text-base leading-relaxed">{t.notes}</p></CardContent>
            </Card>
          )}

          {flags.length > 0 && (
            <Card className="gap-3">
              <CardHeader><CardTitle className="text-sm">Flagged on this trip</CardTitle></CardHeader>
              <CardContent className="divide-y">
                {flags.map((f) => (
                  <div key={f.id} className="flex items-center gap-3 py-2.5 text-sm">
                    {f.kind === "expiring" ? <CalendarClock className="size-4 shrink-0 text-warning" /> : <PackageX className="size-4 shrink-0 text-destructive" />}
                    <span className="flex-1 font-medium">{f.item}</span>
                    <span className="text-xs text-muted-foreground">{f.kind === "expiring" ? `${mName(f.machine_id) || "Machine"} · ${f.expires_on ? fullDate(f.expires_on) : ""}` : "Storage unit low"}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <TripEntries tripId={t.id} />

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-sm">Photos <Badge variant="secondary">{extras.data?.photos.length ?? t.photo_count}</Badge></CardTitle></CardHeader>
            <CardContent>
              <PhotoArea drop={!locked} busy={adding} onFiles={addPhotos}>
                {extras.loading && !extras.data && Array.from({ length: t.photo_count }).map((_, i) => <Skeleton key={i} className="shimmer aspect-square rounded-lg" />)}
                {extras.data?.photos.map((ph) => (
                  <a key={ph.id} href={ph.url} target="_blank" rel="noreferrer" className="relative block aspect-square overflow-hidden rounded-lg bg-muted">
                    {ph.url && <img src={ph.url} alt="Trip photo" loading="lazy" className="size-full object-cover" />}
                  </a>
                ))}
                {!locked && (
                  <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-primary/40 text-primary hover:bg-secondary/40">
                    {adding ? <Spinner /> : <Camera className="size-5" />}<span className="text-3xs font-semibold uppercase tracking-wider">Add</span>
                    <input type="file" accept="image/*" multiple hidden disabled={adding} onChange={(e) => { addPhotos(Array.from(e.target.files ?? [])); e.target.value = "" }} />
                  </label>
                )}
              </PhotoArea>
            </CardContent>
          </Card>

          {extras.data?.rawNote && (
            <Card className="gap-3">
              <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><FileText className="size-4 text-primary" /> Original quick note</CardTitle></CardHeader>
              <CardContent><pre className="whitespace-pre-wrap font-sans text-sm text-muted-foreground">{extras.data.rawNote}</pre></CardContent>
            </Card>
          )}
        </div>

        <Card className="lg:col-span-2">
          <CardHeader><CardTitle className="text-sm">Edit history</CardTitle></CardHeader>
          <CardContent>
            <ol className="relative space-y-6 border-l pl-5">
              {(extras.data?.edits ?? []).map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[26px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-card" />
                  <div className="flex justify-between gap-3 text-xs text-muted-foreground"><span className="font-semibold text-foreground">{who(e)}</span>{when(e.changed_at)}</div>
                  <ul className="mt-1 space-y-0.5 text-sm">
                    {Object.entries(e.changes).map(([k, [a, b]]) => (
                      <li key={k}>{k === "photos" ? `Photos: ${[Number(a) && `${a} added`, Number(b) && `${b} removed`].filter(Boolean).join(", ")}` : <>{k.startsWith("machine_note:") ? `${k.slice(13)} note` : FIELD[k] ?? k} {k === "notes" || k.startsWith("machine_note:") ? "changed" : <><s className="text-muted-foreground">{show(k, a)}</s> → <b>{show(k, b)}</b></>}</>}</li>
                    ))}
                  </ul>
                </li>
              ))}
              <li className="relative">
                <span className="absolute -left-[26px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-card" />
                <div className="flex justify-between gap-3 text-xs text-muted-foreground"><span className="font-semibold text-foreground">{owner ? (t.member_name ?? "Restocker") : "You"}</span>{when(t.created_at)}</div>
                <p className="mt-1 text-sm">{t.source === "backfill" ? "Added from past records" : t.source === "note" ? "Submitted from a quick note" : "Submitted trip"}</p>
              </li>
            </ol>
            <p className="mt-6 text-xs text-muted-foreground">
              {owner ? <>Restocker edits show up in <TextLink to="/alerts">Notifications</TextLink>, not by email.</> : "Edits notify Jordan in the app only, not by email."}
            </p>
          </CardContent>
        </Card>
      </div>

      {editing && machines.data && (
        <EditDialog trip={t} machines={machines.data} notes={mnotes.data ?? {}} photos={extras.data?.photos ?? []} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload() }} />
      )}
    </>
  )
}

/** The trip's photo grid. Takes dropped photos unless the trip is locked. */
function PhotoArea({ drop, busy, onFiles, children }: { drop: boolean; busy: boolean; onFiles: (f: File[]) => void; children: React.ReactNode }) {
  const grid = <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{children}</div>
  return drop ? <PhotoDrop disabled={busy} onFiles={onFiles}>{grid}</PhotoDrop> : grid
}

/** Photo grid for Edit trip: X marks a photo for removal (with Undo), Add queues new ones. Nothing changes until save. */
function PhotoEditor({ photos, removed, onRemoved, files, onFiles, disabled }: {
  photos: Photo[]; removed: string[]; onRemoved: (ids: string[]) => void; files: File[]; onFiles: (f: File[]) => void; disabled: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  return (
    <div className="space-y-2">
      <PhotoDrop disabled={disabled} onFiles={(f) => onFiles([...files, ...f])}>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {photos.map((ph, i) => {
            const gone = removed.includes(ph.id)
            return (
              <div key={ph.id} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                {ph.url && <img src={ph.url} alt={`Photo ${i + 1}`} className="size-full object-cover" />}
                {gone ? (
                  <button type="button" disabled={disabled} onClick={() => onRemoved(removed.filter((x) => x !== ph.id))}
                    className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-black/70 text-3xs font-bold uppercase tracking-wider text-primary">
                    <Undo2 className="size-4" /> Undo
                  </button>
                ) : (
                  <button type="button" aria-label={`Remove photo ${i + 1}`} disabled={disabled} onClick={() => onRemoved([...removed, ph.id])}
                    className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"><X className="size-3.5" /></button>
                )}
              </div>
            )
          })}
          {urls.map((u, i) => (
            <div key={u} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
              <img src={u} alt={`New photo ${i + 1}`} className="size-full object-cover" />
              <Badge className="absolute left-1 top-1 bg-brand-pink text-3xs text-[#121212]">New</Badge>
              <button type="button" aria-label={`Remove new photo ${i + 1}`} disabled={disabled} onClick={() => onFiles(files.filter((_, j) => j !== i))}
                className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"><X className="size-3.5" /></button>
            </div>
          ))}
          <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}
            className="aspect-square h-auto flex-col gap-1 border-dashed border-primary/40 text-primary">
            <Camera className="size-5" /><span className="text-3xs">Add</span>
          </Button>
          <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles([...files, ...Array.from(e.target.files ?? [])]); e.target.value = "" }} />
        </div>
      </PhotoDrop>
      <p className="text-xs text-muted-foreground">
        {files.length || removed.length ? <>On save: {[files.length && `${files.length} added`, removed.length && `${removed.length} removed`].filter(Boolean).join(", ")}. </> : null}
        Nothing changes until you tap Save changes.
      </p>
    </div>
  )
}

function EditDialog({ trip, machines, notes: initialNotes, photos, onClose, onSaved }: {
  notes: Record<string, string>; photos: Photo[]
  trip: NonNullable<Awaited<ReturnType<typeof getTrip>>>; machines: Awaited<ReturnType<typeof listMachines>>; onClose: () => void; onSaved: () => void
}) {
  const [date, setDate] = useState(trip.trip_date)
  const [ms, setMs] = useState(trip.machine_ids)
  const [hours, setHours] = useState(String(trip.hours))
  const [miles, setMiles] = useState(String(trip.miles))
  const [notes, setNotes] = useState(trip.notes ?? "")
  const [mn, setMn] = useState<Record<string, string>>(initialNotes)
  const [removed, setRemoved] = useState<string[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const patch: Parameters<typeof updateTrip>[1] = {}
      if (date !== trip.trip_date) patch.trip_date = date
      if (num(hours) !== trip.hours) patch.hours = num(hours)
      if (num(miles) !== trip.miles) patch.miles = num(miles)
      if ((notes.trim() || null) !== trip.notes) patch.notes = notes.trim() || null
      const sameMachines = ms.length === trip.machine_ids.length && ms.every((m) => trip.machine_ids.includes(m))
      await updateTrip(trip.id, patch, sameMachines ? undefined : ms)
      const changed = Object.fromEntries(ms.filter((m) => (mn[m]?.trim() || "") !== (initialNotes[m] ?? "")).map((m) => [m, mn[m] ?? null]))
      await updateMachineNotes(trip.id, changed)
      let added = 0
      if (files.length) {
        added = await uploadPhotos(trip.id, files)
        if (added < files.length) toast.warning(`${files.length - added} photo${files.length - added === 1 ? "" : "s"} didn't upload`)
      }
      const gone = photos.filter((x) => removed.includes(x.id))
      await deleteTripPhotos(gone)
      await logPhotoChanges(trip.id, added, gone.length)
      toast.success("Trip updated")
      onSaved()
    } catch (e) {
      toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) })
    } finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">Edit trip</DialogTitle><DialogDescription>Changes are saved to the edit history.</DialogDescription></DialogHeader>
        <div className="space-y-5">
          {trip.kind !== "shopping" && <MachinePicker machines={machines.filter((m) => m.kind === trip.kind)} value={ms} onChange={setMs} className="xl:grid-cols-2" />}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="col-span-2 space-y-1.5 sm:col-span-1"><Label className="text-xs font-bold uppercase tracking-wider text-primary">Date</Label><DatePicker value={date} max={today()} label="Trip date" className="h-11 w-full" onChange={setDate} /></div>
            <div className="space-y-1.5"><Label className="text-xs font-bold uppercase tracking-wider text-primary">Hours</Label><Input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} className="h-11" /></div>
            <div className="space-y-1.5"><Label className="text-xs font-bold uppercase tracking-wider text-primary">Miles</Label><Input inputMode="decimal" value={miles} onChange={(e) => setMiles(e.target.value)} className="h-11" /></div>
          </div>
          <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">Owed: <b>{money(owedFor(num(hours), num(miles)))}</b></p>
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wider text-primary">Photos</Label>
            <PhotoEditor photos={photos} removed={removed} onRemoved={setRemoved} files={files} onFiles={setFiles} disabled={busy} />
          </div>
          {ms.map((m) => (
            <div key={m} className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-primary">{machines.find((x) => x.id === m)?.name ?? "Machine"} note</Label>
              <Textarea rows={2} maxLength={1000} value={mn[m] ?? ""} onChange={(e) => setMn({ ...mn, [m]: e.target.value })} />
            </div>
          ))}
          <div className="space-y-1.5"><Label className="text-xs font-bold uppercase tracking-wider text-primary">Trip notes</Label><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy || !ms.length}>{busy ? <><Spinner /> Saving…</> : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
