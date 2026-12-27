import { useState } from "react"
import { NavLink, Outlet, useLocation } from "react-router-dom"
import { Home, PackageSearch, ClipboardPlus, Receipt, Route, Boxes, Bell, LogOut, MessageSquareHeart, Gauge, Landmark, Menu, ChevronRight, ShoppingCart } from "lucide-react"
import { cn } from "@/lib/utils"
import { NotifBell } from "@/ops/pages/Notifications"
import { useAuth, useMember } from "@/ops/lib/auth"
import { useNotifs } from "@/ops/lib/notifs"
import { newCount, useRequests } from "@/ops/lib/requests"
import { p } from "@/ops/lib/paths"
import { ViewAsBanner, ViewAsPicker } from "@/ops/components/ViewAs"
import { AskBoogie } from "@/ops/components/AskBoogie"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/ops/ui/sheet"
import mascot from "@/ops/assets/gold-mascot.webp"

const RESTOCKER = [
  { to: "/pack", label: "Pack", icon: PackageSearch },
  { to: "/par", label: "Par", icon: Gauge },
  { to: "/log", label: "Log", icon: ClipboardPlus },
  { to: "/trips", label: "My trips", icon: Route },
]
// Jordan's order (2026-12-20): Home, Money, Par, Pack, Trips, Stock, Requests.
const OWNER = [
  { to: "/home", label: "Home", icon: Home },
  { to: "/money", label: "Money", icon: Landmark },
  { to: "/par", label: "Par", icon: Gauge },
  { to: "/pack", label: "Pack", icon: PackageSearch },
  { to: "/trips", label: "Trips", icon: Receipt },
  { to: "/stock", label: "Stock", icon: Boxes },
  { to: "/shopping", label: "Shopping list", icon: ShoppingCart },
  { to: "/requests", label: "Requests", icon: MessageSquareHeart },
]
// Phone bar for the owner (2026-12-21): four tabs plus More; the rest live in the More sheet.
const OWNER_BAR = ["/home", "/money", "/par", "/trips"]

export default function Layout() {
  const { signOut } = useAuth()
  const me = useMember()
  const owner = me.role === "owner"
  const nav = owner ? OWNER : RESTOCKER
  const unread = useNotifs(owner).filter((n) => !n.read_at).length
  const newReqs = newCount(useRequests(owner).list)

  return (
    <>
    <ViewAsBanner />
    <div className="min-h-svh md:flex">
      {/* Desktop sidebar */}
      <aside className="no-print sticky top-0 hidden h-svh w-80 shrink-0 flex-col border-r border-border bg-[#191919] p-5 text-foreground md:flex">
        <div className="mb-8 flex items-center gap-3"><Logo /></div>
        <nav className="flex flex-col gap-1">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={p(to)} className={({ isActive }) => cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 font-heading text-[17px] font-semibold uppercase tracking-wider transition-colors",
              isActive ? "bg-gold text-primary-foreground shadow-sm" : "text-[#d8d1bf] hover:bg-white/5 hover:text-[#fefdd3]")}>
              <Icon className="size-4" />{label}
              {to === "/requests" && newReqs > 0 && <span className="ml-auto rounded-full bg-brand-pink px-2 text-[11px] font-bold text-[#121212]">{newReqs}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto" />
        <ViewAsPicker className="mb-3 px-3" />
        {owner && (
          <NavLink to={p("/alerts")} className={({ isActive }) => cn(
            "flex items-center gap-3 rounded-lg px-3 py-2.5 font-heading text-[17px] font-semibold uppercase tracking-wider transition-colors",
            isActive ? "bg-gold text-primary-foreground shadow-sm" : "text-[#d8d1bf] hover:bg-white/5 hover:text-[#fefdd3]")}>
            <Bell className="size-4" />Notifications
            {unread > 0 && <span className="ml-auto rounded-full bg-brand-pink px-2 text-[11px] font-bold text-[#121212]">{unread}</span>}
          </NavLink>
        )}
        <p className="mt-3 truncate px-3 text-xs text-muted-foreground">Signed in as {me.display_name}</p>
        <button type="button" onClick={signOut} className="mt-1 flex items-center gap-2 px-3 py-2 text-sm font-semibold text-[#d8d1bf] underline underline-offset-4 hover:text-primary">
          <LogOut className="size-4" /> Sign out
        </button>
      </aside>

      {/* Mobile header */}
      <header className="no-print sticky top-0 z-40 border-b border-border bg-[#191919] text-foreground shadow-md md:hidden">
        <div className="flex h-16 items-center gap-2 px-4">
          <Logo />
          <div className="ml-auto flex items-center gap-1">
            {owner && <NotifBell dark />}
            <button type="button" onClick={signOut} aria-label="Sign out" className="flex size-9 items-center justify-center rounded-md text-[#d8d1bf] hover:bg-white/5"><LogOut className="size-5" /></button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 md:px-10 md:pb-12 md:pt-10">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <MobileNav nav={nav} owner={owner} newReqs={newReqs} />
      <AskBoogie />
    </div>
    </>
  )
}

