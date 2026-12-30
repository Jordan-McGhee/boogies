import { Check, Cigarette, MapPin, Refrigerator } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Machine } from "@/ops/lib/api"
import { daysBetween, shortDate, today } from "@/ops/lib/format"
import { Skeleton } from "@/ops/ui/skeleton"

function lastRestockText(day: string | null) {
  if (!day) return "Not restocked yet"
  const n = daysBetween(day, today())
  return `Restocked ${shortDate(day)} · ${n <= 0 ? "today" : `${n} day${n === 1 ? "" : "s"} ago`}`
}

/** Big machine tiles: name up top, location and last restock underneath. */
export function MachinePicker({ machines, value, onChange, className }: {
  machines: Machine[] | null; value: string[]; onChange: (v: string[]) => void; className?: string
}) {
  const grid = cn("grid grid-cols-2 gap-3 xl:grid-cols-4", className)
  if (!machines) return <div className={grid}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-28 rounded-xl" />)}</div>
  return (
    <div className={grid} role="group" aria-label="Machines">
      {machines.map((m) => {
        const on = value.includes(m.id)
        return (
          <button key={m.id} type="button" aria-pressed={on} disabled={m.soon}
            onClick={() => onChange(on ? value.filter((x) => x !== m.id) : [...value, m.id])}
            className={cn(
              "group relative flex min-h-28 flex-col items-start gap-1 rounded-xl border-2 p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              on ? "border-primary bg-primary text-primary-foreground shadow-[0_0_0_3px_rgba(250,212,88,0.15)]" : "border-border bg-card hover:border-primary/50 hover:bg-secondary/40",
              m.soon && "cursor-not-allowed border-dashed opacity-60 hover:border-border hover:bg-card",
            )}>
            <span className={cn("mb-1 flex size-8 items-center justify-center rounded-lg", on ? "bg-black/10" : "bg-secondary text-primary")}>{m.kind === "nicotine_tobacco" ? <Cigarette className="size-4" /> : <Refrigerator className="size-4" />}</span>
            <span className="pr-6 font-heading text-xl font-bold uppercase leading-tight tracking-wide">{m.name}</span>
            <span className={cn("flex items-center gap-1 text-xs normal-case tracking-normal", on ? "text-[#121212]/75" : "text-muted-foreground")}><MapPin className="size-3 shrink-0" />{m.city}</span>
            <span className={cn("text-xs normal-case tracking-normal", on ? "text-[#121212]/75" : "text-muted-foreground")}>{m.soon ? "Coming soon" : lastRestockText(m.last_restock_on)}</span>
            {on && <span className="absolute right-3 top-3 flex size-6 items-center justify-center rounded-full bg-[#121212] text-primary"><Check className="size-4" strokeWidth={3} /></span>}
          </button>
        )
      })}
    </div>
  )
}
