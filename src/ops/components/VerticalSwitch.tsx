import { Layers } from "lucide-react"
import { FilterMenu } from "@/ops/components/Filters"
import { VERTICALS, VerticalIcon, type Vertical } from "@/ops/lib/verticals"

/** Mini market or nicotine, one at a time. Same dropdown as the P&L. */
export function VerticalSwitch({ value, onChange, all }: { value: Vertical | "all"; onChange: (v: Vertical | "all") => void; all?: boolean }) {
  const options: [Vertical | "all", string][] = [...(all ? [["all", "Both"] as ["all", string]] : []), ...VERTICALS.map(([v, l]) => [v, l] as [Vertical, string])]
  return <FilterMenu label="Vertical" value={value} options={options} onPick={onChange} text={value === "all" ? "Both verticals" : undefined}
    icon={value === "all" ? Layers : VerticalIcon[value]} active={all && value !== "all"} className="h-[var(--ctl-h)] text-[length:var(--type-ctl)]" />
}
