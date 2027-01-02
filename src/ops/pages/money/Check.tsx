// Check off updates: everything the dropped files and the bank changed, grouped by account.
// It's all in the books already, so leaving some for later never holds the plan back.
import { useState } from "react"
import { Link } from "react-router-dom"
import { CircleCheck, Upload } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useData } from "@/ops/lib/api"
import { plural, shortDate, today } from "@/ops/lib/format"
import { cardBillFor, checkOff, deleteTxn, listProducts, saveBill, setBalance, updateTxn, usd, type Receipt, type Update } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { openFile } from "@/ops/lib/openFile"
import { p } from "@/ops/lib/paths"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { CatSelect } from "./parts"
import { ReceiptSheet } from "./Receipts"

const why = (e: unknown) => ({ description: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) })

export default function Check() {
  const { d, reload } = useMoney()
  const products = useData(listProducts)
  // Ticked rows leave right away. The list itself catches up on the next load.
  const [gone, setGone] = useState<Set<string>>(new Set())
  const [fix, setFix] = useState<Update | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const list = d.updates.filter((u) => !gone.has(u.id))
  const txn = (u: Update) => d.txns.find((t) => t.id === u.txn_id)
  const noCat = (u: Update) => u.kind === "line" && u.needs && !!txn(u) && !txn(u)!.category_id
  const needs = list.filter((u) => u.needs)
  const receipts = d.receipts.filter((r) => r.status === "review")
  const name = (id: string | null) => d.accounts.find((a) => a.id === id)?.name ?? "Other"

  const check = async (us: Update[]) => {
    const ids = us.map((u) => u.id)
    setGone((g) => new Set([...g, ...ids]))
    const back = () => setGone((g) => new Set([...g].filter((x) => !ids.includes(x))))
    try {
      await checkOff(ids)
      toast.success(us.length === 1 ? "Checked off" : `${us.length} checked off`, { action: { label: "Undo", onClick: async () => { await checkOff(ids, false).catch(() => null); back(); await reload() } } })
      void reload()
    } catch (e) { back(); toast.error("Couldn't save", why(e)) }
  }
  const pick = async (u: Update, cat: string | null) => {
    if (!cat || !u.txn_id) return
    try { await updateTxn(u.txn_id, { category_id: cat, personal: cat === "owner_draw" }); await check([u]) }
    catch (e) { toast.error("Couldn't save", why(e)) }
  }

  const row = (u: Update, withAccount = false) => {
    const open = noCat(u)
    return (
      <div key={u.id} className="flex items-start gap-3 py-3 first:pt-0">
        <Checkbox className="mt-0.5 size-5" checked={false} disabled={open} aria-label={`Check off ${u.title}`} onCheckedChange={(c) => c && check([u])} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{u.title}</p>
          <p className="text-xs text-muted-foreground">{[withAccount && name(u.account_id), u.note].filter(Boolean).join(". ")}</p>
          {open && <CatSelect cats={d.cats} value={null} onChange={(v) => pick(u, v)} label="Category" className="mt-2 h-8 border-warning text-warning" />}
        </div>
        <div className="shrink-0 text-right text-sm tabular-nums">
          {u.after ? <>{u.before && <span className="mr-2 text-muted-foreground line-through max-sm:mr-0 max-sm:block">{u.before}</span>}<b>{u.after}</b></> : u.amount !== null && <b>{usd(u.amount)}</b>}
        </div>
        <button type="button" onClick={() => setFix(u)} className="shrink-0 text-sm font-semibold normal-case tracking-normal text-primary underline underline-offset-2">Fix</button>
      </div>
    )
  }

  const sure = list.filter((u) => !u.needs)
  const groups = [...new Set(sure.map((u) => u.account_id))].map((id) => ({ id, rows: sure.filter((u) => u.account_id === id) })).sort((a, b) => b.rows.length - a.rows.length)
  const left = list.length + receipts.length
  const files = (id: string | null) => [...new Set(sure.filter((u) => u.account_id === id).map((u) => u.statement_id))].map((s) => d.statements.find((x) => x.id === s)).filter((x) => !!x)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="font-heading text-2xl font-bold uppercase">Check off updates</h2>
          <p className="text-sm text-muted-foreground">These already count in your plan. Check what looks right, and leave the rest for next time.</p></div>
        {left > 0 && <p className="text-sm font-semibold">{left} left to check</p>}
      </div>

      {!left && (
        <Card><CardContent className="flex flex-col items-center gap-3 py-8 text-center">
          <CircleCheck className="size-8 text-success" /><p className="text-sm">All checked. Your books match your files.</p>
          <div className="flex flex-wrap justify-center gap-2"><Button asChild><Link to={p("/money")}>See the plan</Link></Button><Button variant="outline" asChild><Link to={p("/money/drop")}><Upload /> Drop more</Link></Button></div>
        </CardContent></Card>
      )}

      {/* Columns flow, so a short card never leaves a hole beside a long one. */}
      <div className="gap-6 lg:columns-2 [&>*]:mb-6 [&>*]:break-inside-avoid">
        {needs.length > 0 && (
          <Card className="border-warning/60">
            <CardHeader><CardTitle>Needs an answer</CardTitle><CardDescription className="text-warning">Ops wasn't sure about these. Pick a category, use Fix, or check it off if it's right.</CardDescription></CardHeader>
            <CardContent className="divide-y">{needs.map((u) => row(u, true))}</CardContent>
          </Card>
        )}
        {receipts.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Receipts</CardTitle><CardDescription>Open each one to confirm the lines and add the stock.</CardDescription></CardHeader>
            <CardContent className="divide-y">
              {receipts.map((r) => (
                <button key={r.id} type="button" onClick={() => setReceipt(r)} className="flex w-full items-center gap-3 py-3 text-left normal-case tracking-normal first:pt-0 hover:bg-muted/40">
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{r.vendor ?? "Receipt"}</p><p className="text-xs text-muted-foreground">{[r.receipt_date && shortDate(r.receipt_date), r.txn_id ? "Matches a charge" : "No matching charge yet"].filter(Boolean).join(". ")}</p></div>
                  <b className="text-sm tabular-nums">{usd(r.total)}</b><span className="text-sm font-semibold text-primary underline underline-offset-2">Open</span>
                </button>
              ))}
            </CardContent>
          </Card>
        )}
        {groups.map((g) => {
          const from = files(g.id)
          return (
            <Card key={g.id ?? "none"}>
              <CardHeader>
                <CardTitle>{name(g.id)}</CardTitle>
                <CardDescription>{from.length ? from.map((s, i) => <span key={s.id}>{i > 0 && ", "}<button type="button" className="normal-case tracking-normal underline underline-offset-2" onClick={() => openFile(s.storage_path)}>{s.file_name ?? "File"}</button></span>) : "From the bank, no file needed"}</CardDescription>
                <CardAction><Button size="sm" variant="outline" onClick={() => check(g.rows)}>Check off {g.rows.length === 1 ? "1" : `all ${g.rows.length}`}</Button></CardAction>
              </CardHeader>
              <CardContent className="divide-y">{g.rows.map((u) => row(u))}</CardContent>
            </Card>
          )
        })}
      </div>

      {fix && <FixDialog u={fix} onClose={() => setFix(null)} onDone={async (said) => { await checkOff([fix.id]).catch(() => null); setGone((g) => new Set(g).add(fix.id)); setFix(null); toast.success(said); await reload() }} />}
      <ReceiptSheet r={receipt} onClose={() => setReceipt(null)} products={products.data ?? []} onSaved={async () => { setReceipt(null); await reload() }} />
      {left > 0 && <p className="text-xs text-muted-foreground">{plural(left, "update")} left. Lines you haven't checked show as "To check" in the <Link to={p("/money/ledger")} className="font-semibold text-primary underline">Ledger</Link>.</p>}
    </div>
  )
}

