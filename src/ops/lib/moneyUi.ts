import { useOutletContext } from "react-router-dom"
import type { MoneyData } from "@/ops/lib/money"

export type MoneyCtx = { d: MoneyData; reload: () => Promise<void> }
export const useMoney = () => useOutletContext<MoneyCtx>()

export const selectCls = "h-9 rounded-md border border-input bg-card px-2 font-heading text-[0.75rem] font-semibold uppercase tracking-wider text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>option]:bg-card"
export const tone = (score: number | null): "good" | "warn" | "bad" | undefined => score === null ? undefined : score >= 4 ? "good" : score >= 2 ? "warn" : "bad"
