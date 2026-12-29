import { useOutletContext } from "react-router-dom"
import type { MoneyData } from "@/ops/lib/money"

export type MoneyCtx = { d: MoneyData; reload: () => Promise<void> }
export const useMoney = () => useOutletContext<MoneyCtx>()

export const tone = (score: number | null): "good" | "warn" | "bad" | undefined => score === null ? undefined : score >= 4 ? "good" : score >= 2 ? "warn" : "bad"
