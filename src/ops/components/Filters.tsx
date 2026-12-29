// The one look for filter dropdowns across ops, modelled on Money's P&L (Jordan, 12-29).
import { useState } from "react"
import { Check, ChevronDown, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"

/** The dropdown itself. "active" adds the gold border: for a date, or a filter that's narrowing the page. */
export function FilterButton({ icon: Icon, active, className, children, ...props }: React.ComponentProps<"button"> & { icon?: LucideIcon; active?: boolean }) {
  return (
    <button type="button" className={cn("flex h-9 min-w-0 items-center gap-1.5 rounded-md border bg-card px-3 font-heading text-[0.75rem] font-semibold uppercase tracking-wider", active && "border-primary/60", className)} {...props}>
      {Icon && <Icon className="size-4 shrink-0 text-primary" />}<span className="truncate">{children}</span><ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** A filter dropdown: pick one from a short list. */
export function FilterMenu<T extends string>({ label, value, options, onPick, text, ...button }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void
  /** What the button says, when that isn't the option's own name. */
  text?: string; icon?: LucideIcon; active?: boolean; className?: string
}) {
  const [open, setOpen] = useState(false)
  const now = options.find(([v]) => v === value)?.[1] ?? ""
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><FilterButton aria-label={`${label}: ${now}`} {...button}>{text ?? now}</FilterButton></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="max-h-(--radix-popover-content-available-height) w-56 overflow-y-auto p-1.5">
        <p className="px-2 pb-1 pt-0.5 text-3xs font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
        {options.map(([v, name]) => (
          <button key={v} type="button" aria-pressed={v === value} onClick={() => { onPick(v); setOpen(false) }}
            className={cn("flex h-9 w-full items-center gap-2 rounded-md px-2 text-left font-heading text-[0.8125rem] font-semibold uppercase tracking-wider", v === value ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>
            <span className="truncate">{name}</span>{v === value && <Check className="ml-auto size-4 shrink-0" />}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
