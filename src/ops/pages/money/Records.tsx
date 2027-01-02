// Records: every file by the account it belongs to, last added first, and the doors to everything else.
import { useState } from "react"
import { Link } from "react-router-dom"
import { ChevronRight } from "lucide-react"
import { toast } from "sonner"
import { useData } from "@/ops/lib/api"
import { closeSteps, loadClose } from "@/ops/lib/closing"
import { plural, shortDate, today, tsDay } from "@/ops/lib/format"
import { addMonths, BOOKS_START, countOld, listProducts, monthLabel, monthStart, receiptAccounts, setReceiptAccount, usd, type Receipt, type Statement } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { openFile } from "@/ops/lib/openFile"
import { p } from "@/ops/lib/paths"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { ReceiptSheet } from "./Receipts"

type FileRow = { id: string; added: string; title: string; sub: string; right: string; needs: boolean; st?: Statement; rc?: Receipt }
const SHOW = 4

export default function Records() {
  const { d, reload } = useMoney()
  const t = today()
  const last = addMonths(monthStart(t), -1)
  const close = useData(() => loadClose(d, last), [d, last])
  const old = useData(countOld, [d])
  const paidBy = useData(receiptAccounts, [d])
  const products = useData(listProducts)
  const [all, setAll] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Receipt | null>(null)
  const [sorting, setSorting] = useState(false)
  const left = close.data ? (close.data.closedAt ? 0 : closeSteps(close.data).filter((s) => !s.done).length) : null
  const month = monthLabel(last).split(" ")[0]

  // A receipt goes with the account picked for it, else the charge it matches, else the card number on it.
  const acctOf = (r: Receipt) => r.account_id ?? paidBy.data?.get(r.id) ?? (r.card_last4 ? d.accounts.find((a) => a.last4 === r.card_last4)?.id : undefined) ?? null
  const rows = new Map<string | null, FileRow[]>()
  const put = (id: string | null, r: FileRow) => rows.set(id, [...(rows.get(id) ?? []), r])
  for (const s of d.statements) {
    const day = s.as_of ?? s.period_end
    put(s.account_id, { id: s.id, st: s, added: s.created_at, needs: s.status === "review" || s.status === "error", title: s.file_name ?? (s.kind === "screen" ? "Screenshot" : s.period_end ? `Statement, ${shortDate(s.period_end)}` : "Card file"),
      sub: `${day ? `${shortDate(day)}. ` : ""}Added ${shortDate(tsDay(s.created_at))}`, right: s.status === "reading" ? "Reading" : s.closing_balance === null ? "No balance shown" : `${usd(s.closing_balance)} balance` })
  }
  const loose: Receipt[] = []
  for (const r of d.receipts) {
    const id = acctOf(r)
    if (!id) { loose.push(r); continue }
    put(id, { id: r.id, rc: r, added: r.created_at, needs: r.status === "review" || r.status === "error", title: `${r.vendor ?? "Store"} receipt`, sub: `${r.receipt_date ? `${shortDate(r.receipt_date)}. ` : ""}Added ${shortDate(tsDay(r.created_at))}`, right: r.total === null ? "" : usd(r.total) })
  }
  const groups = [...rows].map(([id, list]) => ({ id, name: id ? d.accounts.find((a) => a.id === id)?.name ?? "Old account" : "Not filed yet", list: list.sort((a, b) => b.added.localeCompare(a.added)) })).sort((a, b) => b.list[0].added.localeCompare(a.list[0].added))
  const count = (l: FileRow[]) => [["file", l.filter((x) => x.st).length], ["receipt", l.filter((x) => x.rc).length]].filter(([, n]) => n).map(([w, n]) => plural(n as number, w as string)).join(", ")

  const doors = [
    { to: "/money/close", title: "Month close", sub: left === null ? "Checking" : close.data?.closedAt ? `${month} is closed` : left ? `${month}: ${plural(left, "step")} left` : `${month} is ready to lock` },
    { to: "/accounts/statements", title: "Venue statements", sub: "Also in Accounts" },
    { to: "/accounts", title: "Contracts", sub: "On each account's page" },
    { to: "/money/records/receipts", title: "All receipts", sub: plural(d.receipts.length, "receipt") },
    { to: "/money/ledger?show=before", title: `Before ${new Date(`${BOOKS_START}T12:00`).toLocaleDateString("en-US", { month: "long" })}`, sub: old.data == null ? "Old lines" : old.data ? `${old.data} old lines with no category` : "All sorted" },
  ]
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {doors.map((x) => <Link key={x.title} to={p(x.to)} className="group rounded-xl border bg-card px-4 py-3.5 hover:border-primary"><span className="flex items-center justify-between text-sm font-semibold">{x.title}<ChevronRight className="size-4 text-muted-foreground group-hover:text-primary" /></span><span className="text-xs text-muted-foreground">{x.sub}</span></Link>)}
      </div>
      <div><h2 className="font-heading text-2xl font-bold uppercase">Files</h2><p className="text-sm text-muted-foreground">By account. Last added is always on top.</p></div>
      {!groups.length && !loose.length && <p className="py-8 text-center text-sm text-muted-foreground">No files yet. Drop a screenshot, a statement or a receipt to start.</p>}
      <div className="gap-5 md:columns-2 xl:columns-3 [&>*]:mb-5 [&>*]:break-inside-avoid">
        {loose.length > 0 && paidBy.data && (
          <Card className="border-warning/50">
            <CardHeader><CardTitle>No account yet</CardTitle><CardDescription>Receipts with no matching charge. Pick the account that paid and ops files them there.</CardDescription><CardAction className="text-xs text-muted-foreground">{plural(loose.length, "receipt")}</CardAction></CardHeader>
            <CardContent><Button variant="outline" className="w-full" onClick={() => setSorting(true)}>Sort these</Button></CardContent>
          </Card>
        )}
        {groups.map((g) => {
          const key = g.id ?? "none", full = all.has(key)
          return (
            <Card key={key}>
              <CardHeader><CardTitle>{g.name}</CardTitle><CardAction className="text-xs text-muted-foreground">{count(g.list)}</CardAction></CardHeader>
              <CardContent className="divide-y">
                {(full ? g.list : g.list.slice(0, SHOW)).map((x) => {
                  const inner = <><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{x.title}{x.needs && <span className="ml-2 text-xs font-semibold text-warning">Needs you</span>}</span><span className="block text-xs text-muted-foreground">{x.sub}</span></span><span className="shrink-0 text-right text-sm tabular-nums">{x.right}</span></>
                  const cls = "flex w-full items-center gap-3 py-2.5 text-left normal-case tracking-normal first:pt-0 hover:bg-muted/40"
                  return x.needs && x.st ? <Link key={x.id} to={p("/money/drop")} className={cls}>{inner}</Link>
                    : <button key={x.id} type="button" className={cls} onClick={() => (x.rc ? setOpen(x.rc) : openFile(x.st!.storage_path))}>{inner}</button>
                })}
                {g.list.length > SHOW && <button type="button" className="pt-3 text-sm font-semibold normal-case tracking-normal text-primary underline underline-offset-2" onClick={() => setAll((s) => { const n = new Set(s); if (full) n.delete(key); else n.add(key); return n })}>{full ? "Show fewer" : `See all ${g.list.length}`}</button>}
              </CardContent>
            </Card>
          )
        })}
      </div>
      <ReceiptSheet r={open} onClose={() => setOpen(null)} products={products.data ?? []} onSaved={async () => { setOpen(null); await reload() }} />
      {sorting && (
        <Dialog open onOpenChange={(o) => !o && setSorting(false)}>
          <DialogContent className="max-h-[90svh] overflow-y-auto">
            <DialogHeader><DialogTitle>Which account paid?</DialogTitle><DialogDescription>This only files the receipt. It doesn't add a charge to the ledger.</DialogDescription></DialogHeader>
            <div className="divide-y">
              {loose.map((r) => (
                <div key={r.id} className="flex items-center gap-3 py-2.5">
                  <button type="button" className="min-w-0 flex-1 text-left normal-case tracking-normal" onClick={() => r.storage_path && openFile(r.storage_path)}><span className="block truncate text-sm font-semibold underline underline-offset-2">{r.vendor ?? "Receipt"}</span><span className="block text-xs text-muted-foreground">{[r.receipt_date && shortDate(r.receipt_date), r.total !== null && usd(r.total), r.card_last4 && `card ${r.card_last4}`].filter(Boolean).join(", ")}</span></button>
                  <SelectMenu aria-label={`Account for ${r.vendor ?? "receipt"}`} value="" disabled={!d.filesReady} className="w-36" onChange={async (e) => {
                    // The card number on it is the same for every receipt from that card, so they all move.
                    const ids = r.card_last4 ? loose.filter((z) => z.card_last4 === r.card_last4).map((z) => z.id) : [r.id]
                    try { await setReceiptAccount(ids, e.target.value); toast.success(`${plural(ids.length, "receipt")} filed`); await reload() }
                    catch (err) { toast.error("Couldn't save", { description: err instanceof Error ? err.message : String(err) }) }
                  }}><option value="" disabled>Pick one</option>{d.accounts.filter((a) => a.kind === "bank" || a.kind === "card").map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectMenu>
                </div>
              ))}
              {!loose.length && <p className="py-4 text-sm text-muted-foreground">All sorted.</p>}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
