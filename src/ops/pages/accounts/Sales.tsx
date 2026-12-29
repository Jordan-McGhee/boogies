import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowDownWideNarrow, Layers, MapPin, TrendingDown, TrendingUp } from "lucide-react"
import { LoadError, PageTitle } from "@/ops/Layout"
import { DateRangeFilter, FilterMenu, FilterMulti, type MultiGroup } from "@/ops/components/Filters"
import { useData } from "@/ops/lib/api"
import { niceMax, plural } from "@/ops/lib/format"
import { buildReport, busyTimes, dayOf, dayText, hourText, loadSalesData, matches, movers, rangeText, rankItems, unfinished, WEEKDAYS, type Change, type Filters, type Measure, type Period, type Report, type SalesData } from "@/ops/lib/salesReport"
import { VerticalIcon, VERTICALS, type Vertical } from "@/ops/lib/verticals"
import { AccountTabs } from "@/ops/pages/accounts/parts"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"
import { cn } from "@/lib/utils"

const COLOR: Record<Vertical, string> = { mini: "#4f8fd9", nicotine: "#c98a12" }
const LIT: Record<Vertical, string> = { mini: "#8bb8ee", nicotine: "#f0b843" }
const HEAT = ["#26231c", "#57461d", "#8a6a1c", "#c4962a", "#fad458"]
const TYPE = Object.fromEntries(VERTICALS.map(([v, label]) => [v, label])) as Record<Vertical, string>

