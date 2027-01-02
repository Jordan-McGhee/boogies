// Completed: what's come off Boogie's To Do and the records behind it. Owner only.
import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { CircleCheck, FileText, ListChecks, ListFilter, MessageSquareHeart, Receipt, RotateCcw, Search, BellRing } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { FilterMenu } from "@/ops/components/Filters"
import { Pager } from "@/ops/components/Paged"
import { useData } from "@/ops/lib/api"
import { loadCompleted, type DoneItem, type DoneKind } from "@/ops/lib/completed"
import { addDays, fullDate, longDate, today } from "@/ops/lib/format"
import { usePaged } from "@/ops/lib/paged"
import { p } from "@/ops/lib/paths"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Input } from "@/ops/ui/input"
import { Skeleton } from "@/ops/ui/skeleton"

const ICON: Record<DoneKind, typeof Receipt> = { task: ListChecks, reminder: BellRing, bill: Receipt, request: MessageSquareHeart, statement: FileText }
const KINDS = [["all", "Everything"], ["task", "My tasks"], ["reminder", "Account reminders"], ["bill", "Bills paid"], ["request", "Customer requests"], ["statement", "Venue statements"]] as const
const dayName = (d: string) => (d === today() ? "Today" : d === addDays(today(), -1) ? "Yesterday" : d.slice(0, 4) === today().slice(0, 4) ? longDate(d) : fullDate(d))

export default function Completed() {
  const data = useData(loadCompleted)
  const [params] = useSearchParams()
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>(() => KINDS.find(([k]) => k === params.get("show"))?.[0] ?? "all")
  const [q, setQ] = useState("")
  const find = q.trim().toLowerCase()
  const items = (data.data?.items ?? []).filter((i) => (kind === "all" || i.kind === kind) && (!find || `${i.title} ${i.sub}`.toLowerCase().includes(find)))
  const pg = usePaged(items, 50, `${kind}|${find}`)
  const days = [...new Set(pg.rows.map((i) => i.day))]

  const putBack = async (i: DoneItem) => {
    try { await i.putBack!(); await data.reload(); toast.success("Back on your To Do", { description: i.title }) }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }

  return (
    <>
      <PageTitle title="Completed" sub="Everything you've finished, newest first." />
      <div className="mb-4 flex gap-2">
        <FilterMenu label="Show" value={kind} options={KINDS} onPick={setKind} icon={ListFilter} active={kind !== "all"} className="shrink-0" />
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search completed items" className="h-9 pl-9" />
        </div>
      </div>
      {data.error && <LoadError message={data.error} retry={data.reload} />}
      {!!data.data?.missing.length && <p className="mb-4 text-sm text-warning">Couldn't load {data.data.missing.join(", ")}. The rest is below. <button type="button" onClick={data.reload} className="font-semibold normal-case tracking-normal underline underline-offset-4">Try again</button></p>}
      <Card className="py-4 md:py-5">
        <CardContent>
          {data.loading && !data.data && <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-10" />)}</div>}
          {data.data && !items.length && <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><CircleCheck className="size-4" />{find || kind !== "all" ? "Nothing matches." : "Nothing completed yet."}</p>}
          {days.map((d) => (
            <section key={d} className="mb-4 last:mb-0">
              <h2 className="text-2xs font-bold tracking-widest text-muted-foreground">{dayName(d)}</h2>
              <ul className="divide-y">
                {pg.rows.filter((i) => i.day === d).map((i) => {
                  const Icon = ICON[i.kind]
                  const text = <><span className="block break-words text-sm font-semibold">{i.title}</span><span className="block text-xs text-muted-foreground">{i.sub}</span></>
                  return (
                    <li key={i.key} className="flex items-center gap-3 py-2.5">
                      <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                      {i.to ? <Link to={p(i.to)} className="min-w-0 flex-1 hover:text-primary">{text}</Link> : <div className="min-w-0 flex-1">{text}</div>}
                      {i.putBack && <Button size="sm" variant="outline" aria-label={`Put back: ${i.title}`} onClick={() => putBack(i)}><RotateCcw /> Put back</Button>}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          <Pager {...pg} />
        </CardContent>
      </Card>
    </>
  )
}
