// The menu and buttons at the top of a page. Underlined tabs picked by Jordan, 2026-12-29.
import type { ReactNode } from "react"
import { NavLink, useLocation } from "react-router-dom"
import type { LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { p } from "@/ops/lib/paths"

export type PageTab = { to: string; label: string; icon: LucideIcon; end?: boolean; count?: number; /** Pages without a tab of their own that belong under this one. */ also?: string[] }

const SCROLL = "-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden"

/** Underlined tabs. On a phone they're one row to swipe, with the open page scrolled into view. */
export function PageMenu({ tabs }: { tabs: PageTab[] }) {
  const { pathname } = useLocation()
  return (
    <div className={cn("no-print relative mb-5 border-b", SCROLL)}>
      <nav className="flex w-max gap-5 md:gap-6">
        {tabs.map(({ to, label, icon: Icon, end, count, also }) => (
          <NavLink key={to} to={p(to)} end={end} ref={(el) => {
            const box = el?.parentElement?.parentElement
            if (el && box && el.getAttribute("aria-current") === "page" && el.offsetLeft + el.offsetWidth > box.clientWidth) box.scrollLeft = el.offsetLeft - 16
          }}
            className={({ isActive }) => cn("flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider transition-colors",
              isActive || also?.some((x) => pathname === p(x)) ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            <Icon className="size-4 max-md:hidden" aria-hidden="true" />{label}
            {!!count && <span className="rounded-full bg-secondary px-1.5 text-2xs font-bold text-primary">{count}</span>}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

/** The buttons at the top right of a page. On a phone they're one row to swipe, with the main one first. */
export function PageActions({ children, main }: { children?: ReactNode; main?: ReactNode }) {
  return <div className={cn("no-print flex gap-2 max-md:w-[calc(100%+2rem)] md:min-w-0", SCROLL)}><div className="contents max-md:[&>*]:order-first">{main}</div><div className="contents md:[&>*]:order-first">{children}</div></div>
}