const usd0 = (c: number) => `${c < 0 ? "-" : ""}$${Math.round(Math.abs(c) / 100).toLocaleString("en-US")}`
const usd2 = (c: number) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`
const pct = (x: number) => `${x < 0 ? "-" : "+"}${Math.abs(Math.round(x * 100))}%`
// The calendar works in the browser's own dates; the report counts days.
const localDate = (n: number) => { const x = dayOf(n); return new Date(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()) }
const dayOfLocal = (x: Date) => Math.round(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5)
const share = (x: number) => `${Math.round(x * 100)}%`

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}
function usePhone() {
  const [on, set] = useState(() => window.matchMedia("(max-width: 767px)").matches)
  useEffect(() => {
    const q = window.matchMedia("(max-width: 767px)"), f = () => set(q.matches)
    q.addEventListener("change", f)
    return () => q.removeEventListener("change", f)
  }, [])
  return on
}

function Delta({ value, empty = "–" }: { value: Change; empty?: string }) {
  return value === null ? <span className="text-muted-foreground">{empty}</span>
    : <span className={cn("font-semibold", value >= 0 ? "text-success" : "text-warning")}>{pct(value)}</span>
}

function Tile({ label, value, sub, className }: { label: string; value: ReactNode; sub: string; className?: string }) {
  return (
    <Card className="gap-0 px-4 py-4 md:gap-0 md:px-5 md:py-4">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className={cn("mt-1.5 text-2xl font-bold leading-none md:text-3xl", className)}>{value}</p>
      <p className="mt-2 text-xs text-muted-foreground">{sub}</p>
    </Card>
  )
}

function Tiles({ r }: { r: Report }) {
  const tone = (c: Change) => c === null ? "" : c >= 0 ? "text-success" : "text-warning"
  const n = r.cur.length
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="Sales" value={usd0(r.sales)} className="text-primary" sub={r.weeks >= 1 ? `About ${usd0(r.sales / r.weeks)} a week` : "Less than a week so far"} />
      {!r.prev ? <Tile label="First sale" value={r.locs.length ? dayText(r.open) : "–"} sub={`${dayText(r.open, { year: "numeric" })}, ${plural(r.locs.length, "machine")} now`} />
        // New places hide a slowdown at the old ones, so the like-for-like number leads.
        : r.same !== null ? <Tile label="Same locations" value={pct(r.same)} className={tone(r.same)} sub={r.change === null ? `vs ${r.vs}` : `${pct(r.change)} with new ones included`} />
        : <Tile label="Change" value={r.change === null ? "–" : pct(r.change)} className={tone(r.change)} sub={r.change === null ? "Too little before this to compare" : `vs ${r.vs}`} />}
      <Tile label="Orders" value={n.toLocaleString("en-US")} sub={r.was.length ? `${r.was.length.toLocaleString("en-US")} ${r.during}` : `Since ${dayText(Math.max(r.from, r.open))}`} />
      <Tile label="Average order" value={n ? usd2(r.sales / n) : "–"} sub={r.was.length >= 10 ? `${usd2(r.before / r.was.length)} before` : "Tax included"} />
    </div>
  )
}

// On both charts only a mouse leaving clears the pick: lifting a finger counts as leaving too.

/** A bar from y0 up to y1, with rounded top corners if it's the top of its stack. */
function barPath(x: number, w: number, y0: number, y1: number, round: boolean) {
  if (y0 - y1 < 0.5) return ""
  const k = round ? Math.min(4, w / 2, y0 - y1) : 0
  return `M${x} ${y0}V${y1 + k}Q${x} ${y1} ${x + k} ${y1}H${x + w - k}Q${x + w} ${y1} ${x + w} ${y1 + k}V${y0}Z`
}

function Trend({ r, phone }: { r: Report; phone: boolean }) {
  const [box, w] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const { bars, unit } = r
  const L = phone ? 56 : 46, T = 30, H = phone ? 160 : 200, base = T + H
  const step = Math.max(1, (w - L) / Math.max(1, bars.length)), bw = Math.min(26, Math.max(3, step * 0.62))
  const top = niceMax(Math.max(10, ...bars.map((b) => (b.mini + b.nicotine) / 100))) * 100
  const y = (v: number) => base - (v / top) * H
  const mid = (i: number) => L + (i + 0.5) * step
  const every = Math.ceil((phone ? 46 : 58) / step)

  // Openings are marked at the top. A name goes where it fits; the readout has them all.
  const at = bars.map((b, i) => ({ i, names: b.opened })).filter((x) => x.names.length)
  const marks: { i: number; x: number; text: string; side: "left" | "right" | null }[] = []
  let used = L
  for (const [j, { i, names }] of at.entries()) {
    const text = names.length > 1 ? `${names.length} opened` : `${names[0]} opened`, len = text.length * 6.6 + 14, x = mid(i)
    const next = j + 1 < at.length ? mid(at[j + 1].i) - 8 : w
    const side = x + len < next ? "right" : x - len > used ? "left" : null
    used = side === "right" ? x + len : x + 6
    marks.push({ i, x, text, side })
  }

  const h = hover === null ? null : bars[hover]
  const best = bars.reduce<number>((m, b, i) => (b.mini + b.nicotine > bars[m].mini + bars[m].nicotine ? i : m), 0)
  const sub = unit === "day" ? "By day" : unit === "week" ? `By week, ${dayText(r.from, { weekday: "long" })} to ${dayText(r.from + 6, { weekday: "long" })}` : `By month.${bars.some((b) => b.partial) ? " Faded bars aren’t full months." : ""}`
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2">
        <div className="space-y-1.5"><CardTitle>Sales trend</CardTitle><CardDescription>{sub}</CardDescription></div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#d8d1bf]">
          {r.types.map((v) => <span key={v} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: COLOR[v] }} />{TYPE[v]}</span>)}
        </div>
      </CardHeader>
      <CardContent>
        <div ref={box} className="w-full min-w-0">
          {w > 0 && (
            <svg width={w} height={base + 24} role="img" className="block touch-pan-y" onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)} aria-label={`Sales by ${unit}, ${rangeText(r.from, r.to)}. ${r.sales ? `Best ${unit}: ${usd0(bars[best].mini + bars[best].nicotine)}, ${bars[best].title}.` : "No sales."}`}>
              {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={w} y1={y(top * f)} y2={y(top * f)} stroke="var(--border)" /><text x={L - 8} y={y(top * f) + 4} textAnchor="end" fontSize={12} fill="var(--muted-foreground)">{usd0(top * f)}</text></g>)}
              {bars.map((b, i) => {
                const x = mid(i) - bw / 2, lit = hover === i, split = y(b.mini), gap = b.mini > 0 && b.nicotine > 0 ? 2 : 0
                return (
                  <g key={b.from} opacity={b.partial ? 0.6 : 1} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
                    <rect x={L + i * step} y={0} width={step} height={base} fill="transparent" />
                    <path d={barPath(x, bw, base, split, b.nicotine <= 0)} fill={(lit ? LIT : COLOR).mini} />
                    <path d={barPath(x, bw, split - gap, y(b.mini + b.nicotine), true)} fill={(lit ? LIT : COLOR).nicotine} />
                  </g>
                )
              })}
              {bars.map((b, i) => i % every === 0 && mid(i) + 20 < w + 4 && <text key={b.from} x={mid(i)} y={base + 18} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">{b.tick}</text>)}
              {marks.map((m) => (
                <g key={m.i} pointerEvents="none">
                  <line x1={m.x} x2={m.x} y1={14} y2={Math.max(16, y(bars[m.i].mini + bars[m.i].nicotine) - 4)} stroke="#fefdd3" strokeDasharray="3 4" opacity={0.7} /><circle cx={m.x} cy={10} r={4} fill="#fefdd3" />
                  {m.side && <text x={m.x + (m.side === "left" ? -9 : 9)} y={14} textAnchor={m.side === "left" ? "end" : "start"} fontSize={12} fontWeight={600} fill="#fefdd3">{m.text}</text>}
                </g>
              ))}
            </svg>
          )}
        </div>
        <p className="mt-1.5 min-h-10 text-xs text-muted-foreground md:min-h-5" aria-live="polite">
          {h ? <><b className="text-foreground">{usd2(h.mini + h.nicotine)}</b> · {h.title}{r.types.length > 1 && ` · mini markets ${usd2(h.mini)}, nicotine ${usd2(h.nicotine)}`}{h.opened.length > 0 && ` · opened: ${h.opened.join(", ")}`}</>
            : r.sales ? <><b className="text-foreground">Best {unit}: {usd0(bars[best].mini + bars[best].nicotine)}</b> · {bars[best].title}. {phone ? "Tap" : "Point at"} a bar for its numbers.</> : "No sales in this period."}
        </p>
      </CardContent>
    </Card>
  )
}

function Ranking({ d, r, v, slow, by, wide, className }: { d: SalesData; r: Report; v: Vertical; slow: boolean; by: Measure; /** Two columns of items: one type fills the page. */ wide: boolean; className?: string }) {
  const { rows, max, missingCost } = useMemo(() => rankItems(d, r, v, slow, by, r.types.length > 1 ? 6 : 10), [d, r, v, slow, by])
  const sub = slow ? (v === "nicotine" ? "In your machines now, fewest first" : "Sold in the last 13 weeks, fewest first")
    : { sales: "By sales, tax included", units: "By units sold", profit: "By profit after what you paid for the product" }[by]
  const notes = [
    slow && (v === "mini" ? "HaHa can’t tell us what’s on the shelf, so an item here may just be out of stock." : "VTM can’t tell us when an item was loaded, so a brand-new one shows here until it sells."),
    by === "profit" && "Profit is before card fees and the venue’s share.",
    by === "profit" && v === "mini" && "Sales from before this page was set up use the product cost from late December 2026.",
    missingCost && "Items with no cost on file are left out.",
  ].filter(Boolean)
  return (
    <Card className={className}>
      <CardHeader><CardTitle>{slow ? "Slowest" : "Best sellers"}: {TYPE[v]}</CardTitle><CardDescription>{sub}</CardDescription></CardHeader>
      <CardContent>
        {rows.length === 0 && <p className="text-sm text-muted-foreground">Nothing sold in this period.</p>}
        <ol className={cn("grid grid-cols-1 gap-x-8 gap-y-3", wide && "lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-5")}>
          {rows.map((x) => {
            const val = x.t[by]
            const bits = slow
              ? [by === "units" ? usd0(x.t.sales) + " in sales" : `${count(x.t.units, "unit")} sold`, x.last === null ? "no sales yet" : `last sold ${dayText(x.last)}`, x.inStock !== null && `${x.inStock} in machines now`]
              : [by === "units" ? `${usd0(x.t.sales)} in sales` : `${count(x.t.units, "unit")} sold`, r.was.length >= 10 && `${x.beforeUnits.toLocaleString("en-US")} ${r.during}`, by !== "profit" && !x.t.noCost && x.t.units > 0 && `${usd2(x.t.profit / x.t.units)} profit each`]
            return (
              <li key={x.key} className="min-w-0">
                <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 break-words font-semibold">{x.name}</span><b className="shrink-0 tabular-nums">{by === "units" ? val.toLocaleString("en-US") : usd0(val)}</b></div>
                <div className="my-1 h-1.5 rounded-r-[3px] bg-[#26231c]"><div className="h-full rounded-r-[3px]" style={{ width: `${val > 0 ? Math.max(1.5, (val / max) * 100) : 0}%`, background: COLOR[v] }} /></div>
                <p className="text-xs text-muted-foreground">{bits.filter(Boolean).join(" · ")}</p>
              </li>
            )
          })}
        </ol>
        {notes.length > 0 && <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">{notes.join(" ")}</p>}
      </CardContent>
    </Card>
  )
}

function Busy({ r, v, phone, className }: { r: Report; v: Vertical; phone: boolean; className?: string }) {
  const [box, w] = useWidth()
  const [on, setOn] = useState<[number, number] | null>(null)
  const b = useMemo(() => busyTimes(r, v), [r, v])
  const text = !b.n ? "No orders in this period." : b.n < 40 ? `Only ${plural(b.n, "order")} so far, too few to trust a pattern.`
    : `${b.day} is the busiest day (${share(b.dayShare)} of orders). The busiest three hours are ${hourText(b.from)} to ${hourText(b.to)} (${share(b.hoursShare)}).`
  // Phones get hours down and days across, so the squares stay big enough to tap.
  const L = phone ? 48 : 36, T = phone ? 20 : 0, gw = Math.max(1, (w - L) / (phone ? 7 : 24)), gh = phone ? 18 : 28
  const fill = (n: number) => HEAT[n ? Math.min(4, Math.ceil((n / b.max) * 4)) : 0]
  return (
    <Card className={className}>
      <CardHeader><CardTitle>Busy times: {TYPE[v]}</CardTitle><CardDescription className="text-foreground">{text}</CardDescription></CardHeader>
      <CardContent>
        <div ref={box} className="w-full min-w-0">
          {w > 0 && (
            <svg width={w} height={phone ? T + 24 * gh + 2 : 7 * gh + 22} role="img" aria-label={`${TYPE[v]} orders by day and hour. ${text}`} className="block touch-pan-y" onPointerLeave={(e) => e.pointerType === "mouse" && setOn(null)}>
              {WEEKDAYS.map((t, i) => phone ? <text key={t} x={L + (i + 0.5) * gw} y={12} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">{t.slice(0, 3)}</text>
                : <text key={t} x={0} y={i * gh + gh / 2 + 4} fontSize={12} fill="var(--muted-foreground)">{t.slice(0, 3)}</text>)}
              {Array.from({ length: 24 }, (_, h) => phone ? h % 2 === 0 && <text key={h} x={L - 8} y={T + h * gh + 13} textAnchor="end" fontSize={12} fill="var(--muted-foreground)">{hourText(h + 4)}</text>
                : h % 4 === 0 && <text key={h} x={L + h * gw + 1} y={7 * gh + 16} fontSize={12} fill="var(--muted-foreground)">{hourText(h + 4)}</text>)}
              {b.grid.flatMap((g, day) => g.map((n, h) => (
                <rect key={`${day}-${h}`} x={L + (phone ? day : h) * gw + 1} y={T + (phone ? h : day) * gh + 1} width={Math.max(1, gw - 2)} height={gh - 2} rx={3} fill={fill(n)}
                  stroke={on?.[0] === day && on[1] === h ? "#fefdd3" : "none"} onPointerEnter={() => setOn([day, h])} onPointerDown={() => setOn([day, h])} />
              )))}
            </svg>
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          <span aria-live="polite">{on ? `${plural(b.grid[on[0]][on[1]], "order")} · ${WEEKDAYS[on[0]]}${on[1] >= 20 ? " night" : ""}, ${hourText(on[1] + 4)} to ${hourText(on[1] + 5)}` : "After midnight counts as the night before."}</span>
          <span className="inline-flex items-center gap-[3px]"><span className="mr-1">Fewer</span>{HEAT.map((c) => <span key={c} className="h-2.5 w-3.5 rounded-[2px]" style={{ background: c }} />)}<span className="ml-1">More orders</span></span>
        </div>
      </CardContent>
    </Card>
  )
}

const TH = "border-b pb-2.5 text-right text-xs font-semibold text-muted-foreground first:text-left"
const TD = "border-b py-2.5 text-right align-top text-sm tabular-nums"

const LOST = "#e5684d"

function Months({ r }: { r: Report }) {
  const years = new Set(r.months.map((m) => dayText(m.start, { year: "numeric" }))).size > 1
  // About as tall as the trends beside it. The rest are a tap away.
  const [all, setAll] = useState(false)
  const rows = r.places.length === 1 ? 12 : Math.max(4, Math.ceil(r.places.length / 2) * 2 + 1)
  // Not worth a button to hide a month or two.
  const fit = r.months.length <= rows + 2 ? r.months.length : rows
  const months = all ? r.months : r.months.slice(0, fit)
  return (
    <Card>
      <CardHeader><CardTitle>Month by month</CardTitle><CardDescription>“Same locations” only counts places already open when the month before began, so new machines don’t hide a slowdown.</CardDescription></CardHeader>
      <CardContent>
        <table className="w-full table-fixed border-separate border-spacing-0 [&_tbody_tr:last-child>*]:border-b-0">
          <thead><tr><th scope="col" className={cn(TH, "w-[34%]")}>Month</th><th scope="col" className={TH}>Sales</th><th scope="col" className={TH}>Change</th><th scope="col" className={cn(TH, "w-[25%]")}>Same locations</th></tr></thead>
          <tbody>{months.map((m) => (
            <tr key={m.start}>
              <th scope="row" className={cn(TD, "text-left font-semibold")}>{dayText(m.start, { month: "long", ...(years ? { year: "numeric" } : {}) })}{m.note && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{m.note}</span>}</th>
              <td className={cn(TD, "font-bold")}>{usd0(m.sales)}</td><td className={TD}><Delta value={m.change} /></td><td className={TD}><Delta value={m.same} /></td>
            </tr>
          ))}</tbody>
        </table>
        {r.months.length > fit && <Button variant="outline" size="sm" className="mt-3" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${r.months.length} months`}</Button>}
      </CardContent>
    </Card>
  )
}

