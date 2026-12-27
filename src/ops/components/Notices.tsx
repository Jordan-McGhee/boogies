import { useState } from "react"
import { AiTag } from "@/ops/components/Ai"
import { Check, ChevronsUpDown, History, TriangleAlert, X } from "lucide-react"
import { toast } from "sonner"
import { MachinePicker } from "@/ops/components/MachinePicker"
import { addNotices, updateNotice, type LastVisit, type Machine, type Notice, type Product, type Suggestion } from "@/ops/lib/api"
import { shortDate, tsDay } from "@/ops/lib/format"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Label } from "@/ops/ui/label"
import { Textarea } from "@/ops/ui/textarea"
import { Spinner } from "@/ops/ui/spinner"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/ops/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"

/** A small pink dot that pulses: marks a pack-list item a machine notice is about. */
export function PulseDot({ label }: { label: string }) {
  return (
    <span className="relative inline-flex size-2.5 shrink-0" title={label} aria-label={label} role="img">
      <span className="absolute inline-flex size-full rounded-full bg-brand-pink opacity-70 motion-safe:animate-ping" />
      <span className="relative inline-flex size-2.5 rounded-full bg-brand-pink" />
    </span>
  )
}

/** Notices at the top of a machine's pack card. */
export function NoticeBanner({ notices, onEdit, onCleared, prefix }: {
  notices: Notice[]; onEdit: (n: Notice) => void; onCleared: () => void; prefix?: (n: Notice) => string
}) {
  const [busy, setBusy] = useState<string | null>(null)
  if (!notices.length) return null
  const clear = async (n: Notice) => {
    setBusy(n.id)
    try {
      await updateNotice(n.id, { cleared: true })
      onCleared()
      toast("Notice cleared", { action: { label: "Undo", onClick: () => updateNotice(n.id, { cleared: false }).then(onCleared) } })
    } catch (e) { toast.error("Couldn't clear it", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(null) }
  }
  return (
    <div className="space-y-2 px-5 pt-4">
      {notices.map((n) => (
        <div key={n.id} role="note" className="rounded-xl border-[1.5px] border-brand-pink bg-[#1f1a10] px-3.5 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-primary"><TriangleAlert className="size-3.5" />Notice{prefix ? ` · ${prefix(n)}` : ""}</p>
          <p className="mt-1 text-sm font-semibold">{n.body}</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{n.author ?? "Team"}{n.trip_id ? "'s trip note" : ""} · {shortDate(tsDay(n.created_at))}</span>
            <span className="no-print flex gap-3">
              <button type="button" className="font-semibold text-primary underline underline-offset-[3px]" onClick={() => onEdit(n)}>Edit</button>
              <button type="button" className="font-semibold text-primary underline underline-offset-[3px]" disabled={busy === n.id} onClick={() => clear(n)}>{busy === n.id ? "Clearing…" : "Clear"}</button>
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

function ProductPick({ products, value, onChange }: { products: Product[]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? "Item"
  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="h-11 w-full justify-between font-normal normal-case tracking-normal text-muted-foreground">Search products…<ChevronsUpDown className="opacity-50" /></Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command>
            <CommandInput placeholder="Muffin, Takis, Coke…" />
            <CommandList>
              <CommandEmpty>No product by that name.</CommandEmpty>
              <CommandGroup>
                {products.map((p) => {
                  const on = value.includes(p.id)
                  return (
                    <CommandItem key={p.id} value={p.name} onSelect={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])}>
                      <Check className={cn("size-4", on ? "opacity-100" : "opacity-0")} />{p.name}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full bg-secondary py-1 pl-2.5 pr-1 text-xs font-semibold text-primary">
              {name(id)}
              <button type="button" aria-label={`Remove ${name(id)}`} className="rounded-full p-0.5 hover:bg-primary/10" onClick={() => onChange(value.filter((x) => x !== id))}><X className="size-3" /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Add a notice for a machine, or edit one. */
export function NoticeDialog({ open, onOpenChange, machines, products, machineId, notice, onSaved }: {
  open: boolean; onOpenChange: (v: boolean) => void; machines: Machine[]; products: Product[]
  machineId?: string; notice?: Notice | null; onSaved: () => void
}) {
  const [machine, setMachine] = useState(notice?.machine_id ?? machineId ?? "")
  const [body, setBody] = useState(notice?.body ?? "")
  const [items, setItems] = useState<string[]>(notice?.product_ids ?? [])
  const [saving, setSaving] = useState(false)
  const usable = machines.filter((m) => !m.soon || m.id === machine)

  const save = async () => {
    setSaving(true)
    try {
      if (notice) await updateNotice(notice.id, { body: body.trim(), product_ids: items })
      else await addNotices([{ machine_id: machine, body: body.trim(), product_ids: items }])
      toast.success(notice ? "Notice updated" : "Notice added")
      onSaved(); onOpenChange(false)
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="uppercase">{notice ? "Edit notice" : "Add notice"}</DialogTitle>
          <DialogDescription>Shows on this machine's pack list until someone clears it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {!notice && (
            <div className="space-y-2"><Label className="text-xs font-bold uppercase tracking-wider">Machine</Label>
              <MachinePicker machines={usable} value={machine ? [machine] : []} onChange={(v) => setMachine(v.filter((x) => x !== machine)[0] ?? "")} className="xl:grid-cols-2" />
            </div>
          )}
          <div className="space-y-2"><Label htmlFor="notice-body" className="text-xs font-bold uppercase tracking-wider">Notice</Label>
            <Textarea id="notice-body" rows={2} maxLength={500} placeholder="Muffins don't fit full front to back. Bring 4 max." value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="space-y-2"><Label className="text-xs font-bold uppercase tracking-wider">Items to flag <span className="font-normal normal-case tracking-normal text-muted-foreground">(optional)</span></Label>
            <ProductPick products={products} value={items} onChange={setItems} />
            <p className="text-xs text-muted-foreground">These get a pink dot on the pack list.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={saving || !machine || !body.trim()} onClick={save}>{saving ? <><Spinner /> Saving…</> : "Save notice"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Notices the AI found in a trip note. Nothing is saved unless the person taps Keep. */
export function NoticeSuggestions({ items, onChange, machines, products }: {
  items: Suggestion[]; onChange: (v: Suggestion[]) => void; machines: Machine[] | null; products: Product[]
}) {
  if (!items.length) return null
  const mName = (id: string) => machines?.find((m) => m.id === id)?.name ?? "Machine"
  const pName = (id: string) => products.find((p) => p.id === id)?.name ?? ""
  const set = (i: number, keep: boolean) => onChange(items.map((x, j) => (j === i ? { ...x, keep } : x)))
  return (
    <div className="space-y-2">
      {items.map((s, i) => (
        <div key={i} className={cn("space-y-2.5 rounded-xl border-[1.5px] border-dashed border-brand-pink bg-[#1f1a10] p-3.5 text-sm", s.keep === false && "opacity-60")}>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-primary"><AiTag />{s.keep ? "Kept as a machine notice" : s.keep === false ? "Just for this trip" : "Keep this as a machine notice?"}</p>
          <p><span className="font-heading font-bold uppercase text-primary">{mName(s.machine_id)}</span> · {s.body}</p>
          {s.product_ids.length > 0 && <p className="text-xs text-muted-foreground">Flags: {s.product_ids.map(pName).filter(Boolean).join(", ")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={s.keep ? "default" : "outline"} aria-pressed={s.keep === true} onClick={() => set(i, true)}>{s.keep && <Check />}Keep as notice</Button>
            <Button size="sm" variant={s.keep === false ? "default" : "outline"} aria-pressed={s.keep === false} onClick={() => set(i, false)}>Just this trip</Button>
          </div>
        </div>
      ))}
    </div>
  )
}

/** The note a machine got on its last trip. Shows until the next trip there. */
export function LastVisitLine({ lv, className }: { lv: LastVisit; className?: string }) {
  return (
    <div className={cn("flex gap-2 rounded-lg bg-secondary/70 px-3 py-2 text-xs text-secondary-foreground", className)}>
      <History className="mt-0.5 size-3.5 shrink-0 text-primary" />
      <p className="whitespace-pre-line"><span className="font-semibold">Last visit · {shortDate(lv.trip_date)}{lv.author ? ` · ${lv.author}` : ""}:</span> {lv.note}</p>
    </div>
  )
}
