import { useState, useSyncExternalStore, type ReactNode } from "react"
import { NavLink, useLocation } from "react-router-dom"
import { ChevronDown, SlidersHorizontal, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { p } from "@/ops/lib/paths"
import { Popover, PopoverContent, PopoverTrigger } from "@/ops/ui/popover"

export type PageTab = { to: string; label: string; icon: LucideIcon; end?: boolean; count?: number }
export const CTL = "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border bg-card px-3 font-heading text-[0.75rem] font-semibold uppercase tracking-wider"

export type Look = 1 | 2 | 3
let look: Look = 1
const subs = new Set<() => void>()
export const setLook = (v: Look) => { look = v; subs.forEach((f) => f()) }
export const useLook = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => look)

const Count = ({ n }: { n?: number }) => n ? <span className="rounded-full bg-secondary px-1.5 text-2xs font-bold text-primary">{n}</span> : null
const intoView = (el: HTMLElement | null) => {
  const box = el?.closest<HTMLElement>("[data-scroll]")
  if (el && box && el.getAttribute("aria-current") === "page" && el.offsetLeft + el.offsetWidth > box.clientWidth) box.scrollLeft = el.offsetLeft - 16
}
const SCROLL = "-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden"

export function PageMenu({ tabs }: { tabs: PageTab[] }) {
  const look = useLook()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  if (look === 2) {
    const cur = tabs.find((t) => pathname === p(t.to)) ?? tabs[0]
    const waiting = tabs.filter((t) => t !== cur).reduce((s, t) => s + (t.count ?? 0), 0)
    return (
      <div className="no-print mb-5 flex">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className={cn(CTL, "border-primary/60")}><cur.icon className="size-4 text-primary" />{cur.label}<Count n={waiting} /><ChevronDown className="size-3.5 text-muted-foreground" /></button>
          </PopoverTrigger>
          <PopoverContent align="start" collisionPadding={16} className={cn("p-1.5", tabs.length > 4 ? "grid w-[min(22rem,calc(100vw-2rem))] grid-cols-2 gap-1" : "w-52")}>
            {tabs.map((t) => (
              <NavLink key={t.to} to={p(t.to)} end={t.end} onClick={() => setOpen(false)} className={({ isActive }) => cn("flex h-9 items-center gap-2 rounded-md px-2 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider", isActive ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>
                {({ isActive }) => <><t.icon className={cn("size-4", !isActive && "text-primary")} />{t.label}<span className="ml-auto" /><Count n={t.count} /></>}
              </NavLink>
            ))}
          </PopoverContent>
        </Popover>
      </div>
    )
  }
  if (look === 3) return (
    <div data-scroll className={cn("no-print relative mb-5", SCROLL)}>
      <nav className="flex w-max gap-1.5">
        {tabs.map((t) => (
          <NavLink key={t.to} to={p(t.to)} end={t.end} ref={intoView} className={({ isActive }) => cn(CTL, isActive ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {({ isActive }) => <><t.icon className={cn("size-4", isActive && "text-primary")} />{t.label}<Count n={t.count} /></>}
          </NavLink>
        ))}
      </nav>
    </div>
  )
  return (
    <div data-scroll className={cn("no-print relative mb-5 border-b border-border max-md:mr-[-1rem]", SCROLL)}>
      <nav className="flex w-max gap-5 md:gap-6">
        {tabs.map((t) => (
          <NavLink key={t.to} to={p(t.to)} end={t.end} ref={intoView} className={({ isActive }) => cn("-mb-px flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider md:h-9", isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            <t.icon className="size-4 max-md:hidden" />{t.label}<Count n={t.count} />
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

/** The buttons at the top right of a page. */
export function PageActions({ children, main }: { children: ReactNode; main?: ReactNode }) {
  const look = useLook()
  if (look === 2) return (
    <div className="flex gap-2">
      <Popover>
        <PopoverTrigger asChild><button type="button" className={CTL}><SlidersHorizontal className="size-4 text-primary" />Actions<ChevronDown className="size-3.5 text-muted-foreground" /></button></PopoverTrigger>
        <PopoverContent align="end" collisionPadding={16} className="flex w-52 flex-col p-1.5 [&>*]:h-9 [&>*]:w-full [&>*]:justify-start [&>*]:border-transparent [&>*]:bg-transparent [&>*]:px-2 [&>*]:text-foreground [&>*]:text-[0.8125rem]">{children}</PopoverContent>
      </Popover>
      {main}
    </div>
  )
  if (look === 3) return (
    <div className="flex gap-2">
      <div className="flex gap-2 [&>*]:w-9 [&>*]:gap-0 [&>*]:overflow-hidden [&>*]:px-0 [&>*]:text-[0px]">{children}</div>
      {main}
    </div>
  )
  return <div className={cn("flex max-md:w-[calc(100%+2rem)] gap-2 max-md:[&>*:last-child]:order-first", SCROLL)}>{children}{main}</div>
}
