import { useEffect, useRef } from "react"
import { machineSetKey, usualMiles, useData } from "@/ops/lib/api"

/**
 * Fills the miles box with the usual mileage for the picked machines. It only writes over
 * an empty box or a number it filled itself, so a typed value or a restored draft stays.
 */
export function useUsualMiles(machines: string[], miles: string, setMiles: (v: string) => void) {
  const { data } = useData(usualMiles)
  const usual = machines.length ? data?.get(machineSetKey(machines)) : undefined
  const filled = useRef<string | null>(null)
  const key = machineSetKey(machines)
  useEffect(() => {
    const mine = miles === "" || miles === filled.current
    if (!mine) return
    const next = usual != null ? String(usual) : ""
    if (next !== miles) setMiles(next)
    filled.current = next || null
    // Only react to a new machine set or newly loaded routes, not to typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, usual])
  return { usual, isUsual: usual != null && miles === String(usual) }
}
