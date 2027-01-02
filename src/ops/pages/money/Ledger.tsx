import { useMemo, useState } from "react"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { Pager } from "@/ops/components/Paged"
import { PAGE_SIZE, usePaged } from "@/ops/lib/paged"
import { Link, useSearchParams } from "react-router-dom"
import { Landmark, Download, Lock, Plus } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { plural, shortDate, today, tsDay } from "@/ops/lib/format"
import { p } from "@/ops/lib/paths"
import { addTxn, BOOKS_START, catKind, closedMonths, listOld, listTxns, monthShort, needsAttention, updateTxn, usd, type Receipt, type Txn } from "@/ops/lib/money"
import { useData } from "@/ops/lib/api"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Spinner } from "@/ops/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ops/ui/table"
import { FilterMenu } from "@/ops/components/Filters"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"
import { CatSelect } from "./parts"
import { LineReceipt, LineReceiptPanels } from "./LineReceipt"
import { useMoney } from "@/ops/lib/moneyUi"

const SHOW = [["all", "Everything"], ["needs", "Needs you"], ["check", "To check"], ["in", "Money in"], ["out", "Money out"]] as const
const BEFORE = `Before ${shortDate(BOOKS_START)}`

export default function Ledger() {
  const { d, reload } = useMoney()
  const [params, setParams] = useSearchParams()
  const f = params.get("show") ?? "all"
  const setF = (v: string) => setParams(v === "all" ? {} : { show: v }, { replace: true })
  const [acct, setAcct] = useState("")
  const [month, setMonth] = useState("")
  const [cat, setCatF] = useState("")
  const [q, setQ] = useState("")
  const [line, setLine] = useState<Txn | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const closed = useData(closedMonths)
  // Lines from before the books start load only when they're asked for.
  const old = useData(() => (f === "before" ? listOld() : Promise.resolve(null)), [f, d])
  const att = new Set(needsAttention(d.txns, d.cats).map((t) => t.id))
  const check = new Set(d.updates.map((u) => u.txn_id))
  const base = f === "before" ? old.data ?? [] : d.txns
  const months = [...new Set(base.map((t) => t.posted_on.slice(0, 7)))].sort().reverse()
  const rows = base.filter((t) => (!acct || t.account_id === acct) && (!month || t.posted_on.startsWith(month)) && (!cat || (cat === "none" ? !t.category_id : t.category_id === cat))
    && (f === "needs" ? att.has(t.id) : f === "check" ? check.has(t.id) : f === "in" ? t.amount > 0 : f === "out" ? t.amount < 0 : true)
    && (!q || `${t.description} ${t.counterparty ?? ""}`.toLowerCase().includes(q.toLowerCase())))
  const paged = usePaged(rows, PAGE_SIZE, `${f}|${acct}|${month}|${cat}|${q}`)
  const acctName = (id: string) => d.accounts.find((a) => a.id === id)?.name ?? ""
  const isClosed = (day: string) => closed.data?.has(day.slice(0, 7) + "-01") ?? false
  const todo = d.updates.length + d.receipts.filter((r) => r.status === "review").length
  const files = new Map(d.statements.map((s) => [s.id, s]))
  const source = (t: Txn) => {
    if (t.source === "mercury") return "Bank"
    if (t.source !== "statement") return t.source === "trips" ? "Trips" : "Typed in"
    const s = files.get(t.statement_id ?? "")
    return s ? `${s.kind === "screen" ? "Screenshot" : "Statement"}, ${shortDate(s.as_of ?? s.period_end ?? tsDay(s.created_at))}` : "Statement"
  }

  const setCat = async (t: Txn, id: string | null) => {
    try {
      await updateTxn(t.id, { category_id: id, personal: id === "owner_draw" })
      // The same store shows up again and again in old lines, so offer to sort the rest in one tap.
      const who = (x: Txn) => (x.counterparty || x.description).toLowerCase().replace(/[^a-z ]+/g, " ").trim().split(/\s+/).slice(0, 2).join(" ")
      const same = id && who(t) ? base.filter((x) => x.id !== t.id && !x.category_id && who(x) === who(t) && Math.sign(x.amount) === Math.sign(t.amount) && !isClosed(x.posted_on)) : []
      if (same.length) toast(`${same.length} more from ${t.counterparty || t.description}`, { duration: 10000, action: { label: "Same for all", onClick: async () => {
        try { for (const x of same) await updateTxn(x.id, { category_id: id, personal: id === "owner_draw" }); toast.success(`${same.length} more sorted`) }
        catch (e) { toast.error("Couldn't save them all", { description: e instanceof Error ? e.message : String(e) }) }
        await reload()
      } } })
      await reload()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }

  return (
    <div className="space-y-5">
      {todo > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-primary/10 px-4 py-3">
          <p className="text-sm"><b>{plural(todo, "update")} to check off.</b> They already count in your plan.</p>
          <Button asChild><Link to={p("/money/check")}>Check them off</Link></Button>
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Ledger</CardTitle>
          <CardDescription>{f === "before" ? "Bank lines from before your books start that were never sorted. They don't change today's plan." : "Every dollar once, with where it came from. Last 120 days."}</CardDescription>
          <CardAction className="flex gap-2"><AddLine /><TaxExport /></CardAction>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <FilterMenu label="Show" active={f !== "all"} value={f} onPick={setF} options={[...SHOW.map(([v, l]) => [v, v === "needs" ? `${l} (${att.size})` : v === "check" ? `${l} (${d.updates.filter((u) => u.txn_id).length})` : l] as const), ["before", BEFORE]]} />
            <FilterMenu label="Account" icon={Landmark} active={!!acct} value={acct} onPick={setAcct} options={[["", "All accounts"], ...d.accounts.map((a) => [a.id, a.name] as const)]} />
            <FilterMenu ordered label="Month" active={!!month} value={month} onPick={setMonth} options={[["", "All months"], ...months.map((m) => [m, `${monthShort(m + "-01")} ${m.slice(0, 4)}`] as const)]} />
            <FilterMenu label="Category" active={!!cat} value={cat} onPick={setCatF} options={[["", "All categories"], ["none", "No category"], ...d.cats.map((c) => [c.id, c.label] as const)]} />
            <Input aria-label="Search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-40" />
            {!!closed.data?.size && <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="size-3.5" /> Closed months are locked</span>}
          </div>
          {old.error && <p className="text-sm text-destructive">{old.error}</p>}
          {!rows.length && <p className="py-6 text-center text-sm text-muted-foreground">{f === "before" && !old.data ? "Loading" : base.length || f === "before" ? "Nothing matches." : "No lines yet. Connect Mercury and drop a card screenshot to start."}</p>}
          {!!rows.length && (
            <div>
              <Table>
                <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>What</TableHead><TableHead className="hidden lg:table-cell">Account</TableHead><TableHead className="hidden md:table-cell">Category</TableHead><TableHead className="hidden lg:table-cell">Source</TableHead><TableHead className="hidden lg:table-cell">Receipt</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                <TableBody>
                  {paged.rows.map((t) => {
                    const locked = isClosed(t.posted_on)
                    const cats = locked ? <Badge className="bg-muted font-normal text-foreground"><Lock className="size-3" /> {d.cats.find((c) => c.id === t.category_id)?.label ?? "No category"}</Badge>
                      : <CatSelect cats={d.cats} value={t.category_id} onChange={(v) => setCat(t, v)} className={cn("h-8 max-w-52 text-xs", !t.category_id && "border-warning text-warning")} />
                    const miss = att.has(t.id) && !!t.category_id
                    const rec = <LineReceipt t={t} locked={locked} missing={miss} onAdd={() => setLine(t)} onOpen={setReceipt} />
                    return (
                      <TableRow key={t.id} className={cn(t.personal && "opacity-60")}>
                        <TableCell className="whitespace-nowrap align-top text-muted-foreground md:align-middle">{shortDate(t.posted_on)}</TableCell>
                        <TableCell className="max-w-44 md:max-w-64">
                          <p className="flex items-center gap-2 font-medium"><span className="truncate" title={t.description}>{t.counterparty || t.description}</span>{check.has(t.id) && <Link to={p("/money/check")} className="shrink-0 rounded border border-warning px-1 text-2xs font-semibold text-warning">To check</Link>}</p>
                          <p className="truncate text-2xs text-muted-foreground"><span className="lg:hidden">{acctName(t.account_id)}, {source(t)}</span>{t.pending && <span className="max-lg:before:content-['._']">Pending</span>}{t.notes && <span className="max-lg:before:content-['._']">{t.notes}</span>}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 lg:hidden"><div className="md:hidden">{cats}</div>{rec}</div>
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap lg:table-cell">{acctName(t.account_id)}</TableCell>
                        <TableCell className="hidden md:table-cell">{cats}</TableCell>
                        <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">{source(t)}</TableCell>
                        <TableCell className="hidden lg:table-cell">{rec}</TableCell>
                        <TableCell className={cn("whitespace-nowrap text-right align-top tabular-nums md:align-middle", t.amount > 0 && "text-success")}>{t.amount > 0 ? "+" : ""}{usd(t.amount, true)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              <Pager {...paged} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">Card payments from Mercury are transfers, not costs, so nothing counts twice. "Owner draw / personal" keeps a line out of business costs. Lines marked "To check" count until you fix them or take them out.</p>
        </CardContent>
      </Card>
      <LineReceiptPanels line={line} receipt={receipt} onLine={setLine} onReceipt={setReceipt} />
    </div>
  )
}

function AddLine() {
  const { d, reload } = useMoney()
  const [open, setOpen] = useState(false)
  const [v, setV] = useState({ account_id: "", posted_on: today(), description: "", amount: "", out: true, category_id: null as string | null })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const amt = Math.abs(Number(v.amount))
    if (!v.account_id || !v.description.trim() || !amt) return
    setBusy(true)
    try { await addTxn({ account_id: v.account_id, posted_on: v.posted_on, description: v.description.trim(), amount: v.out ? -amt : amt, category_id: v.category_id }); setOpen(false); toast.success("Line added"); await reload() }
    catch (e) { toast.error("Couldn't add", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus /> Line</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add a ledger line</DialogTitle><DialogDescription>For cash, checks, or anything no feed covers.</DialogDescription></DialogHeader>
          <div className="grid gap-3">
            <SelectMenu aria-label="Account" value={v.account_id} onChange={(e) => setV({ ...v, account_id: e.target.value })}>
              <option value="">Pick an account</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </SelectMenu>
            <Input type="date" aria-label="Date" value={v.posted_on} onChange={(e) => setV({ ...v, posted_on: e.target.value })} />
            <Input placeholder="Description" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
            <div className="flex gap-2">
              <ToggleGroup type="single" value={v.out ? "out" : "in"} onValueChange={(x) => x && setV({ ...v, out: x === "out" })} className="rounded-lg border p-0.5">
                <ToggleGroupItem value="out" className="h-8 px-2.5">Money out</ToggleGroupItem>
                <ToggleGroupItem value="in" className="h-8 px-2.5">Money in</ToggleGroupItem>
              </ToggleGroup>
              <Input inputMode="decimal" placeholder="Amount" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />
            </div>
            <CatSelect cats={d.cats} value={v.category_id} onChange={(c) => setV({ ...v, category_id: c })} />
          </div>
          <DialogFooter><Button onClick={save} disabled={busy}>{busy && <Spinner />} Add line</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Year's ledger as CSV, plus a category summary, for taxes. */
function TaxExport() {
  const { d } = useMoney()
  const [busy, setBusy] = useState(false)
  const years = useMemo(() => { const y = new Date().getFullYear(); return [y, y - 1] }, [])
  const [open, setOpen] = useState(false)
  const run = async (year: number) => {
    setBusy(true)
    try {
      const txns = await listTxns(`${year}-01-01`, `${year}-12-31`)
      const kind = catKind(d.cats)
      const label = new Map(d.cats.map((c) => [c.id, c.label]))
      const acct = new Map(d.accounts.map((a) => [a.id, a.name]))
      const esc = (s: unknown) => `"${String(s ?? "").replaceAll('"', '""')}"`
      const lines = [["Date", "Account", "Description", "Counterparty", "Amount", "Category", "Type", "Personal", "Has receipt", "Notes"].join(",")]
      for (const t of [...txns].reverse()) lines.push([t.posted_on, acct.get(t.account_id), t.description, t.counterparty, t.amount.toFixed(2), label.get(t.category_id ?? "") ?? "Uncategorized", kind.get(t.category_id ?? "") ?? "", t.personal ? "yes" : "", t.receipt_id ? "yes" : "", t.notes].map(esc).join(","))
      lines.push("", "Summary by category (business only)", "Category,Type,Total")
      const sum = new Map<string, number>()
      for (const t of txns) if (!t.personal) sum.set(t.category_id ?? "", (sum.get(t.category_id ?? "") ?? 0) + t.amount)
      for (const [id, v] of [...sum].sort((a, b) => a[1] - b[1])) lines.push([label.get(id) ?? "Uncategorized", kind.get(id) ?? "", v.toFixed(2)].map(esc).join(","))
      const blob = new Blob([lines.join("\n")], { type: "text/csv" })
      const a = document.createElement("a")
      a.href = URL.createObjectURL(blob); a.download = `boogies-ledger-${year}.csv`; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      setOpen(false)
    } catch (e) { toast.error("Couldn't export", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Download /> Tax export</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Export the books</DialogTitle><DialogDescription>A CSV of every line for the year with a total per category. Opens in Excel or Google Sheets, and it's what a CPA or tax software will ask for.</DialogDescription></DialogHeader>
          <div className="flex gap-2">{years.map((y) => <Button key={y} variant="outline" disabled={busy} onClick={() => run(y)}>{busy ? <Spinner /> : <Download />} {y}</Button>)}</div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked disabled /> Includes personal lines, marked, so the totals can be checked</label>
        </DialogContent>
      </Dialog>
    </>
  )
}
