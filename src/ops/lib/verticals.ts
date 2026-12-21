// The two machine lines, with one icon each, used wherever the app tells them apart.
import { Cigarette, Refrigerator, type LucideIcon } from "lucide-react"

export type Vertical = "mini" | "nicotine"
export const VERTICALS: [Vertical, string, LucideIcon, string][] = [
  ["mini", "Mini markets", Refrigerator, "Mini"],
  ["nicotine", "Nicotine & tobacco", Cigarette, "Nicotine"],
]
export const VerticalIcon = { mini: Refrigerator, nicotine: Cigarette } satisfies Record<Vertical, LucideIcon>
/** machines.kind / ops_trips.kind → Vertical */
export const verticalOf = (kind: string | null | undefined): Vertical => (kind === "nicotine_tobacco" ? "nicotine" : "mini")
