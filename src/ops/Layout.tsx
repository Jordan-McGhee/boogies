import { NavLink, Outlet } from "react-router-dom"
import { Home, PackageSearch, ClipboardPlus, Receipt, Route, Boxes, Bell, LogOut, MessageSquareHeart } from "lucide-react"
import { cn } from "@/lib/utils"
import { NotifBell } from "@/ops/pages/Notifications"
import { useAuth, useMember } from "@/ops/lib/auth"
import { useNotifs } from "@/ops/lib/notifs"
import { newCount, useRequests } from "@/ops/lib/requests"
import { p } from "@/ops/lib/paths"
import mascot from "@/ops/assets/mascot.png"
import wordmark from "@/ops/assets/wordmark.png"

const RESTOCKER = [
  { to: "/pack", label: "Pack", icon: PackageSearch },
  { to: "/log", label: "Log", icon: ClipboardPlus },
  { to: "/trips", label: "My trips", icon: Route },
]
const OWNER = [
  { to: "/home", label: "Home", icon: Home },
  { to: "/pack", label: "Pack", icon: PackageSearch },
  { to: "/stock", label: "Stock", icon: Boxes },
  { to: "/trips", label: "Trips", icon: Receipt },
  { to: "/requests", label: "Requests", icon: MessageSquareHeart },
]

export default function Layout() {
  const { signOut } = useAuth()
  const me = useMember()
  const owner = me.role === "owner"
  const nav = owner ? OWNER : RESTOCKER
  const unread = useNotifs(owner).filter((n) => !n.read_at).length
  const newReqs = newCount(useRequests(owner).list)

  return (
    <div className="min-h-svh md:flex">
      {/* Desktop sidebar */}
      <aside className="no-print sticky top-0 hidden h-svh w-80 shrink-0 flex-col bg-primary p-5 text-primary-foreground md:flex">
        <div className="mb-8 flex items-center gap-3"><Logo /></div>
        <nav className="flex flex-col gap-1">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={p(to)} className={({ isActive }) => cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold uppercase tracking-wider transition-colors",
              isActive ? "bg-white text-primary shadow-sm" : "text-white/85 hover:bg-white/10 hover:text-white")}>
              <Icon className="size-4" />{label}
              {to === "/requests" && newReqs > 0 && <span className="ml-auto rounded-full bg-brand-pink px-2 text-[11px] font-bold text-[#1d1626]">{newReqs}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto" />
        {owner && (
          <NavLink to={p("/alerts")} className={({ isActive }) => cn(
            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold uppercase tracking-wider transition-colors",
            isActive ? "bg-white text-primary shadow-sm" : "text-white/85 hover:bg-white/10 hover:text-white")}>
            <Bell className="size-4" />Notifications
            {unread > 0 && <span className="ml-auto rounded-full bg-brand-pink px-2 text-[11px] font-bold text-[#1d1626]">{unread}</span>}
          </NavLink>
        )}
        <p className="mt-3 truncate px-3 text-xs text-white/60">Signed in as {me.display_name}</p>
        <button type="button" onClick={signOut} className="mt-1 flex items-center gap-2 px-3 py-2 text-sm font-semibold text-white/80 underline underline-offset-4 hover:text-white">
          <LogOut className="size-4" /> Sign out
        </button>
      </aside>

      {/* Mobile header */}
      <header className="no-print sticky top-0 z-40 bg-primary text-primary-foreground shadow-md md:hidden">
        <div className="flex h-16 items-center gap-2 px-4">
          <Logo />
          <div className="ml-auto flex items-center gap-1">
            {owner && <NotifBell dark />}
            <button type="button" onClick={signOut} aria-label="Sign out" className="flex size-9 items-center justify-center rounded-md text-white/85 hover:bg-white/10"><LogOut className="size-5" /></button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 md:px-10 md:pb-12 md:pt-10">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 grid border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
        {nav.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={p(to)} className={({ isActive }) => cn(
            "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-wider",
            isActive ? "text-primary" : "text-muted-foreground")}>
            {({ isActive }) => (<>
              <span className={cn("relative flex h-7 w-12 items-center justify-center rounded-full transition-colors", isActive && "bg-secondary")}><Icon className="size-5" />
                {to === "/requests" && newReqs > 0 && <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-pink px-1 text-[9px] font-bold text-[#1d1626]" aria-label={`${newReqs} new`}>{newReqs}</span>}</span>
              {label}
            </>)}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

export function Logo({ big }: { big?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <img src={mascot} alt="" className={big ? "h-16 w-auto shrink-0 sm:h-20" : "h-12 w-auto shrink-0"} />
      <img src={wordmark} alt="Boogie's" className={big ? "h-9 w-auto sm:h-12" : "h-8 w-auto"} />
      <span className={big ? "rounded-md bg-brand-pink px-2 font-heading text-lg font-bold uppercase leading-9 tracking-[0.12em] text-[#1d1626] sm:px-2.5 sm:text-2xl sm:leading-[3rem]" : "rounded-md bg-brand-pink px-2 font-heading text-base font-bold uppercase leading-8 tracking-[0.12em] text-[#1d1626]"}>Ops</span>
    </span>
  )
}

export function PageTitle({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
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
