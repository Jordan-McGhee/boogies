const TZ = "America/New_York"

/** Today's date in Atlanta, as YYYY-MM-DD. */
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ })
export const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T12:00")
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString("en-CA")
}
export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + "T12:00").getTime() - new Date(a + "T12:00").getTime()) / 86400000)
const at = (iso: string) => new Date(iso.slice(0, 10) + "T12:00")
export const shortDate = (iso: string) => at(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" })
export const longDate = (iso: string) => at(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
export const fullDate = (iso: string) => at(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
export const todayLong = () => new Date().toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" })

/** Date part of a timestamp, in Atlanta. */
export const tsDay = (ts: string) => new Date(ts).toLocaleDateString("en-CA", { timeZone: TZ })

/** "Today 3:12 PM", "Yesterday 9:00 AM" or "Nov 21, 3:12 PM". */
export const when = (ts: string) => {
  const day = tsDay(ts)
  const time = new Date(ts).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" })
  const t = today()
  if (day === t) return `Today ${time}`
  if (day === addDays(t, -1)) return `Yesterday ${time}`
  return `${shortDate(day)}, ${time}`
}

/** Hours since a timestamp. */
export const hoursSince = (ts: string) => (Date.now() - new Date(ts).getTime()) / 36e5

export const RATE_HOUR = 20
export const RATE_MILE = 0.7
export const owedFor = (hours: number, miles: number) => Math.round((hours * RATE_HOUR + miles * RATE_MILE) * 100) / 100
export const money = (n: number | string | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`
export const num = (v: string) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : 0
}
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** Expiring stock shows this far ahead; matches the first expiry email (supabase/functions/ops-alerts). */
export const EXPIRY_WINDOW_DAYS = 30

/** Round axis top: 1, 2, 2.5 or 5 times a power of ten. */
export const niceMax = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, v)))
  return [1, 2, 2.5, 3, 4, 5, 10].map((k) => k * p).find((x) => x >= v) ?? v
}
