import { useLayoutEffect, useState } from "react"
import { NavLink, Outlet, useLocation } from "react-router-dom"
import { PanelLeftClose, PanelLeftOpen, Home, PackageSearch, ClipboardPlus, Receipt, Route, Boxes, Bell, LogOut, MessageSquareHeart, Gauge, Landmark, Menu, ChevronRight, ShoppingCart, MapPin, ListChecks, PackagePlus, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { NotifBell } from "@/ops/pages/Notifications"
import { useAuth, useMember } from "@/ops/lib/auth"
import { useNotifs } from "@/ops/lib/notifs"
import { newCount, useRequests } from "@/ops/lib/requests"
import { p } from "@/ops/lib/paths"
import { useBlockStrayDrops } from "@/ops/lib/fileDrop"
import { ViewAsBanner, ViewAsPicker } from "@/ops/components/ViewAs"
import { SampleTag, ShowcaseSwitch } from "@/ops/components/Showcase"
import { useAlertLinks } from "@/ops/lib/alertLinks"
import { SubPages, type SubPage } from "@/ops/components/SubPages"
import { AskBoogie } from "@/ops/components/AskBoogie"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/ops/ui/sheet"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/ops/ui/tooltip"
import mascot from "@/ops/assets/gold-mascot.webp"

const RESTOCKER: NavItem[] = [
  { to: "/pack", label: "Pack", icon: PackageSearch },
  { to: "/par", label: "Par", icon: Gauge },
  { to: "/log", label: "Log", icon: ClipboardPlus },
  { to: "/trips", label: "My trips", icon: Route },
]
type NavItem = { to: string; label: string; icon: LucideIcon; /** Pages with no menu item of their own. */ sub?: SubPage[] }
// Jordan's order (2026-12-20, Accounts added above Par 2026-12-27).
const OWNER: NavItem[] = [
  { to: "/home", label: "Home", icon: Home },
  { to: "/money", label: "Money", icon: Landmark },
  { to: "/accounts", label: "Accounts", icon: MapPin },
  { to: "/par", label: "Par", icon: Gauge },
  { to: "/pack", label: "Pack", icon: PackageSearch },
  { to: "/trips", label: "Trips", icon: Receipt, sub: [{ to: "/log", label: "Log a restock", icon: ClipboardPlus }] },
  { to: "/stock", label: "Stock", icon: Boxes, sub: [{ to: "/stock/log", label: "Log stock", icon: PackagePlus }] },
  { to: "/shopping", label: "Shopping list", icon: ShoppingCart },
  { to: "/requests", label: "Requests", icon: MessageSquareHeart },
]
// Sits with Notifications at the bottom of the sidebar, and last in the phone's More sheet.
const ALERTS = { to: "/alerts", label: "Notifications", icon: Bell }
const COMPLETED = { to: "/completed", label: "Completed", icon: ListChecks }
// Phone bar for the owner (2026-12-21): four tabs plus More; the rest live in the More sheet.
const OWNER_BAR = ["/home", "/money", "/par", "/trips"]

export default function Layout() {
  useBlockStrayDrops()
  useAlertLinks()
  const { signOut } = useAuth()
  const me = useMember()
  const { pathname } = useLocation()
  const owner = me.role === "owner"
  const nav = owner ? OWNER : RESTOCKER
  const [slim, setSlim] = useState(() => localStorage.getItem("ops-sidebar") === "slim")
  const toggleSlim = () => setSlim((v) => { localStorage.setItem("ops-sidebar", v ? "full" : "slim"); return !v })
  // Smaller type and spacing for the owner only; teammates (and View as) keep the regular size.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("ops-compact", owner)
    return () => document.documentElement.classList.remove("ops-compact")
  }, [owner])
  const unread = useNotifs(owner).filter((n) => !n.read_at).length
  const newReqs = newCount(useRequests(owner).list)

  return (
    <>
    <ViewAsBanner />
    <div className="min-h-svh md:flex">
      {/* Desktop sidebar. Collapses to icons only (hover shows the name); the choice is kept on this device. */}
      <TooltipProvider>
      <aside className={cn("no-print sticky top-0 hidden h-svh shrink-0 flex-col border-r border-border bg-[#191919] text-foreground transition-[width] duration-200 md:flex", owner ? (slim ? "w-14 px-2 py-4" : "w-52 px-3 py-4") : slim ? "w-[76px] px-3 py-5" : "w-80 p-5")}>
        {owner ? (
          <>
          {/* Boogie opens and closes the menu. */}
          <div className={cn("mb-4 flex items-center gap-1.5", slim && "justify-center")}>
            <SideTip label={slim ? "Expand menu" : "Collapse menu"} slim>
              <button type="button" onClick={toggleSlim} aria-label={slim ? "Expand menu" : "Collapse menu"} aria-expanded={!slim} className="flex size-9 items-center justify-center rounded-md hover:bg-white/5">
                <img src={mascot} alt="" className="h-7 w-auto" />
              </button>
            </SideTip>
            {!slim && <Wordmark className="text-2xl" tag="rounded-sm px-1.5 text-xs leading-5" />}
          </div>
          <SampleTag className={cn("-mt-2 mb-3", slim ? "whitespace-normal px-0.5" : "mx-3 self-start")} />
          </>
        ) : (
          <div className={cn("mb-8 flex items-center", slim ? "flex-col gap-3" : "gap-3")}>
            {slim ? <img src={mascot} alt="Boogie's Ops" className="h-11 w-auto" /> : <Logo />}
            <SideTip label={slim ? "Expand menu" : ""} slim={slim}>
              <button type="button" onClick={toggleSlim} aria-label={slim ? "Expand menu" : "Collapse menu"} className={cn("flex size-9 items-center justify-center rounded-md text-[#d8d1bf] hover:bg-white/5 hover:text-[#fefdd3]", !slim && "ml-auto")}>
                {slim ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
              </button>
            </SideTip>
          </div>
        )}
        <nav className="flex flex-col gap-1">
          {nav.map(({ to, label, icon: Icon, sub }) => {
            const inSub = sub?.some((x) => pathname === p(x.to))
            const link = (
              <NavLink to={p(to)} aria-label={slim ? label : undefined} className={({ isActive }) => cn(
                "relative flex items-center gap-3 rounded-lg font-heading font-semibold uppercase tracking-wider transition-colors",
                owner ? "py-2 text-base" : "py-2.5 text-[1.0625rem]", slim ? "justify-center px-0" : "px-3", sub && "min-w-0 flex-1",
                isActive || inSub ? "bg-gold text-primary-foreground shadow-sm" : "text-[#d8d1bf] hover:bg-white/5 hover:text-[#fefdd3]")}>
                <Icon className={slim ? "size-5" : "size-4"} />{!slim && label}
                {to === "/requests" && newReqs > 0 && <span className={cn("rounded-full bg-brand-pink text-2xs font-bold text-[#121212]", slim ? "absolute -right-1 -top-1 px-1.5" : "ml-auto px-2")}>{newReqs}</span>}
              </NavLink>
            )
            // The hover list names the item, so it stands in for the name tip.
            return sub ? <SubPages key={to} label={label} pages={sub} side="right" dots={!slim} className="relative" dotsClass={cn("absolute right-1 size-7", inSub || pathname.startsWith(p(to)) ? "text-primary-foreground" : "text-[#d8d1bf] hover:text-primary")}>{link}</SubPages>
              : <SideTip key={to} label={label} slim={slim}>{link}</SideTip>
          })}
        </nav>
        <div className="mt-auto" />
        {!slim && <ViewAsPicker className="mb-3 px-3" />}
        {owner && (
          <>
          <SideTip label="Showcase mode" slim={slim}><ShowcaseSwitch slim={slim} className={slim ? undefined : "px-3 py-2"} /></SideTip>
          <SideTip label="Completed" slim={slim}>
            <NavLink to={p("/completed")} aria-label={slim ? "Completed" : undefined} className={({ isActive }) => cn(
              "relative flex items-center gap-3 rounded-lg font-heading font-semibold uppercase tracking-wider transition-colors",
              owner ? "py-2 text-base" : "py-2.5 text-[1.0625rem]", slim ? "justify-center px-0" : "px-3",
              isActive ? "bg-gold text-primary-foreground shadow-sm" : "text-[#d8d1bf] hover:bg-white/5 hover:text-[#fefdd3]")}>
              <ListChecks className={slim ? "size-5" : "size-4"} />{!slim && "Completed"}
            </NavLink>
          </SideTip>
          <SideTip label="Notifications" slim={slim}>
            <NavLink to={p("/alerts")} aria-label={slim ? "Notifications" : undefined} className={({ isActive }) => cn(
              "relative flex items-center gap-3 rounded-lg font-heading font-semibold uppercase tracking-wider transition-colors",
              owner ? "py-2 text-base" : "py-2.5 text-[1.0625rem]", slim ? "justify-center px-0" : "px-3",
              isActive ? "bg-gold text-primary-foreground shadow-sm" : "text-[#d8d1bf] hover:bg-white/5 hover:text-[#fefdd3]")}>
              <Bell className={slim ? "size-5" : "size-4"} />{!slim && "Notifications"}
              {unread > 0 && <span className={cn("rounded-full bg-brand-pink text-2xs font-bold text-[#121212]", slim ? "absolute -right-1 -top-1 px-1.5" : "ml-auto px-2")}>{unread}</span>}
            </NavLink>
          </SideTip>
          </>
        )}
        {!slim && <p className="mt-3 truncate px-3 text-xs text-muted-foreground">Signed in as {me.display_name}</p>}
        <SideTip label="Sign out" slim={slim}>
          <button type="button" onClick={signOut} aria-label={slim ? "Sign out" : undefined} className={cn("mt-1 flex items-center gap-2 py-2 text-sm font-semibold text-[#d8d1bf] hover:text-primary", slim ? "w-full justify-center px-0" : "px-3 underline underline-offset-4")}>
            <LogOut className={slim ? "size-5" : "size-4"} />{!slim && " Sign out"}
          </button>
        </SideTip>
      </aside>
      </TooltipProvider>

      {/* Mobile header */}
      <header className="no-print sticky top-0 z-40 border-b border-border bg-[#191919] text-foreground shadow-md md:hidden">
        <div className={cn("flex items-center gap-2 px-4", owner ? "h-12" : "h-16")}>
          {owner ? <span className="flex items-center gap-1.5"><img src={mascot} alt="" className="h-8 w-auto" /><Wordmark className="text-2xl" tag="rounded-sm px-1.5 text-xs leading-5" /></span> : <Logo />}
          <div className="ml-auto flex items-center gap-1">
            <SampleTag />
            {owner && <NotifBell dark />}
            <button type="button" onClick={signOut} aria-label="Sign out" className="flex size-9 items-center justify-center rounded-md text-[#d8d1bf] hover:bg-white/5"><LogOut className="size-5" /></button>
          </div>
        </div>
      </header>

      <main className={cn("mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 pb-28 pt-5 md:px-10 md:pb-12 md:pt-10", owner && "max-w-[1320px] md:px-[56px] md:pt-8")}>
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <MobileNav nav={nav} owner={owner} newReqs={newReqs} />
      <AskBoogie />
    </div>
    </>
  )
}

