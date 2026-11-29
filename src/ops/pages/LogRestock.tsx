import { useEffect, useMemo, useState } from "react"
import { Plus, X, Sparkles, CheckCircle2, CloudOff, CalendarClock, PackagePlus } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { MachinePicker } from "@/ops/components/MachinePicker"
import { DatePicker } from "@/ops/components/DatePicker"
import { PhotoPicker } from "@/ops/components/PhotoPicker"
import { TextLink } from "@/ops/components/TextLink"
import { KIND_LABEL, addNotices, createTrip, listExpiring, listMachines, type TripKind, listProducts, shortName, splitList, uploadPhotos, useData, type Machine, type NewTrip, type Product, type Suggestion, toSuggestions } from "@/ops/lib/api"
import { NoticeSuggestions } from "@/ops/components/Notices"
import { addDays, daysBetween, money, num, owedFor, shortDate, today, todayLong, when } from "@/ops/lib/format"
import { useMember, useRole } from "@/ops/lib/auth"
import { callFunction } from "@/ops/lib/supabase"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"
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
type Draft = { trip_date: string; machines: string[]; hours: string; miles: string; notes: string; expiring: Exp[]; low: string[]; lowText: string; notices: Suggestion[] }
const emptyDraft = (): Draft => ({ trip_date: today(), machines: [], hours: "", miles: "", notes: "", expiring: [], low: [], lowText: "", notices: [] })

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
    return [...seen.values()]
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
              <span className="px-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">At</span>
              {usable.map((m) => (
                <button key={m.id} type="button" onClick={() => setMachine(m.id)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${machine === m.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{shortName(m.name)}</button>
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

/** Restockers are owed for a trip; trips the owner logs are only tracked. */
function OwedLine({ total }: { total: number }) {
  return useRole() === "owner"
    ? <>{money(total)} tracked on <TextLink to="/trips">Trips</TextLink>. Your own trips are never owed.</>
    : <>{money(total)} added to what you're owed on <TextLink to="/trips">My trips</TextLink>.</>
}

/** Bar machine runs: machines, date, miles, hours and notes. No products, photos or HaHa. */
function BarTripForm({ machines, onDone }: { machines: Machine[] | null; onDone: () => void }) {
  const me = useMember()
  const [sel, setSel] = useState<string[]>([])
  const [date, setDate] = useState(today())
  const [hours, setHours] = useState("")
  const [miles, setMiles] = useState("")
  const [notes, setNotes] = useState("")
  const [sending, setSending] = useState(false)
  const total = owedFor(num(hours), num(miles))
  const ready = sel.length > 0 && (num(miles) > 0 || num(hours) > 0)

  const send = async () => {
    setSending(true)
    try {
      const id = await createTrip({
        kind: "nicotine_tobacco", member_id: me.id, trip_date: date, hours: num(hours), miles: num(miles),
        notes: notes.trim() || null, source: "form", machine_ids: sel, flags: [],
      })
      toast.success("Nicotine & Tobacco run saved", { description: <><OwedLine total={total} /> <TextLink to={`/trips/${id}`}>Open trip</TextLink></> })
      setSel([]); setDate(today()); setHours(""); setMiles(""); setNotes(""); onDone()
    } catch (e) {
      toast.error("Couldn't submit", { description: e instanceof Error ? e.message : String(e) })
    } finally { setSending(false) }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardContent className="space-y-7">
          <Section title="Bar machines restocked">
            <MachinePicker machines={machines} value={sel} onChange={setSel} className="xl:grid-cols-2" />
          </Section>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1"><Section title="Date"><DatePicker value={date} max={today()} label="Trip date" className="h-12 w-full" onChange={setDate} /></Section></div>
            <Section title="Miles"><Input inputMode="decimal" placeholder="0" value={miles} onChange={(e) => setMiles(e.target.value)} className="h-12 text-lg" /></Section>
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
    const low = [...d.low, ...splitList(d.lowText)].filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)
    const id = await createTrip({
      member_id: me.id, trip_date: d.trip_date, hours: num(d.hours), miles: num(d.miles), notes: d.notes.trim() || null,
      source: "form", machine_ids: d.machines,
      flags: [
        ...d.expiring.map((e) => ({ kind: "expiring" as const, item: e.name, machine_id: e.machine || null, expires_on: e.date, product_id: e.product_id ?? null })),
        ...low.map((item) => ({ kind: "low" as const, item })),
      ],
      ...extra,
    })
    const kept = d.notices.filter((n) => n.keep)
    try { await addNotices(kept.map(({ machine_id, body, product_ids }) => ({ machine_id, body, product_ids, trip_id: id }))) }
    catch (e) { toast.warning("Trip saved, but the machine notice didn't", { description: e instanceof Error ? e.message : String(e) }) }
    const uploaded = photos.length ? await uploadPhotos(id, photos) : 0
    return { id, missed: photos.length - uploaded }
  }
}

function FormTab({ machines, products, initial, onDone }: { machines: Machine[] | null; products: Product[]; initial: Draft; onDone: () => void }) {
  const [d, setD] = useState<Draft>(initial)
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const [photos, setPhotos] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const submit = useSubmit()
  const total = owedFor(num(d.hours), num(d.miles))
  const ready = d.machines.length > 0 && num(d.hours) > 0
  const [checked, setChecked] = useState(initial.notes.trim())
  const [checking, setChecking] = useState(false)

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
    try {
      const { id, missed } = await submit(d, photos)
      toast.success("Restock submitted", { description: <><OwedLine total={total} /> <TextLink to={`/trips/${id}`}>Open trip</TextLink></> })
      if (missed) toast.warning(`${missed} photo${missed === 1 ? "" : "s"} didn't upload`, { description: "Open the trip and add them again." })
      setD(emptyDraft()); setPhotos([]); onDone()
    } catch (e) {
      toast.error("Couldn't submit", { description: e instanceof Error ? e.message : String(e) })
    } finally { setSending(false) }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardContent className="space-y-7">
          <Section title="Machines restocked">
            <MachinePicker machines={machines} value={d.machines} onChange={(v) => set({ machines: v })} className="xl:grid-cols-2" />
          </Section>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1"><Section title="Date"><DatePicker value={d.trip_date} max={today()} label="Trip date" className="h-12 w-full" onChange={(v) => set({ trip_date: v })} /></Section></div>
            <Section title="Hours"><Input inputMode="decimal" placeholder="0" value={d.hours} onChange={(e) => set({ hours: e.target.value })} className="h-12 text-lg" /></Section>
            <Section title="Miles"><Input inputMode="decimal" placeholder="0" value={d.miles} onChange={(e) => set({ miles: e.target.value })} className="h-12 text-lg" /></Section>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-secondary px-4 py-3 text-sm text-secondary-foreground">
            <span>{d.hours || 0} h × $20 + {d.miles || 0} mi × $0.70</span>
            <span className="font-heading text-lg font-bold">{money(total)}</span>
          </div>
          <Section title="Photos" hint="No tagging needed"><PhotoPicker files={photos} onChange={setPhotos} disabled={sending} /></Section>
          <Section title="Notes" hint={checking ? "Checking for machine notices…" : undefined}>
            <Textarea rows={3} placeholder="Anything Jordan should know" value={d.notes} onChange={(e) => set({ notes: e.target.value })} onBlur={checkNotes} />
            <NoticeSuggestions items={d.notices} onChange={(v) => set({ notices: v })} machines={machines} products={products} />
          </Section>
        </CardContent>
      </Card>

      <div className="space-y-6 lg:col-span-2">
        {machines && <ExpiringCard machines={machines} selected={d.machines} items={d.expiring} onChange={(x) => set({ expiring: x })} />}
        <LowCard low={d.low} lowText={d.lowText} onChange={set} />
        <Button size="lg" className="h-14 w-full text-base" disabled={sending || !ready} onClick={send}>
          {sending ? <><Spinner /> Submitting…</> : "Submit restock"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          {ready ? <>You can edit this later from <TextLink to="/trips">My trips</TextLink>.</> : "Pick at least one machine and enter your hours."}
        </p>
      </div>
    </div>
  )
}

type Parsed = {
  trip_date: string | null; machine_ids: string[]; hours: number | null; miles: number | null; hours_detail: string | null; miles_detail: string | null
  expiring: { item: string; machine_id: string | null; expires_on: string }[]; low: string[]; notes: string | null
  notices?: { machine_id: string; body: string; products: string[] }[]
}
const NOTE_KEY = "boogies-ops-note"

function NoteTab({ machines, products, onFix, onDone }: { machines: Machine[] | null; products: Product[]; onFix: (d: Draft) => void; onDone: () => void }) {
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
    notices,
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
      setText(""); setPhotos([]); setParsed(null); setNotices([]); setState("idle"); onDone()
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
    <div className="grid gap-6 lg:grid-cols-5">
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
          <div><CardTitle className="text-sm">What we read</CardTitle><CardDescription>Check it, then confirm</CardDescription></div>
          {state === "reading" && <Badge variant="secondary" className="gap-1.5"><Spinner className="size-3" /> Reading</Badge>}
          {(state === "done" || state === "saving") && <Badge className="gap-1 bg-success text-white"><CheckCircle2 className="size-3" /> Done</Badge>}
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

export default function LogRestock() {
  const ms = useData(listMachines)
  const bars = useData(() => listMachines("nicotine_tobacco"))
  const prods = useData(listProducts)
  const products = prods.data ?? []
  const [kind, setKind] = useState<TripKind>("mini_market")
  const [tab, setTab] = useState("form")
  const [draft, setDraft] = useState<{ key: number; d: Draft }>({ key: 0, d: emptyDraft() })
  return (
    <>
      <PageTitle title="Log a restock" sub={todayLong()} />
      {(ms.error || bars.error) && <div className="mb-4"><LoadError message={ms.error ?? bars.error ?? ""} retry={() => { ms.reload(); bars.reload() }} /></div>}
      <div role="radiogroup" aria-label="Trip type" className="mb-6 grid w-full max-w-md grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {(["mini_market", "nicotine_tobacco"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
            className={`rounded-lg px-3 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${kind === k ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-primary"}`}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      {kind === "nicotine_tobacco" && <BarTripForm machines={bars.data} onDone={bars.reload} />}
      <Tabs value={tab} onValueChange={setTab} className="gap-6" hidden={kind !== "mini_market"}>
        <TabsList className="h-12 w-full max-w-sm">
          <TabsTrigger value="form" className="text-xs font-bold">Form</TabsTrigger>
          <TabsTrigger value="note" className="text-xs font-bold">Quick note</TabsTrigger>
        </TabsList>
        <TabsContent value="form" forceMount hidden={tab !== "form"}>
          <FormTab key={draft.key} machines={ms.data} products={products} initial={draft.d} onDone={ms.reload} />
        </TabsContent>
        <TabsContent value="note" forceMount hidden={tab !== "note"}>
          <NoteTab machines={ms.data} products={products} onDone={ms.reload}
            onFix={(d) => { setDraft((x) => ({ key: x.key + 1, d })); setTab("form"); toast("Moved to the form", { description: "Fix anything, then submit." }) }} />
        </TabsContent>
      </Tabs>
    </>
  )
}