/** Change what a file got wrong. Saving also checks it off. */
function FixDialog({ u, onClose, onDone }: { u: Update; onClose: () => void; onDone: (said: string) => Promise<void> }) {
  const { d } = useMoney()
  const t = d.txns.find((x) => x.id === u.txn_id) ?? null
  const acct = d.accounts.find((a) => a.id === u.account_id) ?? null
  const bill = d.bills.find((b) => b.id === u.bill_id) ?? (acct ? cardBillFor(acct, d.bills, d.accounts) : null)
  const st = d.statements.find((s) => s.id === u.statement_id)
  // A ledger line, or the account's balance and next payment.
  const line = u.kind === "line" && !!t
  const showBal = !line && u.kind !== "bill", showBill = !line && u.kind !== "balance"
  const [out, setOut] = useState((t?.amount ?? -1) < 0)
  const [amount, setAmount] = useState(line ? String(Math.abs(t!.amount)) : showBill && bill?.amount != null ? String(bill.amount) : "")
  const [day, setDay] = useState(line ? t!.posted_on : bill?.next_due ?? "")
  const [account, setAccount] = useState(t?.account_id ?? "")
  const [cat, setCat] = useState<string | null>(t?.category_id ?? null)
  const [bal, setBal] = useState(u.kind === "balance" ? String(u.amount ?? "") : "")
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const num = (v: string) => { const n = Number(v.replace(/[$,\s]/g, "")); return v.trim() !== "" && Number.isFinite(n) ? n : null }
  const save = async () => {
    setBusy(true)
    try {
      if (line) {
        const v = num(amount)
        if (!v || !day) throw new Error("Type an amount and a date")
        await updateTxn(t!.id, { amount: out ? -Math.abs(v) : Math.abs(v), posted_on: day, account_id: account, category_id: cat, personal: cat === "owner_draw" })
      } else {
        const b = num(bal), v = num(amount)
        if (showBal && b === null && !day) throw new Error("Type a balance or a due date")
        if (showBal && b !== null) await setBalance(acct!.id, b, u.kind === "balance" ? st?.as_of ?? today() : today())
        if (showBill && day && (bill || v !== null)) await saveBill(bill ? { id: bill.id, name: bill.name, next_due: day, ...(v === null ? {} : { amount: v, amount_is_estimate: false }) }
          : { name: `${acct!.name} payment`, kind: "card", next_due: day, amount: v, amount_is_estimate: false, repeat: "monthly", account_id: d.accounts.find((a) => a.kind === "bank" && !a.is_personal)?.id ?? null, autopay: false, remind_days: [3, 0] })
      }
      await onDone("Fixed")
    } catch (e) { toast.error("Couldn't save", why(e)) }
    finally { setBusy(false) }
  }
  const remove = async () => {
    if (!sure) return setSure(true)
    setBusy(true)
    try { await deleteTxn(t!.id); await onDone("Taken out of the ledger") }
    catch (e) { toast.error("Couldn't take it out", why(e)) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{u.title}</DialogTitle><DialogDescription>{u.note}</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {showBal && <div className="col-span-2 grid gap-1.5"><Label htmlFor="fx-bal">Balance owed</Label><Input id="fx-bal" inputMode="decimal" value={bal} onChange={(e) => setBal(e.target.value)} /></div>}
          {(line || showBill) && <>
            <div className="grid gap-1.5"><Label htmlFor="fx-amt">{line ? "Amount" : "Payment due"}</Label><Input id="fx-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="fx-day">{line ? "Date" : "Due date"}</Label><Input id="fx-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></div>
          </>}
          {line && <>
            <div className="grid gap-1.5"><Label htmlFor="fx-dir">Type</Label><SelectMenu id="fx-dir" aria-label="Type" value={out ? "out" : "in"} onChange={(e) => setOut(e.target.value === "out")}><option value="out">Charge</option><option value="in">Payment or refund</option></SelectMenu></div>
            <div className="grid min-w-0 gap-1.5"><Label htmlFor="fx-acct">Account</Label><SelectMenu id="fx-acct" aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)}>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectMenu></div>
            <div className="col-span-2 grid gap-1.5"><Label>Category</Label><CatSelect cats={d.cats} value={cat} onChange={setCat} className="w-full" /></div>
          </>}
          {st && <button type="button" className={cn("col-span-2 w-fit text-sm font-semibold normal-case tracking-normal text-primary underline underline-offset-2")} onClick={() => openFile(st.storage_path)}>See the file</button>}
        </div>
        <DialogFooter className="gap-2">
          {line && <Button variant="outline" disabled={busy} className={cn(sure && "border-destructive text-destructive")} onClick={remove}>{sure ? "Tap again to take it out" : "Take it out"}</Button>}
          <Button disabled={busy} onClick={save}>{busy && <Spinner />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