function MobileNav({ nav, owner, newReqs }: { nav: NavItem[]; owner: boolean; newReqs: number }) {
  const [more, setMore] = useState(false)
  const { pathname } = useLocation()
  const bar = owner ? nav.filter((n) => OWNER_BAR.includes(n.to)) : nav
  const rest = owner ? [...nav.flatMap((n): NavItem[] => [...(OWNER_BAR.includes(n.to) ? [] : [n]), ...(n.sub ?? [])]), ALERTS, COMPLETED] : []
  const inMore = rest.some((n) => pathname.startsWith(p(n.to)))
  const cols = bar.length + (rest.length ? 1 : 0)
  const item = "flex h-16 flex-col items-center justify-center gap-1 text-3xs font-semibold uppercase tracking-wide"
  const pill = (on: boolean) => cn("relative flex h-7 w-10 items-center justify-center rounded-full transition-colors", on && "bg-secondary")
  const badge = (n: number) => n > 0 && <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-pink px-1 text-[0.5625rem] font-bold text-[#121212]" aria-label={`${n} new`}>{n}</span>
  return (
    <>
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 grid border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {bar.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={p(to)} className={({ isActive }) => cn(item, isActive ? "text-primary" : "text-muted-foreground")}>
            {({ isActive }) => (<><span className={pill(isActive)}><Icon className="size-5" />{to === "/requests" && badge(newReqs)}</span>{label}</>)}
          </NavLink>
        ))}
        {rest.length > 0 && (
          <button type="button" onClick={() => setMore(true)} className={cn(item, inMore || more ? "text-primary" : "text-muted-foreground")} aria-label={newReqs ? `More, ${newReqs} new requests` : "More"}>
            <span className={pill(inMore || more)}><Menu className="size-5" />{badge(newReqs)}</span>More
          </button>
        )}
      </nav>
      {rest.length > 0 && (
        <Sheet open={more} onOpenChange={setMore}>
          <SheetContent side="bottom" onOpenAutoFocus={(e) => e.preventDefault()} className="max-h-[92svh] gap-0 overflow-y-auto rounded-t-2xl pb-[calc(env(safe-area-inset-bottom)+1rem)] md:hidden">
            <SheetHeader><SheetTitle>More</SheetTitle><SheetDescription className="sr-only">Other pages</SheetDescription></SheetHeader>
            <ViewAsPicker className="px-4 pb-3" onPicked={() => setMore(false)} />
            <ShowcaseSwitch className="border-t px-4 py-3.5 text-[1.0625rem]" />
            <div className="divide-y px-4">
              {rest.map(({ to, label, icon: Icon }) => (
                <NavLink key={to} to={p(to)} end onClick={() => setMore(false)} className={({ isActive }) => cn("flex items-center gap-3 py-3.5 font-heading text-[1.0625rem] font-semibold uppercase tracking-wider", isActive ? "text-primary" : "text-foreground")}>
                  <Icon className="size-5 text-primary" />{label}
                  {to === "/requests" && newReqs > 0 && <span className="rounded-full bg-brand-pink px-2 text-2xs font-bold text-[#121212]">{newReqs} new</span>}
                  <ChevronRight className="ml-auto size-4 text-muted-foreground" />
                </NavLink>
              ))}
            </div>
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}

/** Hover name for a sidebar item, only while the sidebar is collapsed. */
function SideTip({ label, slim, children }: { label: string; slim: boolean; children: React.ReactElement }) {
  if (!slim || !label) return children
  return (
    <Tooltip>
      {/* A wrapper, so the trigger never merges into NavLink's className function. */}
      <TooltipTrigger asChild><div>{children}</div></TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

function Wordmark({ className, tag }: { className: string; tag: string }) {
  return (
    <>
      <span className={cn("text-gold font-heading font-extrabold uppercase leading-none", className)}>Boogie’s</span>
      <span className={cn("bg-gold rounded-md font-heading font-extrabold uppercase tracking-[0.12em] text-[#121212]", tag)}>Ops</span>
    </>
  )
}

export function Logo({ big }: { big?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <img src={mascot} alt="" className={big ? "h-16 w-auto shrink-0 sm:h-20" : "h-11 w-auto shrink-0"} />
      <span className={cn("text-gold font-heading font-extrabold uppercase leading-none", big ? "text-5xl sm:text-6xl" : "text-[1.875rem]")}>Boogie’s</span>
      <span className={big ? "bg-gold rounded-md px-2 font-heading text-lg font-extrabold uppercase leading-9 tracking-[0.12em] text-[#121212] sm:px-2.5 sm:text-2xl sm:leading-[3rem]" : "bg-gold rounded-md px-2 font-heading text-base font-extrabold uppercase leading-7 tracking-[0.12em] text-[#121212]"}>Ops</span>
    </span>
  )
}
export function PageTitle({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 md:flex-nowrap md:items-start">
      <div className="min-w-0 md:min-w-40 md:flex-1">
        <h1 className="text-2xl font-bold md:text-3xl">{title}</h1>
        {sub && <div className="mt-1 text-sm text-muted-foreground">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

/** Shown when a query fails. */
export function LoadError({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
      Couldn't load this: {message}
      {retry && <button type="button" onClick={retry} className="ml-2 font-semibold underline underline-offset-4">Try again</button>}
    </div>
  )
}
