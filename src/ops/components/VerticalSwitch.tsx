import { cn } from "@/lib/utils"
import { VERTICALS, type Vertical } from "@/ops/lib/verticals"

/** Mini market or nicotine, one at a time. Same icons as the rest of the app. */
export function VerticalSwitch({ value, onChange, all }: { value: Vertical | "all"; onChange: (v: Vertical | "all") => void; all?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Machine type" className="inline-flex rounded-lg border border-border bg-card p-0.5">
      {all && (
        <button type="button" role="radio" aria-checked={value === "all"} onClick={() => onChange("all")}
          className={cn("flex h-10 items-center rounded-md px-3.5 font-heading text-[0.875rem] font-bold uppercase tracking-wider transition-colors",
            value === "all" ? "bg-gold text-primary-foreground" : "text-muted-foreground hover:text-accent-foreground")}>All</button>
      )}
      {VERTICALS.map(([v, label, Icon, short]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cn("flex h-10 items-center gap-2 rounded-md px-3.5 font-heading text-[0.875rem] font-bold uppercase tracking-wider transition-colors",
            value === v ? "bg-gold text-primary-foreground" : "text-muted-foreground hover:text-accent-foreground")}>
          <Icon className="size-4" /><span className="hidden sm:inline">{label}</span><span className="sm:hidden">{short}</span>
        </button>
      ))}
    </div>
  )
}

