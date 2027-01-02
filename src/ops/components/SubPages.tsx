// Pages that live under a menu item. They open on hover with a mouse, or from the three dots on any screen.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useLocation } from "react-router-dom"
import { EllipsisVertical, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { p } from "@/ops/lib/paths"
import { byName } from "@/ops/lib/sort"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"

export type SubPage = { to: string; label: string; icon: LucideIcon; count?: number }

/** True when that page is the one showing. */
function useIsOpen() {
  const { pathname, search } = useLocation()
  return (to: string) => (to.includes("?") ? pathname + search === p(to) : pathname === p(to))
}

export function SubPages({ label, pages, side = "bottom", dots = true, dotsClass, className, children }: {
  label: string; pages: SubPage[]; side?: "bottom" | "right"; dots?: boolean; dotsClass?: string; className?: string; children: ReactNode
}) {
  // "hover" closes when the mouse leaves. "tap" stays until something else is tapped.
  const [open, setOpen] = useState<"hover" | "tap" | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const isOpen = useIsOpen()
  const soon = (v: "hover" | null, ms: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen((o) => (o === "tap" ? o : v)), ms)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const close = () => { window.clearTimeout(timer.current); setOpen(null) }
  const hover = {
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse") soon("hover", 120) },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === "mouse") soon(null, 200) },
  }
  return (
    <Popover open={!!open} onOpenChange={(o) => { if (o) { window.clearTimeout(timer.current); setOpen("tap") } else close() }}>
      <PopoverAnchor asChild>
        <div className={cn("flex items-center", className)} {...hover}>
          {/* Opening the page itself puts the list away. */}
          <div className="contents" onClick={close}>{children}</div>
          {dots && (
            <PopoverTrigger asChild>
              <button type="button" aria-label={`More under ${label}`} onClick={(e) => { if (open === "hover") { e.preventDefault(); setOpen("tap") } }}
                className={cn("flex shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring", dotsClass)}>
                <EllipsisVertical className="size-4" aria-hidden="true" />
              </button>
            </PopoverTrigger>
          )}
        </div>
      </PopoverAnchor>
      {/* Hovering never takes the cursor out of a box being typed in. */}
      <PopoverContent side={side} align="start" collisionPadding={16} {...hover} className="w-auto min-w-52 max-w-[calc(100vw-2rem)] p-1.5"
        onOpenAutoFocus={(e) => { if (open !== "tap") e.preventDefault() }} onCloseAutoFocus={(e) => e.preventDefault()}>
        <nav aria-label={`Under ${label}`}>
          <p className="px-2 pb-1 pt-0.5 text-3xs font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
          {[...pages].sort((a, b) => byName(a.label, b.label)).map(({ to, label: name, icon: Icon, count }) => (
            <Link key={to} to={p(to)} onClick={close} aria-current={isOpen(to) ? "page" : undefined}
              className={cn("flex min-h-9 items-center gap-2 rounded-md px-2 py-1.5 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider outline-none max-md:min-h-11", isOpen(to) ? "bg-primary text-primary-foreground" : "hover:bg-secondary focus-visible:bg-secondary")}>
              <Icon className={cn("size-4 shrink-0", !isOpen(to) && "text-primary")} aria-hidden="true" />{name}
              {!!count && <span className="ml-auto rounded-full bg-secondary px-1.5 text-2xs font-bold text-primary">{count}</span>}
            </Link>
          ))}
        </nav>
      </PopoverContent>
    </Popover>
  )
}
