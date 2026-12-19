import { Route } from "lucide-react"

export function UsualMilesHint({ usual, isUsual, onUse }: { usual: number | undefined; isUsual: boolean; onUse: () => void }) {
  if (usual == null) return null
  if (isUsual) return <p className="flex items-center gap-1 text-xs text-muted-foreground"><Route className="size-3.5 shrink-0" /> Usual route</p>
  return (
    <button type="button" onClick={onUse} className="flex items-center gap-1 whitespace-nowrap text-xs font-medium text-primary underline underline-offset-2">
      <Route className="size-3.5 shrink-0" /> Use usual {usual} mi
    </button>
  )
}
