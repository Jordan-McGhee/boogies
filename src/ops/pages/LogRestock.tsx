import { showcase } from "@/ops/lib/showcase"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { AiTag } from "@/ops/components/Ai"
import { Plus, X, Sparkles, CheckCircle2, CloudOff, CalendarClock, PackagePlus, Pin, Save, FileClock, Play, Trash2, CloudCheck } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { MachinePicker } from "@/ops/components/MachinePicker"
import { DatePicker } from "@/ops/components/DatePicker"
import { PhotoPicker } from "@/ops/components/PhotoPicker"
import { TextLink } from "@/ops/components/TextLink"
import { KIND_LABEL, addNotices, createTrip, deleteDraft, getMyDraft, lastVisitNotes, removePhotos, saveDraft, signedPhotoUrls, uploadDraftPhotos, type LastVisit, type TripDraft, listExpiring, listMachines, type TripKind, listNotices, listProducts, shortName, type Notice, splitList, uploadPhotos, useData, type Machine, type NewTrip, type Product, type Suggestion, toSuggestions } from "@/ops/lib/api"
import { AccountExtras } from "@/ops/components/AccountExtras"
import { linkEntryToTrip, listAccountNames, listEntries, saveExtras, type Extra } from "@/ops/lib/accounts"
import { p } from "@/ops/lib/paths"
import { LastVisitLine, NoticeBanner, NoticeDialog, NoticeSuggestions } from "@/ops/components/Notices"
import { UsualMilesHint } from "@/ops/components/UsualMiles"
import { useUsualMiles } from "@/ops/lib/usualMiles"
import { addDays, daysBetween, longDate, money, num, owedFor, plural, shortDate, today, todayLong, tsDay, when } from "@/ops/lib/format"
import { useMember } from "@/ops/lib/auth"
import { usd } from "@/ops/lib/money"
import { lastShoppingMiles, linkReceipts, looseReceipts } from "@/ops/lib/shoppingRuns"
import { callFunction } from "@/ops/lib/supabase"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"
import { byName } from "@/ops/lib/sort"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/ops/ui/command"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/ops/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/ops/ui/tabs"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Textarea } from "@/ops/ui/textarea"
import { Badge } from "@/ops/ui/badge"
import { Separator } from "@/ops/ui/separator"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Toggle } from "@/ops/ui/toggle"
import { Alert, AlertDescription, AlertTitle } from "@/ops/ui/alert"
import { Checkbox } from "@/ops/ui/checkbox"
import { cn } from "@/lib/utils"

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <Label className="text-xs font-bold uppercase tracking-wider text-primary">{title}</Label>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

export type Exp = { name: string; machine: string; date: string; product_id?: string | null }
type Draft = {
  trip_date: string; machines: string[]; hours: string; miles: string; notes: string; expiring: Exp[]; low: string[]; lowText: string; notices: Suggestion[]
  /** machine id -> this trip's note for it. Pinned ones also become machine notices. */
  machineNotes: Record<string, string>; pins: string[]
  /** Owner only: notes and key dates for the account, saved with the trip. */
  extras: Extra[]
}
const emptyDraft = (): Draft => ({ trip_date: today(), machines: [], hours: "", miles: "", notes: "", expiring: [], low: [], lowText: "", notices: [], machineNotes: {}, pins: [], extras: [] })
/** A saved draft back into the form, filling anything older drafts didn't have. */
const fromSaved = (payload: Record<string, unknown>): Draft => ({ ...emptyDraft(), ...(payload as Partial<Draft>) })
const isBlank = (d: Draft) => JSON.stringify({ ...d, trip_date: "" }) === JSON.stringify({ ...emptyDraft(), trip_date: "" })
const STALE_DAYS = 3