function Place({ r, x, pick }: { r: Report; x: Report["places"][number]; pick: () => void }) {
  const [box, w] = useWidth()
  const [on, setOn] = useState<number | null>(null)
  const H = 48, max = Math.max(1, ...x.weeks), step = Math.max(1, (w - 10) / 12)
  const px = (i: number) => 5 + i * step, py = (v: number) => H - 5 - (v / max) * (H - 11)
  const pts = x.weeks.map((v, i) => ({ v, i })).slice(x.first), end = on ?? 12
  const at = (e: React.PointerEvent<SVGSVGElement>) => setOn(Math.min(12, Math.max(x.first, Math.round((e.clientX - e.currentTarget.getBoundingClientRect().left - 5) / step))))
  return (
    <li className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <button type="button" onClick={pick} className="min-w-0 truncate text-left font-semibold normal-case tracking-normal text-primary underline underline-offset-4 max-md:-my-1 max-md:min-h-8">{x.l.name}</button>
        {x.old ? <Delta value={x.change} /> : <span className="shrink-0 text-xs text-muted-foreground">Opened {dayText(x.l.open)}</span>}
      </div>
      <div ref={box} className="w-full min-w-0">
        {w > 0 && (
          <svg width={w} height={H} role="img" className="block touch-pan-y" onPointerMove={at} onPointerDown={at} onPointerLeave={(e) => e.pointerType === "mouse" && setOn(null)} aria-label={`${x.l.name}, sales by week: ${pts.map((q) => usd0(q.v)).join(", ")}`}>
            <line x1={0} x2={w} y1={H - 5} y2={H - 5} stroke="var(--border)" />
            <polyline points={pts.map((q) => `${px(q.i)},${py(q.v)}`).join(" ")} fill="none" stroke={COLOR[x.l.v]} strokeWidth={2} strokeLinejoin="round" />
            <circle cx={px(end)} cy={py(x.weeks[end])} r={4} fill={(on === null ? COLOR : LIT)[x.l.v]} stroke="var(--card)" strokeWidth={2} />
          </svg>
        )}
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">{on === null ? <><b className="text-foreground">{usd0(x.sales)}</b> this period, {usd0(x.weeks[12])} last week</> : <><b className="text-foreground">{usd0(x.weeks[on])}</b>, week of {dayText(r.wk0 + on * 7)}</>}</p>
    </li>
  )
}

