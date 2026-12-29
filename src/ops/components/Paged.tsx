// Shared bits for long lists: 50 rows a page with a pager, and a small icon that shows a note
// on hover (desktop) or on tap (phone), so a note never stretches a row or a card.
import { useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"

export function Pager({ page, pages, total, size, setPage, className }: { page: number; pages: number; total: number; size: number; setPage: (n: number) => void; className?: string }) {
  if (total <= size) return null
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 pt-3 text-sm text-muted-foreground", className)}>
      <span>{page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft /> Prev</Button>
        <span className="tabular-nums">Page {page + 1} of {pages}</span>
        <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page">Next <ChevronRight /></Button>
      </div>
    </div>
  )
}

/** An icon button that shows `children` on hover with a mouse, or on tap (tap again or outside to close). */
export function HoverNote({ icon: Icon, label, children, className, tone = "muted" }: { icon: LucideIcon; label: string; children: React.ReactNode; className?: string; tone?: "muted" | "gold" }) {
  const [open, setOpen] = useState(false)
  const hover = (on: boolean) => (e: React.PointerEvent) => { if (e.pointerType === "mouse") setOpen(on) }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} onPointerEnter={hover(true)} onPointerLeave={hover(false)}
          className={cn("inline-flex size-8 items-center justify-center rounded-full transition-colors",
            tone === "gold" ? "border border-primary/60 bg-card text-foreground hover:border-primary hover:bg-secondary" : "text-primary hover:bg-muted", className)}>
          <Icon className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm" onPointerEnter={hover(true)} onPointerLeave={hover(false)} onOpenAutoFocus={(e) => e.preventDefault()}>
        {children}
      </PopoverContent>
    </Popover>
  )
}
