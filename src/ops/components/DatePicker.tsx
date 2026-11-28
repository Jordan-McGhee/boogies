import { useState } from "react"
import { CalendarDays } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Calendar } from "@/ops/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"

const toDate = (iso: string) => new Date(iso + "T00:00")
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** Button with a calendar icon that opens a month picker. Value is YYYY-MM-DD. */
export function DatePicker({ value, onChange, min, max, placeholder = "Pick a date", label, className }: {
  value: string; onChange: (v: string) => void; min?: string; max?: string; placeholder?: string; label?: string; className?: string
}) {
  const [open, setOpen] = useState(false)
  const shown = value ? toDate(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : placeholder
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" aria-label={label ? `${label}: ${shown}` : shown}
          className={cn("justify-start gap-2 bg-card font-normal normal-case tracking-normal", !value && "border-dashed border-primary/50 text-muted-foreground", className)}>
          <CalendarDays className="size-4 text-primary" />{shown}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar mode="single" selected={value ? toDate(value) : undefined} defaultMonth={value ? toDate(value) : undefined}
          disabled={[...(min ? [{ before: toDate(min) }] : []), ...(max ? [{ after: toDate(max) }] : [])]}
          onSelect={(d) => { if (d) { onChange(toIso(d)); setOpen(false) } }} />
      </PopoverContent>
    </Popover>
  )
}
