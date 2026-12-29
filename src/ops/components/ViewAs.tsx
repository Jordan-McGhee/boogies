import { Eye, X } from "lucide-react"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { cn } from "@/lib/utils"
import { useAuth, type Member } from "@/ops/lib/auth"
import { listMembers, useData } from "@/ops/lib/api"

/** Owner tool: see the app the way a teammate sees it. Read only while it's on. */
export function ViewAsPicker({ className, onPicked }: { className?: string; onPicked?: () => void }) {
  const { realMember, viewAs, setViewAs } = useAuth()
  const members = useData(() => (realMember?.role === "owner" ? listMembers() : Promise.resolve([])), [realMember?.role])
  if (realMember?.role !== "owner") return null
  const others = (members.data ?? []).filter((m) => m.id !== realMember.id && m.role !== "owner")
  const pick = (id: string) => {
    const m = others.find((x) => x.id === id)
    setViewAs(m ? ({ id: m.id, display_name: m.display_name, role: m.role, email: "", is_paid: true, active: true } as Member) : null)
    onPicked?.()
  }
  return (
    <label className={cn("flex flex-col gap-1", className)}>
      <span className="flex items-center gap-1.5 font-heading text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground"><Eye className="size-3.5" />View as</span>
      <SelectMenu aria-label="View the app as" className="h-10 w-full bg-card font-heading text-[0.875rem] font-bold uppercase tracking-wider text-primary" value={viewAs?.id ?? "me"} onChange={(e) => pick(e.target.value)}>
        <option value="me">Me (owner)</option>
        {others.map((m) => <option key={m.id} value={m.id}>{m.display_name} ({m.role})</option>)}
        <option value="investor" disabled>Investor (not built yet)</option>
      </SelectMenu>
    </label>
  )
}

/** Shown on every page while previewing, with the way back. */
export function ViewAsBanner() {
  const { viewAs, setViewAs } = useAuth()
  if (!viewAs) return null
  return (
    <div className="no-print relative z-50 flex flex-wrap items-center gap-x-3 gap-y-1 bg-gold px-4 py-2 text-sm font-semibold text-[#121212]">
      <Eye className="size-4 shrink-0" />
      <span>Viewing as {viewAs.display_name} ({viewAs.role}). Preview only, nothing you do here saves.</span>
      <button type="button" onClick={() => setViewAs(null)} className="ml-auto flex items-center gap-1 font-heading uppercase tracking-wider underline underline-offset-4"><X className="size-4" />Back to me</button>
    </div>
  )
}
