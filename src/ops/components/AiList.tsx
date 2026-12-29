// The "Generate with AI" button, its short form, and the panel that explains what AI changed.
import { useState } from "react"
import { Check, Info, Sparkles, Undo2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { AiTag } from "@/ops/components/Ai"
import { DatePicker } from "@/ops/components/DatePicker"
import type { AiListState } from "@/ops/lib/aiLists"
import { addDays, longDate, today, when } from "@/ops/lib/format"
import { Button } from "@/ops/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"

export function GenerateButton({ ai, what, dayLabel, looksAt, limits, scope, onRun }: {
  ai: AiListState; what: "packing" | "shopping"; dayLabel: string; looksAt: string[]; limits: string; scope: string; onRun: (day: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState(addDays(today(), 1))
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={ai.busy}>{ai.busy ? <Spinner /> : <Sparkles />}{ai.busy ? "Making the list…" : ai.list ? "Generate again" : "Generate with AI"}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Generate a {what} list</DialogTitle>
            <DialogDescription>{scope}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5"><Label>{dayLabel}</Label><DatePicker value={day} min={today()} onChange={setDay} label={dayLabel} className="h-10" /></div>
          <div className="rounded-lg border bg-[#171717] p-3.5 text-sm">
            <p className="mb-2 font-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground">What it looks at</p>
            <ul className="space-y-1.5">{looksAt.map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{x}</li>)}</ul>
            <p className="mt-3 border-t pt-3 text-muted-foreground">{limits}</p>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => { setOpen(false); onRun(day) }}><Sparkles /> Generate list</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function AiListPanel({ ai, title, totals, seenBy, owner }: { ai: AiListState; title: string; totals: string; seenBy?: string; owner: boolean }) {
  if (ai.busy) return <section className="mb-5 flex items-center gap-2 rounded-xl border border-primary/60 bg-[#17140c] p-4 text-sm text-muted-foreground"><Spinner /> Checking stock, sales and dates…</section>
  if (ai.error) return <section className="mb-5 rounded-xl border border-destructive/60 bg-card p-4 text-sm text-destructive">{ai.error} The app's own list below still works.{ai.list && <Button variant="outline" size="sm" className="ml-3" onClick={ai.dismiss}>OK</Button>}</section>
  const l = ai.list
  if (!l) return null
  return (
    <section aria-label={title} className="print-list mb-5 rounded-xl border border-primary/60 bg-[#17140c] p-4 print:mb-3 print:p-3 md:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <AiTag /><h2 className="font-heading text-lg font-bold uppercase tracking-wide">{title} for {longDate(l.for_day)}</h2>
        <div className="no-print flex items-center gap-1 md:ml-auto">
          <div role="radiogroup" aria-label="Which list to show" className="flex h-[var(--ctl-h)] items-center rounded-md border bg-card p-0.5">
            {([[true, "AI list"], [false, "App's math"]] as const).map(([v, t]) => (
              <button key={t} type="button" role="radio" aria-checked={ai.use === v} onClick={() => ai.setUse(v)}
                className={cn("h-full rounded-[0.4rem] px-3 font-heading text-[length:var(--type-ctl)] font-semibold uppercase tracking-wider", ai.use === v ? "bg-secondary text-primary" : "text-muted-foreground hover:text-foreground")}>{t}</button>
            ))}
          </div>
          {owner && <Button variant="ghost" size="icon" aria-label="Delete the AI list" onClick={() => void ai.clear()}><X /></Button>}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{totals} · Made {when(l.made_at)}{seenBy && ` · ${seenBy}`}</p>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed">{l.summary}</p>
      {!ai.saved && <p className="mt-2 text-xs text-warning">Not saved: only you can see this list, until you reload. Run ops-db/20261230010000_ops_vtm_loads_ai_lists.sql to save lists.</p>}
      {l.notes.length > 0 && <ul className="no-print mt-3 space-y-2 border-t border-primary/20 pt-3 text-sm leading-relaxed">{l.notes.map((n) => <li key={n} className="flex max-w-3xl gap-2"><Info className="mt-0.5 size-4 shrink-0 text-primary" />{n}</li>)}</ul>}
    </section>
  )
}

/** Under a changed line: why, and the way back to the app's number. */
export function AiWhy({ was, why, onUndo, label, added }: { added?: boolean; was: string; why: string; onUndo?: () => void; label: string }) {
  return (
    <span className="mt-0.5 flex items-start gap-1.5 text-xs leading-snug text-[#d9c58a]">
      <span aria-hidden className="text-primary">✦</span>
      <span>{why} {!added && <span className="text-muted-foreground">App's math said {was}.</span>}
        {onUndo && <button type="button" aria-label={added ? `Take ${label} off the list` : `${label}: use the app's number, ${was}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onUndo() }}
          className="no-print ml-1.5 inline-flex items-center gap-0.5 !normal-case !tracking-normal text-foreground underline underline-offset-2"><Undo2 className="size-3" />{added ? "Take off" : `Use ${was}`}</button>}
      </span>
    </span>
  )
}
