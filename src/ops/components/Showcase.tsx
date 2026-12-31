import { Presentation } from "lucide-react"
import { cn } from "@/lib/utils"
import { useAuth } from "@/ops/lib/auth"
import { setShowcase, showcase } from "@/ops/lib/showcase"
import { Switch } from "@/ops/ui/switch"

/** Owner switch that swaps every page to sample data. One tap each way: Jordan dropped the password (2026-12-30). */
export function ShowcaseSwitch({ slim, className }: { slim?: boolean; className?: string }) {
  const { realMember } = useAuth()
  if (realMember?.role !== "owner") return null
  const flip = () => setShowcase(!showcase.on)
  return (
    <>
      {slim ? (
        <button type="button" role="switch" aria-checked={showcase.on} aria-label="Showcase mode" onClick={flip} className={cn("flex w-full items-center justify-center rounded-lg py-2 hover:bg-white/5", showcase.on ? "text-primary" : "text-[#d8d1bf]", className)}><Presentation className="size-5" /></button>
      ) : (
        <label className={cn("flex cursor-pointer items-center gap-3 font-heading text-base font-semibold uppercase tracking-wider text-[#d8d1bf]", className)}>
          <Presentation className={cn("size-4 shrink-0", showcase.on && "text-primary")} />Showcase
          <Switch checked={showcase.on} onCheckedChange={flip} aria-label="Showcase mode" className="ml-auto h-5 w-9 [&>span]:size-4 [&>span]:data-[state=checked]:translate-x-4" />
        </label>
      )}
    </>
  )
}

/** Small tag so nobody takes the sample numbers for real ones. */
export function SampleTag({ className }: { className?: string }) {
  if (!showcase.on) return null
  return <span className={cn("whitespace-nowrap rounded-md border border-primary px-1.5 py-0.5 text-center font-heading text-2xs font-semibold uppercase tracking-wider text-primary", className)}>Sample data</span>
}