function Places({ r, pick }: { r: Report; pick: (id: string) => void }) {
  const old = r.places.filter((x) => x.change !== null), down = old.filter((x) => x.change! < 0).length
  return (
    <Card>
      <CardHeader><CardTitle>Every location’s trend</CardTitle><CardDescription>{old.length > 1 && <span className="text-foreground">{down === 0 ? "None" : down === old.length ? `All ${down}` : down} of the {old.length} older locations {down === 1 ? "is" : "are"} down over the last 4 weeks. </span>}Pick a name to see only that one.</CardDescription></CardHeader>
      <CardContent>
        <ul className="grid grid-cols-1 gap-x-7 gap-y-4 sm:grid-cols-2">{r.places.map((x) => <Place key={x.l.id} r={r} x={x} pick={() => pick(x.l.id)} />)}</ul>
        <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">Weekly sales for the 13 weeks to {dayText(r.to)}. The percent is the last 4 weeks against the 4 before. Each line has its own scale, so read size from the dollars.</p>
      </CardContent>
    </Card>
  )
}

function Movers({ d, r, wide }: { d: SalesData; r: Report; /** The two lists side by side. */ wide: boolean }) {
  const lists = useMemo(() => r.types.map((v) => ({ v, rows: movers(d, r, v, r.types.length > 1 ? 4 : 6) })), [d, r])
  const [on, setOn] = useState<string | null>(null)
  const all = lists.flatMap((l) => l.rows), drop = all.reduce<(typeof all)[number] | null>((m, x) => (x.diff < (m?.diff ?? 0) ? x : m), null)
  const x = all.find((q) => q.key === on) ?? drop
  return (
    <Card>
      <CardHeader><CardTitle>Rising and falling</CardTitle><CardDescription>Sales in the 4 weeks to {dayText(r.to)}, against the 4 before</CardDescription></CardHeader>
      <CardContent onPointerLeave={(e) => e.pointerType === "mouse" && setOn(null)}>
        {!all.length && <p className="text-sm text-muted-foreground">Needs a location that has been open at least 8 weeks.</p>}
        <div className={cn("grid grid-cols-1 gap-x-8 gap-y-4", wide && lists.length > 1 && "lg:grid-cols-2")}>
          {lists.filter((l) => l.rows.length).map(({ v, rows }) => {
            const max = Math.max(...rows.map((q) => Math.abs(q.diff)))
            return (
              <div key={v}>
                {lists.length > 1 && <h3 className="mb-1 font-sans text-xs font-semibold normal-case tracking-normal text-muted-foreground">{TYPE[v]}</h3>}
                <ul>{rows.map((q) => (
                  <li key={q.key} onPointerEnter={() => setOn(q.key)} onPointerDown={() => setOn(q.key)} className={cn("-mx-2 grid grid-cols-[minmax(0,1fr)_30%_3.5rem] items-center gap-2 rounded-md px-2 py-1 text-sm", on === q.key && "bg-secondary")}>
                    <span className="truncate font-semibold">{q.name}</span>
                    {/* Half the track for losses, half for gains, meeting at a line in the middle. */}
                    <span className="grid h-3.5 grid-cols-2" aria-hidden="true">
                      <span className="flex justify-end border-r border-[#57503f]">{q.diff < 0 && <span className="h-full rounded-l-[3px] bg-warning" style={{ width: `${(-q.diff / max) * 100}%` }} />}</span>
                      <span>{q.diff > 0 && <span className="block h-full rounded-r-[3px] bg-success" style={{ width: `${(q.diff / max) * 100}%` }} />}</span>
                    </span>
                    <span className={cn("text-right font-bold tabular-nums", q.diff > 0 ? "text-success" : "text-warning")}>{q.diff > 0 && "+"}{usd0(q.diff)}<span className="sr-only">, from {usd0(q.was)} to {usd0(q.now)}</span></span>
                  </li>
                ))}</ul>
              </div>
            )
          })}
        </div>
        {all.length > 0 && <p className="mt-4 min-h-14 border-t pt-3 text-xs text-muted-foreground" aria-live="polite">{x && <><b className="text-foreground">{on ? "" : "Biggest drop: "}{x.name}</b>, {usd0(x.was)} to {usd0(x.now)}. </>}Only counts locations open all 8 weeks, so a new machine can’t make an item look like it’s rising.</p>}
      </CardContent>
    </Card>
  )
}