function ExpiringCard({ machines, selected, items, onChange }: { machines: Machine[]; selected: string[]; items: Exp[]; onChange: (x: Exp[]) => void }) {
  const t = today()
  const known = useData(() => listExpiring(addDays(t, 21)))
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState<{ name: string; date: string } | null>(null)
  const usable = machines.filter((m) => !m.soon)
  const [machine, setMachine] = useState("")
  const label = (id: string) => shortName(machines.find((m) => m.id === id)?.name ?? "")

  // One row per product: the soonest date we know about.
  const options = useMemo(() => {
    const seen = new Map<string, { name: string; date: string; product_id: string }>()
    for (const s of known.data ?? []) {
      if (!s.product || !s.expires_on || s.expires_on < t) continue
      if (!seen.has(s.product.id)) seen.set(s.product.id, { name: s.product.name, date: s.expires_on, product_id: s.product.id })
    }
    return [...seen.values()].sort((a, b) => byName(a.name, b.name))
  }, [known.data, t])

  const add = (name: string, date: string, product_id: string | null = null) => {
    onChange([...items, { name, machine, date, product_id }]); setOpen(false); setCustom(null)
    toast.success("Added", { description: `${name} · ${label(machine)} · ${shortDate(date)}` })
  }
  const taken = (n: string) => items.some((i) => i.name === n && i.machine === machine)

  return (
    <Card>
      <CardHeader><CardTitle className="text-sm">Expiring soon?</CardTitle><CardDescription>Optional. Anything you saw that's close to its date.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {items.map((it, i) => {
          const d = daysBetween(t, it.date)
          return (
            <div key={i} className="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{it.name}</p><p className="text-xs text-muted-foreground">{label(it.machine)}</p></div>
              <Badge variant="outline" className={d <= 10 ? "border-warning/30 text-warning" : ""}>{shortDate(it.date)} · {d}d</Badge>
              <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label={`Remove ${it.name}`} onClick={() => onChange(items.filter((_, j) => j !== i))}><X className="size-3.5" /></Button>
            </div>
          )
        })}

        <Popover open={open} onOpenChange={(o) => {
          setOpen(o)
          if (!o) setCustom(null)
          else setMachine(usable.find((m) => selected.includes(m.id))?.id ?? usable[0]?.id ?? "")
        }}>
          <PopoverTrigger asChild><Button size="sm" className="w-full" disabled={!usable.length}><Plus /> Add item and date</Button></PopoverTrigger>
          <PopoverContent className="w-[min(92vw,22rem)] p-0" align="start">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-2">
              <span className="px-1 text-3xs font-bold uppercase tracking-widest text-muted-foreground">At</span>
              {usable.map((m) => (
                <button key={m.id} type="button" onClick={() => setMachine(m.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${machine === m.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{shortName(m.name)}</button>
              ))}
            </div>
            {!machine ? <p className="p-4 text-sm text-muted-foreground">Pick the machine first.</p> : custom ? (
              <div className="space-y-3 p-3">
                <div className="space-y-1.5"><Label className="text-xs">Item</Label><Input autoFocus value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder="e.g. Takis fuego 3.25oz" /></div>
                <div className="space-y-1.5"><Label className="text-xs">Expires</Label><DatePicker value={custom.date} min={t} label="Expires" className="w-full" onChange={(v) => setCustom({ ...custom, date: v })} /></div>
                <div className="flex gap-2"><Button variant="outline" size="sm" className="flex-1" onClick={() => setCustom(null)}>Back</Button>
                  <Button size="sm" className="flex-1" disabled={!custom.name.trim() || !custom.date} onClick={() => add(custom.name.trim(), custom.date)}>Add</Button></div>
              </div>
            ) : (
              <Command>
                <CommandInput placeholder="Search items…" />
                <CommandList>
                  <CommandEmpty>{known.loading ? "Loading…" : "Not in stock with a date. Add it below."}</CommandEmpty>
                  {options.length > 0 && (
                    <CommandGroup heading="Known to expire soon">
                      {options.map((k) => (
                        <CommandItem key={k.product_id} value={k.name} disabled={taken(k.name)} onSelect={() => add(k.name, k.date, k.product_id)} className="gap-2">
                          <CalendarClock className="text-warning" />
                          <span className="flex-1">{k.name}</span>
                          <span className="text-xs text-muted-foreground">{taken(k.name) ? "Added" : `${shortDate(k.date)} · ${daysBetween(t, k.date)}d`}</span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  )}
                </CommandList>
                <div className="border-t p-1"><Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => setCustom({ name: "", date: "" })}><PackagePlus /> Something else…</Button></div>
              </Command>
            )}
          </PopoverContent>
        </Popover>
        <p className="text-xs text-muted-foreground">The list comes from stock logged with dates in the next 3 weeks.</p>
      </CardContent>
    </Card>
  )
}

function LowCard({ low, lowText, onChange }: { low: string[]; lowText: string; onChange: (p: { low?: string[]; lowText?: string }) => void }) {
  const [adding, setAdding] = useState("")
  const parsed = splitList(lowText).filter((x) => !low.some((l) => l.toLowerCase() === x.toLowerCase()))
  const addOne = () => { const v = adding.trim(); if (v) onChange({ low: [...low, v] }); setAdding("") }
  return (
    <Card>
      <CardHeader><CardTitle className="text-sm">Storage unit low?</CardTitle><CardDescription>Add items one by one, or just type them</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {low.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {low.map((l) => (
              <Badge key={l} variant="secondary" className="h-8 gap-1 rounded-full pl-3 pr-1 text-xs normal-case">
                {l}
                <button type="button" aria-label={`Remove ${l}`} className="rounded-full p-1 hover:bg-primary/10" onClick={() => onChange({ low: low.filter((x) => x !== l) })}><X className="size-3" /></button>
              </Badge>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Input value={adding} placeholder="Item" onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addOne() } }} className="h-9" />
          <Button size="sm" variant="outline" className="h-9" onClick={addOne} disabled={!adding.trim()}><Plus /> Add</Button>
        </div>
        <Textarea rows={2} placeholder="low on cokes, red bull, maybe takis" value={lowText} onChange={(e) => onChange({ lowText: e.target.value })} />
        <p className="text-xs text-muted-foreground">{parsed.length ? <>We'll flag: {parsed.join(", ")}</> : "We turn what you type into the list when you submit."}</p>
      </CardContent>
    </Card>
  )
}

/** Restockers are owed for a trip; trips the owner logs are only tracked.
 *  Takes `owner` as a prop: it renders inside a toast, outside the page's providers, so it can't use hooks. */
function OwedLine({ total, owner }: { total: number; owner: boolean }) {
  return owner
    ? <>{money(total)} tracked on <TextLink to="/trips">Trips</TextLink>. Your own trips are never owed.</>
    : <>{money(total)} added to what you're owed on <TextLink to="/trips">My trips</TextLink>.</>
}

type Prefill = { machines: string[]; date: string }

/** Bar machine runs: machines, date, miles, hours and notes. No products, photos or HaHa. */
function BarTripForm({ machines, onDone, start }: { machines: Machine[] | null; onDone: (tripId: string) => void; start?: Prefill }) {
  const me = useMember()
  const [sel, setSel] = useState<string[]>(start?.machines ?? [])
  const [date, setDate] = useState(start?.date ?? today())
  const [hours, setHours] = useState("")
  const [miles, setMiles] = useState("")
  const [notes, setNotes] = useState("")
  const [extras, setExtras] = useState<Extra[]>([])
  const [sending, setSending] = useState(false)
  const posted = useData(async () => { try { return await listNotices() } catch { return [] } })
  const [editing, setEditing] = useState<Notice | null>(null)
  const total = owedFor(num(hours), num(miles))
  const ready = sel.length > 0 && (num(miles) > 0 || num(hours) > 0)
  const usual = useUsualMiles(sel, miles, setMiles)

  const send = async () => {
    setSending(true)
    try {
      const id = await createTrip({
        kind: "nicotine_tobacco", member_id: me.id, trip_date: date, hours: num(hours), miles: num(miles),
        notes: notes.trim() || null, source: "form", machine_ids: sel, flags: [],
      })
      await saveExtras(extras, sel, id, date)
      toast.success("Nicotine & Tobacco run saved", { description: <><OwedLine total={total} owner={me.role === "owner"} /> <TextLink to={`/trips/${id}`}>Open trip</TextLink></> })
      setSel([]); setDate(today()); setHours(""); setMiles(""); setNotes(""); setExtras([]); onDone(id)
    } catch (e) {
      toast.error("Couldn't submit", { description: e instanceof Error ? e.message : String(e) })
    } finally { setSending(false) }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardContent className="space-y-7">
          <Section title="Bar machines restocked">
            <MachinePicker machines={machines} value={sel} onChange={setSel} className="xl:grid-cols-2" />
            <div className="-mx-5"><NoticeBanner notices={(posted.data ?? []).filter((n) => sel.includes(n.machine_id))} prefix={(n) => machines?.find((m) => m.id === n.machine_id)?.name ?? ""} onEdit={setEditing} onCleared={posted.reload} /></div>
          </Section>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1"><Section title="Date"><DatePicker value={date} max={today()} label="Trip date" className="h-12 w-full" onChange={setDate} /></Section></div>
            <Section title="Miles"><Input inputMode="decimal" placeholder="0" value={miles} onChange={(e) => setMiles(e.target.value)} className="h-12 text-lg" /><UsualMilesHint {...usual} onUse={() => setMiles(String(usual.usual))} /></Section>
            <Section title="Hours" hint="Optional"><Input inputMode="decimal" placeholder="0" value={hours} onChange={(e) => setHours(e.target.value)} className="h-12 text-lg" /></Section>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-secondary px-4 py-3 text-sm text-secondary-foreground">
            <span>{hours || 0} h × $20 + {miles || 0} mi × $0.70</span>
            <span className="font-heading text-lg font-bold">{money(total)}</span>
          </div>
          <Section title="Notes" hint="Optional"><Textarea rows={3} placeholder="Anything Jordan should know" value={notes} onChange={(e) => setNotes(e.target.value)} /></Section>
        </CardContent>
      </Card>
      <div className="space-y-6 lg:col-span-2">
        {editing && machines && <NoticeDialog key={editing.id} open onOpenChange={(v) => !v && setEditing(null)} machines={machines} products={[]} notice={editing} onSaved={posted.reload} />}
        <AccountExtras machineIds={sel} value={extras} onChange={setExtras} />
        <Button size="lg" className="h-14 w-full text-base" disabled={sending || !ready} onClick={send}>
          {sending ? <><Spinner /> Submitting…</> : "Submit restock"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          {ready ? <>You can edit this later from <TextLink to="/trips">{me.role === "owner" ? "Trips" : "My trips"}</TextLink>.</> : "Pick at least one bar machine and enter your miles."}
        </p>
        <p className="text-center text-xs text-muted-foreground">Hit mini markets on the same run? Log those as a separate mini market trip.</p>
      </div>
    </div>
  )
}

function useSubmit() {
  const me = useMember()
  return async (d: Draft, photos: File[], extra: Partial<NewTrip> = {}) => {
    const machineNotes = Object.fromEntries(d.machines.map((m) => [m, d.machineNotes[m]?.trim() ?? ""]).filter(([, n]) => n))
    const low = [...d.low, ...splitList(d.lowText)].filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)
    const id = await createTrip({
      member_id: me.id, trip_date: d.trip_date, hours: num(d.hours), miles: num(d.miles), notes: d.notes.trim() || null,
      source: "form", machine_ids: d.machines, machine_notes: machineNotes,
      flags: [
        ...d.expiring.map((e) => ({ kind: "expiring" as const, item: e.name, machine_id: e.machine || null, expires_on: e.date, product_id: e.product_id ?? null })),
        ...low.map((item) => ({ kind: "low" as const, item })),
      ],
      ...extra,
    })
    const kept = [
      ...d.notices.filter((n) => n.keep).map(({ machine_id, body, product_ids }) => ({ machine_id, body, product_ids })),
      ...d.pins.filter((m) => machineNotes[m]).map((m) => ({ machine_id: m, body: machineNotes[m], product_ids: [] as string[] })),
    ]
    try { await addNotices(kept.map((n) => ({ ...n, trip_id: id }))) }
    catch (e) { toast.warning("Trip saved, but the machine notice didn't", { description: e instanceof Error ? e.message : String(e) }) }
    await saveExtras(d.extras, d.machines, id, d.trip_date)
    const uploaded = photos.length ? await uploadPhotos(id, photos) : 0
    return { id, missed: photos.length - uploaded }
  }
}

function MachineNotes({ machines, picked, notes, pins, onChange }: {
  machines: Machine[] | null; picked: string[]; notes: Record<string, string>; pins: string[]
  onChange: (patch: Partial<Draft>) => void
}) {
  const last = useData(lastVisitNotes)
  if (!picked.length) return <p className="text-sm text-muted-foreground">Pick a machine above and it gets its own note box here.</p>
  return (
    <div className="space-y-3">
      {picked.map((id) => {
        const m = machines?.find((x) => x.id === id)
        const lv: LastVisit | undefined = last.data?.get(id)
        const pinned = pins.includes(id)
        return (
          <div key={id} className="space-y-2.5 rounded-xl border p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-heading text-base font-bold uppercase tracking-wide text-primary">{m?.name ?? "Machine"}</span>
              <Toggle size="sm" variant="outline" pressed={pinned} aria-label={`Pin the ${m?.name ?? "machine"} note`}
                onPressedChange={(v) => onChange({ pins: v ? [...pins, id] : pins.filter((x) => x !== id) })}
                className="h-8 gap-1.5 text-2xs font-bold uppercase tracking-wider data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                <Pin className="size-3.5" /> {pinned ? "Pinned" : "Pin"}
              </Toggle>
            </div>
            {lv && <LastVisitLine lv={lv} />}
            <Textarea rows={2} maxLength={1000} value={notes[id] ?? ""} placeholder={`Anything the next person should know about ${m?.name ?? "this machine"}`}
              onChange={(e) => onChange({ machineNotes: { ...notes, [id]: e.target.value } })} />
            {pinned && <p className="text-xs text-muted-foreground">Pinned notes stay on Pack until someone clears them, even after the next trip.</p>}
          </div>
        )
      })}
    </div>
  )
}

const clock = (ts: string) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })

function FormTab({ machines, products, initial, initialPhotos, onDone }: {
  machines: Machine[] | null; products: Product[]; initial: Draft; initialPhotos: string[]; onDone: (tripId: string) => void
}) {
  const me = useMember()
  const [d, setD] = useState<Draft>(initial)
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const [photos, setPhotos] = useState<File[]>([])
  const [saved, setSaved] = useState<{ path: string; url: string }[]>([])
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [savingNow, setSavingNow] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [saveErr, setSaveErr] = useState(false)
  const submit = useSubmit()
  const total = owedFor(num(d.hours), num(d.miles))
  const ready = d.machines.length > 0 && num(d.hours) > 0
  const setMiles = useCallback((miles: string) => setD((x) => ({ ...x, miles })), [])
  const usual = useUsualMiles(d.machines, d.miles, setMiles)
  const [checked, setChecked] = useState(initial.notes.trim())
  const [checking, setChecking] = useState(false)
  // Once submitted, stop autosaving so a late save can't bring the draft back.
  const closed = useRef(false)
  const paths = saved.map((x) => x.path)

  useEffect(() => {
    if (!initialPhotos.length) return
    signedPhotoUrls(initialPhotos).then((urls) => setSaved(initialPhotos.map((path, i) => ({ path, url: urls[i] }))))
  }, [initialPhotos])

  const inflight = useRef<Promise<void> | null>(null)
  const persist = useCallback(async (draft: Draft, photoPaths: string[]) => {
    if (closed.current) return
    if (isBlank(draft) && !photoPaths.length) return
    const run = (async () => {
      try { setSavedAt(await saveDraft(me.id, draft as unknown as Record<string, unknown>, photoPaths)); setSaveErr(false) }
      catch { setSaveErr(true) }
    })()
    inflight.current = run
    await run
  }, [me.id])

  // Autosave a few seconds after the last change.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => persist(d, paths), 3000)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, paths.join("|"), persist])

  // Photos upload as soon as they're added, so they're safe with the draft.
  const addPhotos = async (files: File[]) => {
    const fresh = files.slice(photos.length)
    setPhotos(files)
    if (!fresh.length) return
    setUploading(true)
    try {
      const up = await uploadDraftPhotos(fresh)
      const urls = await signedPhotoUrls(up)
      setSaved((x) => [...x, ...up.map((path, i) => ({ path, url: urls[i] }))])
      setPhotos((x) => x.filter((f) => !fresh.includes(f)))
      if (up.length < fresh.length) toast.warning(`${fresh.length - up.length} photo${fresh.length - up.length === 1 ? "" : "s"} didn't upload`, { description: "Try adding them again." })
    } finally { setUploading(false) }
  }

  const saveNow = async () => {
    setSavingNow(true)
    await persist(d, paths)
    setSavingNow(false)
    toast.success("Draft saved", { description: "Pick up where you left off from Log, on any device." })
  }

  // When the notes box loses focus, look for anything that should stay on a machine's pack list.
  const checkNotes = async () => {
    const text = d.notes.trim()
    if (text.length < 8 || text === checked || !machines) return
    setChecked(text); setChecking(true)
    try {
      const r = await callFunction<{ notices: { machine_id: string; body: string; products: string[] }[] }>("ops-ai", {
        mode: "notices", text, machines: machines.map((m) => ({ id: m.id, name: m.name })), products: products.map((p) => p.name),
      })
      setD((x) => ({ ...x, notices: [...x.notices.filter((n) => n.keep !== null), ...toSuggestions(r.notices, products)] }))
    } catch { /* suggestions are optional */ }
    finally { setChecking(false) }
  }

  const send = async () => {
    setSending(true)
    closed.current = true
    await inflight.current  // a save still on its way would bring the draft back after we delete it
    try {
      const { id, missed } = await submit(d, photos, { photo_paths: paths })
      try { await deleteDraft(me.id, paths, true) } catch { /* the trip is saved; a leftover draft can be discarded */ }
      toast.success("Restock submitted", { description: <><OwedLine total={total} owner={me.role === "owner"} /> <TextLink to={`/trips/${id}`}>Open trip</TextLink></> })
      if (missed) toast.warning(`${missed} photo${missed === 1 ? "" : "s"} didn't upload`, { description: "Open the trip and add them again." })
      setD(emptyDraft()); setPhotos([]); setSaved([]); setSavedAt(null); onDone(id)
      closed.current = false; first.current = true
    } catch (e) {
      closed.current = false
      toast.error("Couldn't submit", { description: e instanceof Error ? e.message : String(e) })
    } finally { setSending(false) }
  }

  const busy = sending || uploading
  return (
    <>
      <p className="mb-4 flex items-center gap-1.5 text-xs text-muted-foreground">
        {saveErr ? <><CloudOff className="size-3.5 text-warning" /> Couldn't save the draft. It will try again on your next change.</>
          : savedAt ? <><CloudCheck className="size-3.5 text-success" /> Draft saved · {clock(savedAt)}</>
          : <><CloudCheck className="size-3.5" /> Saves as a draft as you go</>}
      </p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardContent className="space-y-7">
            <Section title="Machines restocked">
              <MachinePicker machines={machines} value={d.machines} onChange={(v) => set({ machines: v })} className="xl:grid-cols-2" />
            </Section>
            <Section title="Machine notes" hint="One per machine · shows on the next trip">
              <MachineNotes machines={machines} picked={d.machines} notes={d.machineNotes} pins={d.pins} onChange={set} />
            </Section>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-1"><Section title="Date"><DatePicker value={d.trip_date} max={today()} label="Trip date" className="h-12 w-full" onChange={(v) => set({ trip_date: v })} /></Section></div>
              <Section title="Hours"><Input inputMode="decimal" placeholder="0" value={d.hours} onChange={(e) => set({ hours: e.target.value })} className="h-12 text-lg" /></Section>
              <Section title="Miles"><Input inputMode="decimal" placeholder="0" value={d.miles} onChange={(e) => set({ miles: e.target.value })} className="h-12 text-lg" /><UsualMilesHint {...usual} onUse={() => setMiles(String(usual.usual))} /></Section>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-secondary px-4 py-3 text-sm text-secondary-foreground">
              <span>{d.hours || 0} h × $20 + {d.miles || 0} mi × $0.70</span>
              <span className="font-heading text-lg font-bold">{money(total)}</span>
            </div>
            <Section title="Photos" hint={uploading ? "Uploading…" : "Uploads as you add them"}>
              <PhotoPicker files={photos} onChange={addPhotos} disabled={busy} saved={saved}
                onRemoveSaved={(path) => { setSaved((x) => x.filter((y) => y.path !== path)); removePhotos([path]) }} />
            </Section>
            <Section title="Trip notes" hint={checking ? "Checking for machine notices…" : "Not about one machine"}>
              <Textarea rows={3} placeholder="Traffic, storage unit, anything for Jordan" value={d.notes} onChange={(e) => set({ notes: e.target.value })} onBlur={checkNotes} />
              <NoticeSuggestions items={d.notices} onChange={(v) => set({ notices: v })} machines={machines} products={products} />
            </Section>
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          {machines && <ExpiringCard machines={machines} selected={d.machines} items={d.expiring} onChange={(x) => set({ expiring: x })} />}
          <LowCard low={d.low} lowText={d.lowText} onChange={set} />
          <AccountExtras machineIds={d.machines} value={d.extras} onChange={(extras) => set({ extras })} />
          <div className="grid grid-cols-5 gap-2">
            <Button size="lg" variant="outline" className="col-span-2 h-14" disabled={busy || savingNow || isBlank(d) && !saved.length} onClick={saveNow}>
              {savingNow ? <><Spinner /> Saving…</> : <><Save /> Save draft</>}
            </Button>
            <Button size="lg" className="col-span-3 h-14 text-base" disabled={busy || !ready} onClick={send}>
              {sending ? <><Spinner /> Submitting…</> : "Submit restock"}
            </Button>
          </div>
          <p className="text-center text-xs text-muted-foreground">
            {ready ? <>You can edit this later from <TextLink to="/trips">My trips</TextLink>.</> : "Pick at least one machine and enter your hours."}
          </p>
          <p className="text-center text-xs text-muted-foreground">Drafts save on their own every few seconds. Only you and Jordan can see a draft, and it doesn't count toward pay until you submit.</p>
        </div>
      </div>
    </>
  )
}

function DraftBanner({ draft, machines, onContinue, onDiscard }: { draft: TripDraft; machines: Machine[] | null; onContinue: () => void; onDiscard: () => void }) {
  const d = fromSaved(draft.payload)
  const stale = daysBetween(tsDay(draft.updated_at), today()) >= STALE_DAYS
  const names = d.machines.map((id) => machines?.find((m) => m.id === id)?.name).filter(Boolean).join(", ") || "No machines yet"
  const notes = d.machines.filter((m) => d.machineNotes[m]?.trim()).length
  const bits = [names, d.hours && `${d.hours} h`, d.miles && `${d.miles} mi`, draft.photo_paths.length && plural(draft.photo_paths.length, "photo"), notes && plural(notes, "machine note")].filter(Boolean).join(" · ")
  return (
    <Alert className={cn("mb-6", stale ? "border-[#5c4a1e] bg-[#1f1a10] text-[#fefdd3]" : "border-primary/30 bg-secondary/60")}>
      <FileClock />
      <AlertTitle className="uppercase tracking-wider">
        {stale ? `You still have a draft from ${longDate(tsDay(draft.updated_at))}` : `You have a draft from ${longDate(tsDay(draft.updated_at))} · ${clock(draft.updated_at)}`}
      </AlertTitle>
      <AlertDescription className={stale ? "text-[#e8c46a]" : ""}>
        <p>{bits}{stale ? ". Submit it so it counts toward what you're owed." : ""}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={onContinue}><Play /> Continue draft</Button>
          <Button size="sm" variant="outline" onClick={onDiscard}><Trash2 /> Discard</Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

type Parsed = {
  trip_date: string | null; machine_ids: string[]; hours: number | null; miles: number | null; hours_detail: string | null; miles_detail: string | null
  expiring: { item: string; machine_id: string | null; expires_on: string }[]; low: string[]; notes: string | null
  notices?: { machine_id: string; body: string; products: string[] }[]
}
// A real half-typed note must not show up in showcase mode.
const NOTE_KEY = showcase.on ? "boogies-ops-note-sample" : "boogies-ops-note"

function NoteTab({ machines, products, onFix, onDone }: { machines: Machine[] | null; products: Product[]; onFix: (d: Draft) => void; onDone: (tripId: string) => void }) {
  const [text, setText] = useState(() => { try { return JSON.parse(localStorage.getItem(NOTE_KEY) || "{}").text ?? "" } catch { return "" } })
  const [savedAt, setSavedAt] = useState<string | null>(() => { try { return JSON.parse(localStorage.getItem(NOTE_KEY) || "{}").at ?? null } catch { return null } })
  const [photos, setPhotos] = useState<File[]>([])
  const [state, setState] = useState<"idle" | "reading" | "done" | "saving">("idle")
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [notices, setNotices] = useState<Suggestion[]>([])
  const submit = useSubmit()

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (text.trim()) { const at = new Date().toISOString(); localStorage.setItem(NOTE_KEY, JSON.stringify({ text, at })); setSavedAt(at) }
        else localStorage.removeItem(NOTE_KEY)
      } catch { /* storage full or blocked: the note still lives in the box */ }
    }, 600)
    return () => clearTimeout(t)
  }, [text])

  const name = (id: string | null) => machines?.find((m) => m.id === id)?.name ?? "?"
  const toDraft = (r: Parsed): Draft => ({
    trip_date: r.trip_date && r.trip_date <= today() ? r.trip_date : today(), machines: r.machine_ids,
    hours: r.hours != null ? String(r.hours) : "", miles: r.miles != null ? String(r.miles) : "", notes: r.notes ?? "",
    expiring: r.expiring.map((e) => ({ name: e.item, machine: e.machine_id ?? "", date: e.expires_on })), low: r.low, lowText: "",
    notices, machineNotes: {}, pins: [], extras: [],
  })

  const read = async () => {
    setState("reading")
    try {
      const r = await callFunction<Parsed>("ops-ai", { mode: "note", text, today: today(), machines: (machines ?? []).filter((m) => !m.soon).map((m) => ({ id: m.id, name: m.name })), products: products.map((p) => p.name) })
      setParsed(r); setNotices(toSuggestions(r.notices, products)); setState("done")
    } catch (e) {
      setState("idle"); toast.error("Couldn't read the note", { description: e instanceof Error ? e.message : String(e) })
    }
  }
  const confirm = async () => {
    if (!parsed) return
    setState("saving")
    try {
      const { id, missed } = await submit(toDraft(parsed), photos, { source: "note", raw_note: text })
      toast.success("Trip saved", { description: <><TextLink to={`/trips/${id}`}>Open trip</TextLink></> })
      if (missed) toast.warning(`${missed} photo${missed === 1 ? "" : "s"} didn't upload`, { description: "Open the trip and add them again." })
      try { localStorage.removeItem(NOTE_KEY) } catch { /* ignore */ }
      setText(""); setPhotos([]); setParsed(null); setNotices([]); setState("idle"); onDone(id)
    } catch (e) {
      setState("done"); toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) })
    }
  }

  const rows: [string, string][] = parsed ? [
    ["Date", shortDate(toDraft(parsed).trip_date)],
    ["Machines", parsed.machine_ids.map(name).join(", ") || "None found"],
    ["Hours", parsed.hours != null ? `${parsed.hours}${parsed.hours_detail ? ` (${parsed.hours_detail})` : ""}` : "Not found"],
    ["Miles", parsed.miles != null ? `${parsed.miles}${parsed.miles_detail ? ` (${parsed.miles_detail})` : ""}` : "Not found"],
    ["Expiring", parsed.expiring.map((e) => `${e.item} · ${shortName(name(e.machine_id))} · ${shortDate(e.expires_on)}`).join("; ") || "None"],
    ["Storage low", parsed.low.join(", ") || "None"],
    ["Notes for Jordan", parsed.notes || "None"],
  ] : []
  const complete = !!parsed && parsed.machine_ids.length > 0 && (parsed.hours ?? 0) > 0

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardContent className="space-y-6">
          <Section title="Today's note" hint={savedAt && text.trim() ? `Saved on this phone · ${when(savedAt).replace(/^Today /, "")}` : undefined}>
            <Textarea rows={9} value={text} onChange={(e) => { setText(e.target.value); if (state === "done") setState("idle") }} className="text-base leading-relaxed"
              placeholder={"left storage 11:30, odo 48212\nB3 done, cokes low in unit\nB5 honey buns exp dec 6\nback at unit 3pm odo 48240"} />
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><CloudOff className="size-3.5" /> Keeps saving with no signal. Type it any way you like.</p>
          </Section>
          <Section title="Photos" hint="No tagging needed"><PhotoPicker files={photos} onChange={setPhotos} disabled={state === "saving"} /></Section>
          <Button size="lg" className="h-14 w-full text-base" disabled={state === "reading" || state === "saving" || !text.trim() || !machines} onClick={read}>
            {state === "reading" ? <><Spinner /> Reading…</> : "Upload note"}
          </Button>
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader className="flex-row items-center justify-between">
          <div><CardTitle className="flex items-center gap-2 text-sm">What we read <AiTag /></CardTitle><CardDescription>Check it, then confirm</CardDescription></div>
          {state === "reading" && <Badge variant="secondary" className="gap-1.5"><Spinner className="size-3" /> Reading</Badge>}
          {(state === "done" || state === "saving") && <Badge className="gap-1 bg-success text-[#121212]"><CheckCircle2 className="size-3" /> Done</Badge>}
          {state === "idle" && <Badge variant="outline"><Sparkles className="size-3" /> Waiting</Badge>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {state === "idle" && <p className="text-muted-foreground">Upload your note and we'll pull out machines, hours, miles, expiring items and low stock.</p>}
          {state === "reading" && [0, 1, 2, 3, 4, 5].map((k) => (
            <div key={k} className="flex justify-between gap-6"><Skeleton className="shimmer h-4 w-20" /><Skeleton className="shimmer h-4 w-32" /></div>
          ))}
          {parsed && (state === "done" || state === "saving") && <>
            {rows.map(([k, v]) => (<div key={k} className="flex justify-between gap-6"><span className="shrink-0 text-muted-foreground">{k}</span><span className="text-right font-semibold">{v}</span></div>))}
            <Separator />
            <div className="flex justify-between"><span className="text-muted-foreground">Owed</span><span className="font-heading text-lg font-bold">{money(owedFor(parsed.hours ?? 0, parsed.miles ?? 0))}</span></div>
            {!complete && <p className="text-xs text-warning">Machines or hours are missing. Tap Fix something to fill them in.</p>}
            {notices.length > 0 && <><Separator /><NoticeSuggestions items={notices} onChange={setNotices} machines={machines} products={products} />
              {notices.some((n) => n.keep === null) && <p className="text-xs text-muted-foreground">A notice is only saved if you tap Keep.</p>}</>}
          </>}
        </CardContent>
        {parsed && (state === "done" || state === "saving") && (
          <CardFooter className="flex-col gap-2">
            <Button className="w-full" disabled={!complete || state === "saving"} onClick={confirm}>{state === "saving" ? <><Spinner /> Saving…</> : "Looks right"}</Button>
            <Button variant="ghost" className="w-full" disabled={state === "saving"} onClick={() => onFix(toDraft(parsed))}>Fix something</Button>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}

/** Owner's store runs (Costco, Regal, Cali...): date, miles, hours, and that day's receipts. No machines. */
function ShoppingRunForm() {
  const me = useMember()
  const [date, setDate] = useState(today())
  const [hours, setHours] = useState("")
  const [miles, setMiles] = useState("")
  const [notes, setNotes] = useState("")
  const [pick, setPick] = useState<string[] | null>(null)
  const [sending, setSending] = useState(false)
  const loose = useData(() => looseReceipts(date), [date])
  const last = useData(() => lastShoppingMiles(me.id), [me.id])
  const chosen = (loose.data ?? []).filter((r) => (pick ?? (loose.data ?? []).map((x) => x.id)).includes(r.id))
  const ready = num(miles) > 0 || num(hours) > 0 || chosen.length > 0

  const send = async () => {
    setSending(true)
    try {
      const stores = chosen.map((r) => `${r.vendor ?? "Receipt"} ${usd(r.total, true)}`).join(" · ")
      const id = await createTrip({
        kind: "shopping", member_id: me.id, trip_date: date, hours: num(hours), miles: num(miles),
        notes: [stores, notes.trim()].filter(Boolean).join(" · ") || null, source: "form", machine_ids: [], flags: [],
      })
      await linkReceipts(id, chosen.map((r) => r.id))
      toast.success("Shopping run saved", { description: <>{num(miles)} mi tracked. <TextLink to={`/trips/${id}`}>Open trip</TextLink></> })
      setDate(today()); setHours(""); setMiles(""); setNotes(""); setPick(null)
    } catch (e) {
      toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) })
    } finally { setSending(false) }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardContent className="space-y-7">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1"><Section title="Date"><DatePicker value={date} max={today()} label="Trip date" className="h-12 w-full" onChange={(d) => { setDate(d); setPick(null) }} /></Section></div>
            <Section title="Miles">
              <Input inputMode="decimal" placeholder={last.data ? String(last.data) : "0"} value={miles} onChange={(e) => setMiles(e.target.value)} className="h-12 text-lg" />
              {last.data && !miles && <button type="button" className="text-xs font-semibold text-primary underline" onClick={() => setMiles(String(last.data))}>Last run: {last.data} mi</button>}
            </Section>
            <Section title="Hours" hint="Optional"><Input inputMode="decimal" placeholder="0" value={hours} onChange={(e) => setHours(e.target.value)} className="h-12 text-lg" /></Section>
          </div>
          <Section title="Receipts from this day">
            {(loose.data ?? []).length === 0
              ? <p className="text-sm text-muted-foreground">None yet. You can upload them later in <TextLink to="/money/records/receipts">Receipts</TextLink> and tick "Log as a shopping run" to add them to this trip.</p>
              : <div className="divide-y rounded-lg border">
                {(loose.data ?? []).map((r) => (
                  <label key={r.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm">
                    <Checkbox checked={chosen.some((c) => c.id === r.id)} onCheckedChange={(v) => setPick([...chosen.map((c) => c.id).filter((x) => x !== r.id), ...(v ? [r.id] : [])])} />
                    <span className="flex-1 font-semibold">{r.vendor ?? "Receipt"}</span><span className="tabular-nums">{usd(r.total, true)}</span>
                  </label>
                ))}
              </div>}
          </Section>
          <Section title="Notes" hint="Optional"><Textarea rows={2} placeholder="Stores you hit without a receipt, anything to remember" value={notes} onChange={(e) => setNotes(e.target.value)} /></Section>
        </CardContent>
      </Card>
      <div className="space-y-6 lg:col-span-2">
        <Button size="lg" className="h-14 w-full text-base" disabled={sending || !ready} onClick={send}>
          {sending ? <><Spinner /> Saving…</> : "Save shopping run"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">Tracked for mileage, never paid out. Scanning a receipt in <TextLink to="/money/records/receipts">Receipts</TextLink> can log this for you.</p>
      </div>
    </div>
  )
}

export default function LogRestock() {
  const ms = useData(listMachines)
  const bars = useData(() => listMachines("nicotine_tobacco"))
  const prods = useData(listProducts)
  const products = prods.data ?? []
  const [kind, setKind] = useState<TripKind>("mini_market")
  const [tab, setTab] = useState("form")
  const me = useMember()
  const [draft, setDraft] = useState<{ key: number; d: Draft; photos: string[] }>({ key: 0, d: emptyDraft(), photos: [] })
  const saved = useData(() => getMyDraft(me.id), [me.id])
  // "ask" until they pick Continue or Discard on a saved draft.
  const [choice, setChoice] = useState<"ask" | "done">("ask")
  const asking = choice === "ask" && !!saved.data
  const waiting = choice === "ask" && saved.loading && !saved.data
  // From an account's "Log the trip": start with its machines and day filled in, and tie the entry to the trip.
  const [params, setParams] = useSearchParams()
  const entryId = me.role === "owner" ? params.get("entry") : null
  const from = useData(async () => {
    if (!entryId) return null
    const [entries, names, machines] = await Promise.all([listEntries(), listAccountNames(), listMachines("all")])
    const entry = entries.find((e) => e.id === entryId), acc = names.find((a) => a.id === entry?.account_id)
    const ms = machines.filter((m) => acc?.machine_ids.includes(m.id))
    return entry && acc && ms.length ? { entry, account: acc.name, kind: ms[0].kind, start: { machines: ms.map((m) => m.id), date: entry.entry_on } } : null
  }, [entryId])
  const start = entryId ? from.data : null
  const [filled, setFilled] = useState<string | null>(null)
  if (start && filled !== start.entry.id) {
    if (start.kind !== kind) setKind(start.kind)
    // A saved draft waits for Continue or Discard first; only a fresh form gets filled in.
    if (start.kind !== "mini_market") setFilled(start.entry.id)
    else if (!asking && !waiting) {
      setFilled(start.entry.id)
      if (!saved.data || choice === "done") setDraft((x) => (x.d.machines.length ? x : { key: x.key + 1, d: { ...emptyDraft(), trip_date: start.start.date, machines: start.start.machines }, photos: [] }))
    }
  }
  const linkTrip = async (tripId: string) => {
    if (!start || kind !== start.kind) return
    try { await linkEntryToTrip(start.entry.id, tripId); toast.success(`Tied to "${start.entry.body}"`, { description: start.account }) }
    catch (e) { toast.warning("Trip saved, but it isn't tied to the account entry", { description: e instanceof Error ? e.message : String(e) }) }
    setParams({}, { replace: true })
  }
  const discard = async () => {
    const dr = saved.data
    if (!dr) return
    try {
      await deleteDraft(me.id, dr.photo_paths)
      setChoice("done"); setDraft((x) => ({ key: x.key + 1, d: emptyDraft(), photos: [] }))
      toast("Draft discarded")
    } catch (e) { toast.error("Couldn't discard", { description: e instanceof Error ? e.message : String(e) }) }
  }
  return (
    <>
      <PageTitle title="Log a restock" sub={todayLong()} />
      {(ms.error || bars.error) && <div className="mb-4"><LoadError message={ms.error ?? bars.error ?? ""} retry={() => { ms.reload(); bars.reload() }} /></div>}
      <div role="radiogroup" aria-label="Trip type" className={cn("mb-6 grid w-full gap-1 rounded-xl border bg-card p-1", me.role === "owner" ? "max-w-xl grid-cols-3" : "max-w-md grid-cols-2")}>
        {(me.role === "owner" ? ["mini_market", "nicotine_tobacco", "shopping"] as const : ["mini_market", "nicotine_tobacco"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
            className={`min-h-[var(--ctl-h)] rounded-lg border px-3 py-2 text-xs font-bold uppercase tracking-wider transition-colors ${kind === k ? "border-primary/60 bg-secondary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      {start && kind === start.kind && !asking && (
        <Alert className="mb-6 border-primary/30 bg-secondary/60">
          <Pin />
          <AlertTitle className="uppercase tracking-wider">Logging the trip for {start.account}</AlertTitle>
          <AlertDescription><p>"{start.entry.body}", {longDate(start.entry.entry_on)}. It gets tied to this trip when you submit. <Link to={p("/log")} className="font-semibold text-primary underline underline-offset-[3px]">Don't tie it</Link></p></AlertDescription>
        </Alert>
      )}
      {kind === "nicotine_tobacco" && <BarTripForm key={start?.entry.id ?? "new"} start={start?.start} machines={bars.data} onDone={(id) => { bars.reload(); linkTrip(id) }} />}
      {kind === "shopping" && <ShoppingRunForm />}
      {kind === "mini_market" && asking && saved.data && (
        <DraftBanner draft={saved.data} machines={ms.data} onDiscard={discard}
          onContinue={() => { setChoice("done"); setTab("form"); setDraft((x) => ({ key: x.key + 1, d: fromSaved(saved.data!.payload), photos: saved.data!.photo_paths })) }} />
      )}
      <Tabs value={tab} onValueChange={setTab} className={cn("gap-6", (asking || waiting) && "pointer-events-none opacity-40")} hidden={kind !== "mini_market"} inert={asking || waiting}>
        <TabsList className="w-full max-w-sm">
          <TabsTrigger value="form" className="text-xs font-bold">Form</TabsTrigger>
          <TabsTrigger value="note" className="text-xs font-bold">Quick note <AiTag className="ml-1 px-1.5" /></TabsTrigger>
        </TabsList>
        <TabsContent value="form" forceMount hidden={tab !== "form"}>
          {!waiting && <FormTab key={draft.key} machines={ms.data} products={products} initial={draft.d} initialPhotos={draft.photos} onDone={(id) => { ms.reload(); linkTrip(id) }} />}
        </TabsContent>
        <TabsContent value="note" forceMount hidden={tab !== "note"}>
          <NoteTab machines={ms.data} products={products} onDone={(id) => { ms.reload(); linkTrip(id) }}
            onFix={(d) => { setDraft((x) => ({ key: x.key + 1, d: { ...emptyDraft(), ...d }, photos: [] })); setTab("form"); toast("Moved to the form", { description: "Fix anything, then submit." }) }} />
        </TabsContent>
      </Tabs>
    </>
  )
}
