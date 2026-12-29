import { useState } from "react"
import { ChevronDown, Layers } from "lucide-react"
import { cn } from "@/lib/utils"
import { CTL } from "@/ops/components/PageMenu"
import { VERTICALS, type Vertical } from "@/ops/lib/verticals"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"

/** Mini market or nicotine, one at a time. Same dropdown as the P&L. */
export function VerticalSwitch({ value, onChange, all }: { value: Vertical | "all"; onChange: (v: Vertical | "all") => void; all?: boolean }) {
  const [open, setOpen] = useState(false)
  const opts = [...(all ? [["all", "Both verticals", Layers] as const] : []), ...VERTICALS.map(([v, l, I]) => [v, l, I] as const)]
  const [, label, Icon] = opts.find(([v]) => v === value) ?? opts[0]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><button type="button" className={cn(CTL, all && value !== "all" && "border-primary/60")}><Icon className="size-4 text-primary" />{label}<ChevronDown className="size-3.5 text-muted-foreground" /></button></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="w-56 p-1.5">
        {opts.map(([v, l, I]) => (
          <button key={v} type="button" onClick={() => { onChange(v); setOpen(false) }} className={cn("flex h-9 w-full items-center gap-2 rounded-md px-2 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider", value === v ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}><I className={cn("size-4", value !== v && "text-primary")} />{l}</button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
