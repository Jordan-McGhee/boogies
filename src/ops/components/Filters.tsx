// The one look for filter dropdowns across ops, modelled on Money's P&L (Jordan, 12-29).
import { useState } from "react"
import { CalendarDays, Check, ChevronDown, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Calendar } from "@/ops/ui/calendar"
import { Checkbox } from "@/ops/ui/checkbox"
import { aToZ, byName } from "@/ops/lib/sort"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"

/** The dropdown itself. "active" adds the gold border: for a date, or a filter that's narrowing the page. */
export function FilterButton({ icon: Icon, active, className, children, ...props }: React.ComponentProps<"button"> & { icon?: LucideIcon; active?: boolean }) {
  return (
    <button type="button" className={cn("flex h-9 min-w-0 items-center gap-1.5 rounded-md border bg-card px-3 font-heading text-[0.75rem] font-semibold uppercase tracking-wider", active && "border-primary/60", className)} {...props}>
      {Icon && <Icon className="size-4 shrink-0 text-primary" />}<span className="truncate">{children}</span><ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}

const ROW = "flex w-full items-center gap-2 rounded-md px-2 text-left font-heading text-[0.8125rem] font-semibold uppercase tracking-wider"
const HEAD = "px-2 pb-1 pt-0.5 text-3xs font-bold uppercase tracking-widest text-muted-foreground"

/** A filter dropdown: pick one from a short list. Choices go A to Z unless they're "ordered", like dates. */
export function FilterMenu<T extends string>({ label, value, options, onPick, text, ordered, ...button }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void
  /** What the button says, when that isn't the option's own name. */
  text?: string; ordered?: boolean; icon?: LucideIcon; active?: boolean; className?: string
}) {
  const [open, setOpen] = useState(false)
  const now = options.find(([v]) => v === value)?.[1] ?? ""
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><FilterButton aria-label={`${label}: ${now}`} {...button}>{text ?? now}</FilterButton></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="max-h-(--radix-popover-content-available-height) w-56 overflow-y-auto p-1.5">
        <p className={HEAD}>{label}</p>
        {(ordered ? options : aToZ(options, (o) => o[0], (o) => o[1])).map(([v, name]) => (
          <button key={v} type="button" aria-pressed={v === value} onClick={() => { onPick(v); setOpen(false) }}
            className={cn(ROW, "h-9", v === value ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>
            <span className="truncate">{name}</span>{v === value && <Check className="ml-auto size-4 shrink-0" />}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

export type MultiGroup = { title: string; items: { id: string; name: string }[]; /** Boxes that check several at once, like all of one venue's machines. */ sets?: { name: string; ids: string[] }[] }

/** A filter dropdown where several can be checked. Nothing checked means all of them. */
export function FilterMulti({ label, all, value, groups, onPick, text, ...button }: {
  label: string; all: string; value: string[]; groups: MultiGroup[]; onPick: (ids: string[]) => void
  text: string; icon?: LucideIcon; className?: string
}) {
  const [open, setOpen] = useState(false)
  const every = groups.flatMap((g) => g.items.map((i) => i.id))
  const set = (ids: string[], on: boolean) => {
    const next = every.filter((id) => ids.includes(id) ? on : value.includes(id))
    onPick(next.length === every.length ? [] : next)
  }
  const row = (name: string, ids: string[], deep: boolean) => {
    const n = ids.filter((id) => value.includes(id)).length
    return (
      <label key={ids.join()} className={cn(ROW, "h-9 cursor-pointer hover:bg-secondary", deep && "pl-8")}>
        <Checkbox checked={n === ids.length ? true : n ? "indeterminate" : false} onCheckedChange={() => set(ids, n < ids.length)} /><span className="truncate">{name}</span>
      </label>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><FilterButton aria-label={`${label}: ${value.length ? text : all}`} active={value.length > 0} {...button}>{text}</FilterButton></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="flex max-h-(--radix-popover-content-available-height) w-64 flex-col p-0">
        <div className="min-h-0 space-y-1.5 overflow-y-auto p-1.5">
          <button type="button" aria-pressed={!value.length} onClick={() => onPick([])} className={cn(ROW, "h-9", value.length ? "hover:bg-secondary" : "bg-primary text-primary-foreground")}>{all}{!value.length && <Check className="ml-auto size-4 shrink-0" />}</button>
          {groups.map((g) => {
            const items = [...g.items].sort((a, b) => byName(a.name, b.name)), sets = [...(g.sets ?? [])].sort((a, b) => byName(a.name, b.name))
            const inSet = new Set(g.sets?.flatMap((s) => s.ids))
            return (
              <div key={g.title} role="group" aria-label={g.title}>
                <p className={cn(HEAD, "pt-1.5")}>{g.title}</p>
                {sets.map((s) => [row(s.name, s.ids, false), ...items.filter((i) => s.ids.includes(i.id)).map((i) => row(i.name, [i.id], true))])}
                {items.filter((i) => !inSet.has(i.id)).map((i) => row(i.name, [i.id], false))}
              </div>
            )
          })}
        </div>
        <div className="flex items-center justify-between gap-2 border-t p-2 pl-3.5 text-xs text-muted-foreground"><span>{value.length ? `${value.length} picked` : "All of them"}</span><Button size="sm" onClick={() => setOpen(false)}>Done</Button></div>
      </PopoverContent>
    </Popover>
  )
}

/** A date filter: quick picks, or any range on the calendar (tap the first day, then the last). */
export function DateRangeFilter<T extends string>({ value, options, from, to, min, max, wide, text, hint, onPick, onRange, className }: {
  value: T | "custom"; options: readonly (readonly [T, string])[]; onPick: (v: T) => void; onRange: (from: Date, to: Date) => void
  /** The range showing now, and the first and last days that can be picked. Undefined when the period has no days yet. */
  from?: Date; to?: Date; min: Date; max: Date
  /** Two months side by side. */
  wide: boolean; text: string; hint: string; className?: string
}) {
  const [open, setOpen] = useState(false)
  const [first, setFirst] = useState<Date | null>(null)
  const pick = (day: Date) => {
    if (!first) return setFirst(day)
    onRange(...((day < first ? [day, first] : [first, day]) as [Date, Date]))
    setFirst(null)
  }
  const last = to ?? max, start = new Date(last.getFullYear(), last.getMonth() - (wide ? 1 : 0), 1)
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); setFirst(null) }}>
      <PopoverTrigger asChild><FilterButton icon={CalendarDays} active aria-label={`Dates: ${text}`} className={className}>{text}</FilterButton></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="max-h-(--radix-popover-content-available-height) w-auto max-w-[calc(100vw-2rem)] overflow-y-auto p-1.5 md:flex">
        <div className="grid grid-cols-2 content-start gap-0.5 md:w-36 md:grid-cols-1">
          {options.map(([v, name]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => { onPick(v); setOpen(false) }} className={cn(ROW, "h-9", v === value ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>{name}</button>)}
        </div>
        <div className="max-md:mt-1.5 max-md:border-t md:ml-1.5 md:border-l">
          <Calendar key={start.getTime()} mode="range" numberOfMonths={wide ? 2 : 1} showOutsideDays={false} defaultMonth={start} startMonth={min} endMonth={max} disabled={[{ before: min }, { after: max }]}
            selected={first ? { from: first, to: first } : from && to ? { from, to } : undefined} onSelect={(_, day) => pick(day)} className="max-md:w-full" classNames={{ week: "mt-1 flex w-full" }} />
          <div className="flex items-center justify-between gap-3 border-t p-2 pl-3 text-xs text-muted-foreground"><span className="max-w-96" aria-live="polite">{first ? "Now pick the last day." : hint}</span><Button size="sm" onClick={() => setOpen(false)}>Done</Button></div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
