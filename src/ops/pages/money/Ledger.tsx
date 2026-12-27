import { useEffect, useMemo, useRef, useState } from "react"
import { AiTag } from "@/ops/components/Ai"
import { Pager } from "@/ops/components/Paged"
import { PAGE_SIZE, usePaged } from "@/ops/lib/paged"
import { Download, FileUp, Lock, Paperclip, Plus } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { shortDate, today, when } from "@/ops/lib/format"
import { addStatement, addTxn, catKind, closedMonths, confirmStatement, listTxns, needsAttention, statementsDue, updateTxn, usd, type Statement, type StatementLine, type Txn } from "@/ops/lib/money"
import { useData } from "@/ops/lib/api"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/ops/ui/sheet"
import { Spinner } from "@/ops/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ops/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"
import { CatSelect } from "./parts"
import { selectCls, useMoney } from "@/ops/lib/moneyUi"

export default function Ledger() {
  const { d, reload } = useMoney()
  const [f, setF] = useState("all")
  const [acct, setAcct] = useState("")
  const [q, setQ] = useState("")
  const closed = useData(closedMonths)
  const att = new Set(needsAttention(d.txns, d.cats).map((t) => t.id))
  const rows = d.txns.filter((t) => (!acct || t.account_id === acct)
    && (f === "all" || (f === "needs" ? att.has(t.id) : f === "in" ? t.amount > 0 : t.amount < 0))
    && (!q || `${t.description} ${t.counterparty ?? ""}`.toLowerCase().includes(q.toLowerCase())))
  const paged = usePaged(rows, PAGE_SIZE, `${f}|${acct}|${q}`)
  const acctName = (id: string) => d.accounts.find((a) => a.id === id)?.name ?? ""
  const isClosed = (day: string) => closed.data?.has(day.slice(0, 7) + "-01") ?? false

  const setCat = async (t: Txn, id: string | null) => {
    try { await updateTxn(t.id, { category_id: id, personal: id === "owner_draw" }); await reload() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }

  useEffect(() => { if (window.location.hash === "#statements") document.getElementById("statements")?.scrollIntoView({ behavior: "smooth" }) }, [])

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Ledger</CardTitle>
          <CardDescription>Every dollar in and out, from every account. This is your books. Last 120 days shown.</CardDescription>
          <CardAction className="flex gap-2"><AddLine /><TaxExport /></CardAction>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup type="single" size="sm" value={f} onValueChange={(v) => v && setF(v)} className="rounded-lg border p-0.5">
              {[["all", "All"], ["needs", `Needs you · ${att.size}`], ["in", "Money in"], ["out", "Money out"]].map(([v, l]) => <ToggleGroupItem key={v} value={v} className="h-7 px-2.5 text-[11px] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{l}</ToggleGroupItem>)}
            </ToggleGroup>
            <select aria-label="Account" className={selectCls} value={acct} onChange={(e) => setAcct(e.target.value)}>
              <option value="">All accounts</option>
              {d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <Input aria-label="Search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-40" />
            {!!closed.data?.size && <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="size-3.5" /> Closed months are locked</span>}
          </div>
          {!rows.length && <p className="py-6 text-center text-sm text-muted-foreground">{d.txns.length ? "Nothing matches." : "No lines yet. Connect Mercury and upload a card statement to start."}</p>}
          {!!rows.length && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Description</TableHead><TableHead className="hidden md:table-cell">Account</TableHead><TableHead>Category</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                <TableBody>
                  {paged.rows.map((t) => {
                    const locked = isClosed(t.posted_on)
                    return (
                      <TableRow key={t.id} className={cn(t.personal && "opacity-60")}>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{shortDate(t.posted_on)}</TableCell>
                        <TableCell className="max-w-72">
                          <p className="truncate font-medium" title={t.description}>{t.counterparty || t.description}{t.receipt_id && <Paperclip className="ml-1.5 inline size-3.5 text-muted-foreground" aria-label="Has receipt" />}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {t.source === "mercury" ? "Mercury" : t.source === "statement" ? "Statement" : "Typed in"}{t.pending && " · pending"}{t.notes && ` · ${t.notes}`}
                            {att.has(t.id) && <span className="ml-2 font-semibold text-warning">{t.category_id ? "No receipt" : "Pick a category"}</span>}
                          </p>
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap md:table-cell">{acctName(t.account_id)}</TableCell>
                        <TableCell>{locked ? <Badge className="bg-muted font-normal text-foreground"><Lock className="size-3" /> {d.cats.find((c) => c.id === t.category_id)?.label ?? "Uncategorized"}</Badge>
                          : <CatSelect cats={d.cats} value={t.category_id} onChange={(v) => setCat(t, v)} className={cn("h-8 max-w-52 text-xs", !t.category_id && "border-warning text-warning")} />}</TableCell>
                        <TableCell className={cn("whitespace-nowrap text-right tabular-nums", t.amount > 0 && "text-success")}>{t.amount > 0 ? "+" : ""}{usd(t.amount, true)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              <Pager {...paged} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">Card payments from Mercury are transfers, not costs, so nothing counts twice. Picking "Owner draw / personal" keeps a line out of business costs.</p>
        </CardContent>
      </Card>
      <Feeds />
    </div>
  )
}

function Feeds() {
  const { d, reload } = useMoney()
  const input = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState<Statement | null>(null)
  const due = statementsDue(d.accounts, d.statements)
  const reading = d.statements.some((s) => s.status === "reading")
  useEffect(() => {
    if (!reading) return
    const id = setInterval(() => { void reload() }, 6000)
    return () => clearInterval(id)
  }, [reading, reload])

  const upload = async (file: File | undefined) => {
    if (!file || !target) return
    setBusy(target)
    try { await addStatement(target, file); toast.success("Statement uploaded", { description: "Reading it now. It'll be ready to check in a minute or two." }); await reload() }
    catch (e) { toast.error("Couldn't upload", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(null) }
  }
  return (
    <Card id="statements">
      <CardHeader>
        <CardTitle>Feeds & statements</CardTitle>
        <CardDescription>Mercury updates every hour. Cards update when you upload a statement (PDF or CSV).</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        <input ref={input} type="file" accept="application/pdf,text/csv,.csv,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void upload(f) }} />
        {d.accounts.map((a) => {
          const s = due.find((x) => x.account.id === a.id)
          const pending = d.statements.filter((x) => x.account_id === a.id && ["reading", "review", "error"].includes(x.status))
          return (
            <div key={a.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className={cn("size-2 rounded-full", a.feed === "mercury" ? (a.balance_updated_at ? "bg-success" : "bg-warning") : s?.late ? "bg-warning" : "bg-success")} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{a.name}{a.is_personal && <span className="ml-2 text-xs font-normal text-warning">personal card</span>}</p>
                <p className="text-xs text-muted-foreground">
                  {a.feed === "mercury" ? `Live from Mercury${a.balance_updated_at ? ` · ${when(a.balance_updated_at)}` : " · not synced yet"}` : a.feed === "statement" ? `Statements · ${s?.last ? `last one ended ${shortDate(s.last)}` : "none yet"}` : "Typed in"}
                  {a.balance !== null && ` · ${a.kind === "bank" || a.kind === "processor" ? "balance" : "owed"} ${usd(a.balance, true)}`}
                </p>
                {pending.map((p) => (
                  <button key={p.id} type="button" onClick={() => p.status !== "reading" && setOpen(p)} className="mt-1 flex items-center gap-2 text-xs font-semibold normal-case tracking-normal text-primary underline underline-offset-2">
                    {p.status === "reading" ? <><Spinner className="size-3" /> Reading statement…</> : p.status === "error" ? `Couldn't read a statement: ${p.error ?? ""}` : `Statement ready to check (${(p.lines ?? []).length} lines)`}
                  </button>
                ))}
              </div>
              {a.feed !== "mercury" && (
                <Button size="sm" variant="outline" disabled={busy === a.id} onClick={() => { setTarget(a.id); input.current?.click() }}>{busy === a.id ? <Spinner /> : <FileUp />} Upload</Button>
              )}
            </div>
          )
        })}
        {!d.accounts.length && <p className="py-3 text-sm text-muted-foreground">No accounts yet. Mercury's appear after the first sync; add cards and loans on Bills & debt.</p>}
      </CardContent>
      <StatementSheet s={open} onClose={() => setOpen(null)} onSaved={async () => { setOpen(null); await reload() }} />
    </Card>
  )
}

function StatementSheet({ s, onClose, onSaved }: { s: Statement | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { d } = useMoney()
  const [lines, setLines] = useState<StatementLine[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { setLines(s?.lines ?? []) }, [s])
  if (!s) return <Sheet open={false} />
  const fresh = lines.filter((l) => !l.already)
  const save = async () => {
    setBusy(true)
    try { const n = await confirmStatement(s, lines); const open = fresh.filter((l) => !l.category_id).length
      const spent = fresh.reduce((t, l) => t + (l.amount < 0 ? -l.amount : 0), 0)
      toast.success(`${n} lines added to the ledger`, { description: [`${usd(spent, true)} in new charges.`, open ? `${open} need a category (in Needs you).` : "All categorized.", s.closing_balance !== null ? `Balance set to ${usd(s.closing_balance, true)}.` : ""].filter(Boolean).join(" "), duration: 10000 }); await onSaved() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="font-heading text-2xl uppercase">{d.accounts.find((a) => a.id === s.account_id)?.name} statement</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-x-2"><AiTag />{s.period_start && s.period_end ? `${shortDate(s.period_start)} to ${shortDate(s.period_end)}` : "Period not found"} · closing balance {usd(s.closing_balance, true)} · {fresh.length} new, {lines.length - fresh.length} already in the ledger</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-8">
          <div className="divide-y rounded-lg border">
            {lines.map((l, i) => (
              <div key={i} className={cn("flex flex-wrap items-center gap-2 px-3 py-2 text-sm", l.already && "opacity-50")}>
                <span className="w-14 text-muted-foreground">{shortDate(l.date)}</span>
                <span className="min-w-0 flex-1 truncate" title={l.description}>{l.description}</span>
                {l.already ? <Badge className="bg-muted text-muted-foreground">already in</Badge>
                  : <CatSelect cats={d.cats} value={l.category_id} onChange={(v) => setLines(lines.map((x, k) => k === i ? { ...x, category_id: v } : x))} className="h-7 w-44 text-xs" />}
                <span className={cn("w-24 text-right tabular-nums", l.amount > 0 && "text-success")}>{usd(l.amount, true)}</span>
              </div>
            ))}
          </div>
          <Button className="w-full" disabled={busy || !fresh.length} onClick={save}>{busy ? <Spinner /> : null} Add {fresh.length} lines to the ledger</Button>
        </div>
      </SheetContent>
    </Sheet>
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
            <select aria-label="Account" className={selectCls} value={v.account_id} onChange={(e) => setV({ ...v, account_id: e.target.value })}>
              <option value="">Pick an account</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <Input type="date" aria-label="Date" value={v.posted_on} onChange={(e) => setV({ ...v, posted_on: e.target.value })} />
            <Input placeholder="Description" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
            <div className="flex gap-2">
              <ToggleGroup type="single" value={v.out ? "out" : "in"} onValueChange={(x) => x && setV({ ...v, out: x === "out" })} className="rounded-lg border p-0.5">
                <ToggleGroupItem value="out" className="h-8 px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Money out</ToggleGroupItem>
                <ToggleGroupItem value="in" className="h-8 px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Money in</ToggleGroupItem>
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
