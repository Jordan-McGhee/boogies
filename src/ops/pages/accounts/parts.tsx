import { useEffect, useRef, useState } from "react"
import { addDays, daysBetween, longDate, shortDate, today } from "@/ops/lib/format"
import { dollars, usd } from "@/ops/lib/money"
import { sumDays, weekBlocks } from "@/ops/lib/accounts"
import { NavLink } from "react-router-dom"
import { p } from "@/ops/lib/paths"
import { cn } from "@/lib/utils"

export function AccountTabs() {
  return (
    <nav className="mb-6 flex w-max gap-1 rounded-xl border bg-card p-1">
      {([["/accounts", "All accounts"], ["/accounts/statements", "Statements"]] as const).map(([to, label]) => (
        <NavLink key={to} to={p(to)} end className={({ isActive }) => cn("rounded-lg px-3.5 py-2 font-heading text-[0.9375rem] font-semibold uppercase tracking-wider", isActive ? "bg-gold text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{label}</NavLink>
      ))}
    </nav>
  )
}

export function DateTile({ day }: { day: string }) {
  const [m, d] = shortDate(day).split(" ")
  return (
    <span className="w-12 shrink-0 rounded-md bg-secondary py-1 text-center">
      <span className="block text-2xs font-semibold uppercase leading-tight text-[#d8d1bf]">{m}</span>
      <span className="block font-heading text-xl font-bold leading-tight text-primary">{d}</span>
    </span>
  )
}

/** Small choice buttons, one at a time. */
export function Choice<T extends string>({ value, options, onChange, label, className }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cn("h-10 rounded-md border px-2.5 text-xs font-semibold transition-colors sm:px-3", value === v ? "border-transparent bg-gold text-primary-foreground" : "text-[#d8d1bf] hover:border-primary/50")}>{text}</button>
      ))}
    </div>
  )
}

export type Mark = { id: string; day: string; label: string }

/** Round axis top: 1, 2, 2.5 or 5 times a power of ten. */
const niceMax = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, v)))
  return [1, 2, 2.5, 3, 4, 5, 10].map((k) => k * p).find((x) => x >= v) ?? v
}