type NavItem = (typeof OWNER)[number]

function MobileNav({ nav, owner, newReqs }: { nav: NavItem[]; owner: boolean; newReqs: number }) {
  const [more, setMore] = useState(false)
  const { pathname } = useLocation()
  const bar = owner ? nav.filter((n) => OWNER_BAR.includes(n.to)) : nav
  const rest = owner ? nav.filter((n) => !OWNER_BAR.includes(n.to)) : []
  const inMore = rest.some((n) => pathname.startsWith(p(n.to)))
  const cols = bar.length + (rest.length ? 1 : 0)
  const item = "flex h-16 flex-col items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wide"
  const pill = (on: boolean) => cn("relative flex h-7 w-10 items-center justify-center rounded-full transition-colors", on && "bg-secondary")
  const badge = (n: number) => n > 0 && <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-pink px-1 text-[9px] font-bold text-[#121212]" aria-label={`${n} new`}>{n}</span>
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
          <SheetContent side="bottom" className="gap-0 rounded-t-2xl pb-[calc(env(safe-area-inset-bottom)+1rem)] md:hidden">
            <SheetHeader><SheetTitle>More</SheetTitle><SheetDescription className="sr-only">Other pages</SheetDescription></SheetHeader>
            <ViewAsPicker className="px-4 pb-3" onPicked={() => setMore(false)} />
            <div className="divide-y px-4">
              {rest.map(({ to, label, icon: Icon }) => (
                <NavLink key={to} to={p(to)} onClick={() => setMore(false)} className={({ isActive }) => cn("flex items-center gap-3 py-3.5 font-heading text-[17px] font-semibold uppercase tracking-wider", isActive ? "text-primary" : "text-foreground")}>
                  <Icon className="size-5 text-primary" />{label}
                  {to === "/requests" && newReqs > 0 && <span className="rounded-full bg-brand-pink px-2 text-[11px] font-bold text-[#121212]">{newReqs} new</span>}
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

export function Logo({ big }: { big?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <img src={mascot} alt="" className={big ? "h-16 w-auto shrink-0 sm:h-20" : "h-11 w-auto shrink-0"} />
      <span className={cn("text-gold font-heading font-extrabold uppercase leading-none", big ? "text-5xl sm:text-6xl" : "text-[30px]")}>Boogie’s</span>
      <span className={big ? "bg-gold rounded-md px-2 font-heading text-lg font-extrabold uppercase leading-9 tracking-[0.12em] text-[#121212] sm:px-2.5 sm:text-2xl sm:leading-[3rem]" : "bg-gold rounded-md px-2 font-heading text-base font-extrabold uppercase leading-7 tracking-[0.12em] text-[#121212]"}>Ops</span>
    </span>
  )
}
export function PageTitle({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold md:text-3xl">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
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