function Unfinished({ d, r }: { d: SalesData; r: Report }) {
  const [box, w] = useWidth()
  const u = useMemo(() => unfinished(d, r), [d, r])
  const [on, setOn] = useState<number | null>(null)
  const { rows, worst, weeks } = u
  const top = Math.max(1, ...weeks.map((x) => x.visits)), step = Math.max(1, w / Math.max(1, weeks.length)), bw = Math.min(28, step * 0.62), roomy = step >= 48, H = roomy ? 190 : 120
  const h = (n: number) => (n / top) * (H - 18), skip = Math.ceil(46 / step), lost = rows.reduce((s, x) => s + x.none, 0)
  const key = [[LOST, "Left without buying"], [COLOR.nicotine, "Had trouble, then bought"], ["#3a352a", "Bought first time"]]
  return (
    <Card>
      <CardHeader><CardTitle>Unfinished purchases</CardTitle><CardDescription className="text-foreground">{!rows.length ? "No visits to a nicotine machine in this period." : worst ? `At ${worst.l.name}, ${worst.none} of ${plural(worst.visits, "visit")} ended with no sale.` : lost ? `Only ${plural(lost, "visit")} ended with no sale.` : "Every visit ended with a sale."}</CardDescription></CardHeader>
      {rows.length > 0 && <CardContent>
        <ul className="space-y-3">{rows.map((x) => (
          <li key={x.l.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span className="font-semibold">{x.l.name}</span><span className="text-xs text-muted-foreground"><b className="text-foreground">{x.none} of {x.visits.toLocaleString("en-US")}</b> left without buying{x.worth > 0 && `, about ${usd0(x.worth)}`}</span></div>
            <div className="mt-1 flex h-3 gap-0.5 overflow-hidden rounded-[3px]">{[x.none, x.retry, x.visits - x.none - x.retry].map((n, i) => n > 0 && <span key={i} className="h-full min-w-[3px]" style={{ flex: `${n} 1 0`, background: key[i][0] }} />)}</div>
          </li>
        ))}</ul>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#d8d1bf]">{key.map(([c, t]) => <span key={t} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: c }} />{t}</span>)}</div>
        {worst && <>
          <h3 className="mb-2 mt-5 font-sans text-sm font-semibold normal-case tracking-normal">{worst.l.name} by week: visits that ended with no sale</h3>
          <div ref={box} className="w-full min-w-0">
            {w > 0 && (
              <svg width={w} height={H + 20} role="img" className="block touch-pan-y" onPointerLeave={(e) => e.pointerType === "mouse" && setOn(null)} aria-label={`${worst.l.name}: ${weeks.map((x) => `week of ${dayText(x.from)}, ${x.none} of ${x.visits}`).join("; ")}`}>
                <line x1={0} x2={w} y1={H} y2={H} stroke="var(--border)" />
                {weeks.map((x, i) => {
                  const mid = (i + 0.5) * step, a = h(x.visits), b = h(x.none), ok = x.visits > x.none
                  return (
                    <g key={x.from} onPointerEnter={() => setOn(i)} onPointerDown={() => setOn(i)}>
                      <rect x={i * step} y={0} width={step} height={H + 20} fill="transparent" />
                      <path d={barPath(mid - bw / 2, bw, H, H - b, !ok)} fill={LOST} />
                      <path d={barPath(mid - bw / 2, bw, H - b - (x.none ? 2 : 0), H - a, true)} fill={on === i ? "#7a7159" : "#57503f"} />
                      {x.visits > 0 && (roomy || x.none > 0) && <text x={mid} y={H - a - 5} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--foreground)">{roomy ? `${x.none} of ${x.visits}` : x.none}</text>}
                      {(weeks.length - 1 - i) % skip === 0 && mid > 18 && <text x={Math.min(mid, w - 20)} y={H + 16} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">{dayText(x.from)}</text>}
                    </g>
                  )
                })}
              </svg>
            )}
          </div>
        </>}
        <p className="mt-3 border-t pt-3 text-xs text-muted-foreground" aria-live="polite">{on !== null && weeks[on] && <><b className="text-foreground">Week of {dayText(weeks[on].from)}: {weeks[on].none} of {plural(weeks[on].visits, "visit")} ended with no sale.</b> </>}Tries within 10 minutes of each other count as one visit. VTM doesn’t say why a purchase stopped: it could be the card, the ID check or a change of mind.</p>
      </CardContent>}
    </Card>
  )
}

export default function Sales() {
  const q = useData(loadSalesData)
  const phone = usePhone()
  const [f, setF] = useState<Filters>({ period: "13w", from: 0, to: 0, type: "both", locs: [] })
  const [slow, setSlow] = useState(false)
  const [by, setBy] = useState<Measure>("sales")
  const d = q.data
  const r = useMemo(() => d && buildReport(d, f), [d, f])

  // A new view starts with nothing pointed at.
  const view = `${f.period} ${f.from} ${f.to} ${f.type} ${f.locs}`
  const periods: [Exclude<Period, "custom">, string, string][] = [["7d", "Last 7 days", "7 days"], ["4w", "Last 4 weeks", "4 weeks"], ["13w", "Last 13 weeks", "13 weeks"], ["month", "This month", "This month"], ["last", "Last month", "Last month"], ["all", "All time", "All time"]]
  const types: [Filters["type"], string][] = [["both", "Both"], ...VERTICALS.map(([v, label, , short]): [Vertical, string] => [v, phone ? short : label])]
  // A venue with several machines gets a box of its own above them.
  const groups = useMemo(() => VERTICALS.flatMap(([v, title]): MultiGroup[] => {
    const ls = (d?.locs ?? []).filter((l) => l.v === v && matches(l, { type: f.type, locs: [] })), accounts = [...new Set(ls.map((l) => l.account))]
    const sets = accounts.map((a) => ({ name: a, ids: ls.filter((l) => l.account === a).map((l) => l.id) })).filter((x) => x.ids.length > 1).map((x) => ({ ...x, name: `${x.name}, all ${x.ids.length}` }))
    return ls.length ? [{ title, items: ls, sets }] : []
  }), [d, f.type])
  const picked = f.locs.length === 0 ? (phone ? "All" : "All locations")
    : groups.flatMap((g) => g.sets ?? []).find((x) => x.ids.length === f.locs.length && x.ids.every((id) => f.locs.includes(id)))?.name
      ?? (f.locs.length === 1 ? d?.locs.find((l) => l.id === f.locs[0])?.name ?? "" : `${f.locs.length} ${phone ? "places" : "locations"}`)
  const setType = (type: Filters["type"]) => setF({ ...f, type, locs: f.locs.filter((id) => d?.locs.some((l) => l.id === id && matches(l, { type, locs: [] }))) })

  return (
    <>
      <PageTitle title="Accounts" sub={`Sales include tax and leave out refunds.${d ? ` Counted through yesterday, ${dayText(d.end)}.` : ""}`} />
      <AccountTabs />
      {q.error && <LoadError message={q.error} retry={q.reload} />}
      {!d && !q.error && <div className="space-y-4"><Skeleton className="h-10" /><Skeleton className="h-28" /><Skeleton className="h-72" /></div>}
      {d && r && (
        <div className="space-y-4">
          <div className="flex min-w-0 items-center gap-2">
            <DateRangeFilter value={f.period} options={periods.map(([v, name]) => [v, name] as const)} wide={!phone} className="shrink-0"
              from={r.from <= r.to ? localDate(r.from) : undefined} to={r.from <= r.to ? localDate(r.to) : undefined} min={localDate(Math.min(d.end, ...d.locs.map((l) => l.open)))} max={localDate(d.end)}
              text={f.period === "custom" ? rangeText(f.from, f.to) : periods.find(([v]) => v === f.period)![phone ? 2 : 1]}
              hint={r.from > r.to ? "This month starts counting tomorrow." : `${rangeText(r.from, r.to)}, ${plural(r.to - r.from + 1, "day")}.${r.prev ? ` Compared with ${rangeText(...r.prev)}.` : ""}`}
              onPick={(period) => setF({ ...f, period })} onRange={(a, b) => setF({ ...f, period: "custom", from: dayOfLocal(a), to: dayOfLocal(b) })} />
            <FilterMenu label="Vertical" icon={f.type === "both" ? Layers : VerticalIcon[f.type]} active={f.type !== "both"} value={f.type} onPick={setType} options={types} text={f.type === "both" && !phone ? "Both verticals" : undefined} className="shrink-0" />
            <FilterMulti label="Locations" all="All locations" icon={MapPin} value={f.locs} groups={groups} text={picked} onPick={(locs) => setF({ ...f, locs })} />
          </div>
          {d.noMini && <p className="rounded-lg border border-dashed border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning">Mini market sales aren’t in yet, so this only shows nicotine machines. They load on the first hourly sync after the mini market SQL file is run.</p>}
          {r.locs.length === 0 ? <Card><CardContent><p className="text-sm text-muted-foreground">No sales to show yet.</p></CardContent></Card> : <>
            <Tiles r={r} />
            <Trend key={view} r={r} phone={phone} />
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 pt-2">
              <h2 className="text-xl">What sells and when</h2>
              <div className="flex gap-2">
                <FilterMenu label="Show" icon={slow ? TrendingDown : TrendingUp} value={slow ? "slow" : "best"} onPick={(v) => setSlow(v === "slow")} options={[["best", "Best sellers"], ["slow", "Slowest"]]} />
                <FilterMenu label="Rank by" icon={ArrowDownWideNarrow} value={by} onPick={setBy} options={[["sales", "By sales"], ["units", "By units"], ["profit", "By profit"]]} />
              </div>
            </div>
            {/* Phones read type by type; wide screens put the two lists side by side, then the two time charts. One type alone gets full-width cards. */}
            <div className={cn("grid grid-cols-1 gap-4", r.types.length > 1 && "lg:grid-cols-2")}>
              {r.types.map((v, i) => [
                <Ranking key={`${v}-items`} d={d} r={r} v={v} slow={slow} by={by} wide={r.types.length === 1} className={r.types.length > 1 ? (i ? "lg:order-2" : "lg:order-1") : ""} />,
                <Busy key={`${v}-times-${view}`} r={r} v={v} phone={phone} className={r.types.length > 1 ? (i ? "lg:order-4" : "lg:order-3") : ""} />,
              ])}
            </div>
            {/* What changed, and what got away. A mini market view has no unfinished purchases to show. */}
            <div className={cn("grid grid-cols-1 gap-4", r.types.includes("nicotine") && "lg:grid-cols-2")}>
              <Movers key={`m ${view}`} d={d} r={r} wide={!r.types.includes("nicotine")} />
              {r.types.includes("nicotine") && <Unfinished key={`u ${view}`} d={d} r={r} />}
            </div>
            <div className={cn("grid grid-cols-1 gap-4", r.places.length > 1 && "lg:grid-cols-2")}>
              {r.places.length > 1 && <Places key={`p ${view}`} r={r} pick={(id) => setF({ ...f, locs: [id] })} />}
              <Months r={r} />
            </div>
          </>}
        </div>
      )}
    </>
  )
}