/** Sales by day (9 weeks) or by week (26 weeks), with key dates and restocks marked. */
export function SalesChart({ sales, opened, mode, marks, restocks }: { sales: Map<string, number>; opened: string | null; mode: "day" | "week"; marks: Mark[]; restocks: string[] }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  const t = today()
  const span = mode === "day" ? 1 : 7
  // By week every block is seven full days ending yesterday. By day today shows too, as far as it's got.
  const all = mode === "day"
    ? Array.from({ length: 63 }, (_, i) => { const from = addDays(t, i - 62); return { from, total: sumDays(sales, from, 1) } })
    : weekBlocks(sales, 26)
  // Skip the empty stretch before opening, but keep a few bars so the chart never looks broken.
  const firstShown = opened ? all.findIndex((b) => addDays(b.from, span) > opened) : -1
  const bars = firstShown > 0 ? all.slice(Math.min(firstShown, all.length - 8)) : all
  const start = bars[0].from, end = addDays(bars[bars.length - 1].from, span - 1)

  const L = 44, T = 40, H = 170, B = T + H
  const step = Math.max(1, (w - L) / bars.length)
  const max = niceMax(Math.max(10, ...bars.map((b) => b.total)))
  const y = (v: number) => B - (Math.max(0, v) / max) * H
  const x = (day: string) => L + (Math.min(bars.length - 1, Math.max(0, Math.floor(daysBetween(start, day) / span))) + 0.5) * step

  // Average over the full days on show, since opening.
  const from = opened && opened > start ? opened : start
  const until = end < t ? end : addDays(t, -1)
  const days = daysBetween(from, until) + 1
  const avg = opened && days >= 7 ? (sumDays(sales, from, days) / days) * span : null

  const shown = marks.filter((m) => m.day >= start && m.day <= t).sort((a, b) => a.day.localeCompare(b.day))
  // Names go on the chart only where they fit, newest first: right of the marker, else left of it.
  // Each gap between two markers holds one name. The list under the chart has them all.
  const size = w < 480 ? 12 : 13
  const xs = shown.map((m) => x(m.day))
  const gapUsed = new Set<number>()
  const labels = shown.map((m, i) => ({ m, x: xs[i], side: null as "left" | "right" | null }))
  for (let i = shown.length - 1; i >= 0; i--) {
    const len = shown[i].label.length * size * 0.53 + 14
    if (!gapUsed.has(i + 1) && xs[i] + len <= (xs[i + 1] ?? w + 6) - 6) { labels[i].side = "right"; gapUsed.add(i + 1) }
    else if (!gapUsed.has(i) && xs[i] - len >= (xs[i - 1] ?? -6) + 6) { labels[i].side = "left"; gapUsed.add(i) }
  }
  const every = Math.ceil(58 / step)
  const h = hover === null ? null : bars[hover]
  return (
    <div ref={box} className="relative w-full min-w-0">
      {w > 0 && (
        <svg width={w} height={B + 44} role="img" className="block" onPointerLeave={() => setHover(null)}
          aria-label={`Sales by ${mode}, ${shortDate(start)} to ${shortDate(end)}${avg === null ? "" : `, averaging ${dollars(avg)} a ${mode}`}. Key dates: ${shown.map((m) => `${shortDate(m.day)} ${m.label}`).join(", ") || "none"}.`}>
          {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={w} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" /><text x={L - 8} y={y(max * f) + 4} textAnchor="end" fontSize={12} fill="var(--muted-foreground)">{dollars(max * f)}</text></g>)}
          {bars.map((b, i) => (
            <g key={b.from} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
              <rect x={L + i * step} y={T} width={step} height={H + 4} fill="transparent" />
              {b.total > 0 && <rect x={L + i * step + Math.min(2, step * 0.15)} width={Math.max(1, step - Math.min(4, step * 0.3))} y={y(b.total)} height={B - y(b.total)} rx={Math.min(3, step / 4)} fill={hover === i ? "#fefdd3" : "#8a7c5c"} />}
              {i % every === 0 && L + i * step + 44 <= w && <text x={L + i * step} y={B + 17} fontSize={12} fill="var(--muted-foreground)">{shortDate(b.from)}</text>}
            </g>
          ))}
          {avg !== null && <line x1={L} x2={w} y1={y(avg)} y2={y(avg)} stroke="#fad458" strokeWidth={1.5} strokeDasharray="6 4" pointerEvents="none" />}
          {labels.map(({ m, x: px, side }) => (
            <g key={m.id} pointerEvents="none">
              <line x1={px} x2={px} y1={18} y2={B} stroke="#fefdd3" strokeDasharray="3 4" /><circle cx={px} cy={14} r={4.5} fill="#fefdd3" />
              {side && <text x={px + (side === "left" ? -9 : 9)} y={18} textAnchor={side === "left" ? "end" : "start"} fontSize={size} fontWeight={600} fill="#fefdd3">{m.label}</text>}
            </g>
          ))}
          {[...new Set(restocks.filter((d) => d >= start && d <= t).map(x))].map((px) => <path key={px} d={`M${px - 4} ${B + 34}h8l-4 -7z`} fill="#a39b88" />)}
        </svg>
      )}
      <p className="mt-1 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-live="polite">
        {h ? <span><b className="text-foreground">{usd(h.total)}</b> · {mode === "day" ? longDate(h.from) : `week of ${shortDate(h.from)}`}{h.from === t ? ", so far" : ""}</span> : <>
          {avg !== null && <span className="inline-flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-primary" />Average {dollars(avg)} a {mode}</span>}
          {restocks.some((d) => d >= start) && <span>▲ Restock</span>}
        </>}
      </p>
    </div>
  )
}
