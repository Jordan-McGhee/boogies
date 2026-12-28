import { useState } from "react"
import { Bell, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { supabase } from "@/ops/lib/supabase"
import { longDate, today } from "@/ops/lib/format"
import { dueSoon, payBill, saveBill, setBalance, undoPayBill, usd, type Account, type Bill, type BillKind } from "@/ops/lib/money"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { selectCls, useMoney } from "@/ops/lib/moneyUi"
import { DueBadge } from "./Overview"

const KIND: Record<BillKind, string> = { tax: "Sales tax", license: "License", loan: "Loan", card: "Card", commission: "Commission", investor: "Investors", rent: "Rent", software: "Software", insurance: "Insurance", other: "Other" }

export default function Bills() {
  const { d, reload } = useMoney()
  const [edit, setEdit] = useState<Partial<Bill> | null>(null)
  const [editAcct, setEditAcct] = useState<Partial<Account> | null>(null)
  const bills = dueSoon(d.bills, 400)
  const debts = d.accounts.filter((a) => a.kind === "card" || a.kind === "loan")
  const total = debts.reduce((s, a) => s + Math.max(0, a.balance ?? 0), 0)
  const remind = d.settings.remind_to

  const pay = async (b: Bill) => {
    try {
      await payBill(b, b.amount)
      await reload()
      toast.success(`${b.name} marked paid`, { description: b.repeat === "none" ? "Done." : "Moved to its next due date.", action: { label: "Undo", onClick: async () => { await undoPayBill(b); await reload() } } })
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Bills calendar</CardTitle>
          <CardDescription>Tick one when it's paid and it moves to the next due date.</CardDescription>
          <CardAction><Button size="sm" variant="outline" onClick={() => setEdit({ repeat: "monthly", remind_days: [3, 0], next_due: today(), kind: "other" })}><Plus /> Add</Button></CardAction>
        </CardHeader>
        <CardContent className="divide-y">
          {!bills.length && <p className="py-3 text-sm text-muted-foreground">No bills yet. Add sales tax, licenses, loans and anything else with a due date.</p>}
          {bills.map((b) => (
            <div key={b.id} className="flex items-center gap-3 py-3">
              <Checkbox className="size-5" aria-label={`Mark ${b.name} paid`} checked={false} onCheckedChange={(c) => c && pay(b)} />
              <button type="button" onClick={() => setEdit(b)} className="min-w-0 flex-1 text-left normal-case tracking-normal">
                <p className="text-sm font-semibold">{b.name}</p>
                <p className="text-xs text-muted-foreground">{longDate(b.next_due)} · {KIND[b.kind]}{b.repeat !== "none" ? ` · ${b.repeat}` : ""}{b.account_id ? ` · from ${d.accounts.find((a) => a.id === b.account_id)?.name ?? ""}` : ""}{b.autopay ? " · autopay" : ""}</p>
              </button>
              {b.amount !== null && <span className="text-sm tabular-nums">{b.amount_is_estimate ? "~" : ""}{usd(b.amount, true)}</span>}
              <DueBadge days={b.days} />
            </div>
          ))}
          <p className="flex items-center gap-2 pt-3 text-xs text-muted-foreground"><Bell className="size-3.5" /> Reminders email {remind || "you"} at 8 AM on each bill's reminder days.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What you owe</CardTitle>
          <CardDescription>Cards and loans. Statements and Mercury keep balances current; you can also type one in.</CardDescription>
          <CardAction className="flex flex-col items-end gap-2"><span className="text-gold font-heading text-3xl font-bold">{usd(total)}</span>
            <Button size="sm" variant="outline" onClick={() => setEditAcct({ kind: "card", feed: "statement" })}><Plus /> Card or loan</Button></CardAction>
        </CardHeader>
        <CardContent className="space-y-5">
          {!debts.length && <p className="text-sm text-muted-foreground">Add your cards and loans to track balances and payoff.</p>}
          {debts.map((a) => {
            const base = a.credit_limit ?? a.original_amount ?? null
            const pct = base && a.balance !== null ? (a.balance / base) * 100 : null
            return (
              <div key={a.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <button type="button" className="flex items-center gap-1.5 font-semibold normal-case tracking-normal" onClick={() => setEditAcct(a)}>{a.name}<Pencil className="size-3 text-muted-foreground" /></button>
                  <span className="tabular-nums">{a.balance === null ? "—" : usd(a.balance, true)}</span>
                </div>
                {pct !== null && <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", a.credit_limit && pct > 90 ? "bg-destructive" : "bg-gold")} style={{ width: `${Math.min(100, pct)}%` }} /></div>}
                <p className="text-xs text-muted-foreground">
                  {[a.credit_limit && pct !== null && `${Math.round(pct)}% of ${usd(a.credit_limit)} limit`, !a.credit_limit && a.original_amount && pct !== null && `${Math.round(100 - pct)}% paid`, a.rate_note, a.payoff_note, a.ends_on && `done ${longDate(a.ends_on)}`].filter(Boolean).join(" · ") || "Add a limit or payoff plan"}
                </p>
                {a.is_personal && <p className="text-xs text-warning">Personal card carrying business spending</p>}
              </div>
            )
          })}
        </CardContent>
      </Card>

      {edit && <BillDialog bill={edit} accounts={d.accounts} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await reload() }} />}
      {editAcct && <AccountDialog acct={editAcct} onClose={() => setEditAcct(null)} onSaved={async () => { setEditAcct(null); await reload() }} />}
    </div>
  )
}

function BillDialog({ bill, accounts, onClose, onSaved }: { bill: Partial<Bill>; accounts: Account[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [v, setV] = useState({ ...bill, amount: bill.amount ?? null })
  const [amt, setAmt] = useState(bill.amount?.toString() ?? "")
  const [busy, setBusy] = useState(false)
  const save = async (extra?: Partial<Bill>) => {
    if (!v.name?.trim() || !v.next_due) return
    setBusy(true)
    try {
      await saveBill({ id: v.id, name: v.name.trim(), kind: v.kind ?? "other", amount: amt ? Number(amt) : null, amount_is_estimate: !!v.amount_is_estimate, next_due: v.next_due, repeat: v.repeat ?? "monthly", account_id: v.account_id ?? null, autopay: !!v.autopay, remind_days: v.remind_days ?? [3, 0], notes: v.notes ?? null, ...extra })
      await onSaved()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{v.id ? "Edit bill" : "Add a bill"}</DialogTitle><DialogDescription>Reminders go out on the days before it's due that you pick.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="b-name">Name</Label><Input id="b-name" value={v.name ?? ""} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Sales tax (ST-3)" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><Label htmlFor="b-kind">Type</Label>
              <select id="b-kind" className={selectCls} value={v.kind ?? "other"} onChange={(e) => setV({ ...v, kind: e.target.value as BillKind })}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div className="grid gap-1.5"><Label htmlFor="b-amt">Amount</Label><Input id="b-amt" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="Leave blank if it varies" /></div>
            <div className="grid gap-1.5"><Label htmlFor="b-due">Next due</Label><Input id="b-due" type="date" value={v.next_due ?? ""} onChange={(e) => setV({ ...v, next_due: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="b-rep">Repeats</Label>
              <select id="b-rep" className={selectCls} value={v.repeat ?? "monthly"} onChange={(e) => setV({ ...v, repeat: e.target.value as Bill["repeat"] })}>{["none", "weekly", "monthly", "quarterly", "yearly"].map((r) => <option key={r} value={r}>{r === "none" ? "Once" : r[0].toUpperCase() + r.slice(1)}</option>)}</select></div>
            <div className="grid gap-1.5"><Label htmlFor="b-acct">Paid from</Label>
              <select id="b-acct" className={selectCls} value={v.account_id ?? ""} onChange={(e) => setV({ ...v, account_id: e.target.value || null })}><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
            <div className="grid gap-1.5"><Label htmlFor="b-rem">Remind (days before)</Label><Input id="b-rem" value={(v.remind_days ?? [3, 0]).join(", ")} onChange={(e) => setV({ ...v, remind_days: e.target.value.split(/[ ,]+/).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 60) })} /></div>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={!!v.autopay} onCheckedChange={(c) => setV({ ...v, autopay: !!c })} /> Autopay</label>
            <label className="flex items-center gap-2"><Checkbox checked={!!v.amount_is_estimate} onCheckedChange={(c) => setV({ ...v, amount_is_estimate: !!c })} /> Amount is an estimate</label>
          </div>
        </div>
        <DialogFooter className="gap-2">
          {v.id && <Button variant="outline" disabled={busy} onClick={() => save({ active: false })}>Stop tracking</Button>}
          <Button disabled={busy} onClick={() => save()}>{busy && <Spinner />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AccountDialog({ acct, onClose, onSaved }: { acct: Partial<Account>; onClose: () => void; onSaved: () => Promise<void> }) {
  const [v, setV] = useState(acct)
  const [bal, setBal] = useState(acct.balance?.toString() ?? "")
  const [busy, setBusy] = useState(false)
  const numOrNull = (x: unknown) => (x === "" || x === null || x === undefined ? null : Number(x))
  const save = async () => {
    if (!v.name?.trim()) return
    setBusy(true)
    try {
      const row = { name: v.name.trim(), kind: v.kind ?? "card", feed: v.feed ?? "statement", last4: v.last4 || null, credit_limit: numOrNull(v.credit_limit), original_amount: numOrNull(v.original_amount), rate_note: v.rate_note || null, payoff_note: v.payoff_note || null, ends_on: v.ends_on || null, is_personal: !!v.is_personal }
      let id = v.id
      if (id) { const { error } = await supabase.from("ops_money_accounts").update(row).eq("id", id); if (error) throw error }
      else { const { data, error } = await supabase.from("ops_money_accounts").insert(row).select("id").single(); if (error) throw error; id = data.id }
      if (bal !== "" && Number(bal) !== acct.balance) await setBalance(id!, Number(bal))
      await onSaved()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  const field = (k: keyof Account, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="grid gap-1.5"><Label htmlFor={`a-${k}`}>{label}</Label><Input id={`a-${k}`} value={(v[k] as string | number | null | undefined) ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} {...props} /></div>
  )
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{v.id ? v.name : "Add a card or loan"}</DialogTitle><DialogDescription>Balance is what you owe today. Statements update it automatically.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">{field("name", "Name", { placeholder: "e.g. Amex" })}</div>
          <div className="grid gap-1.5"><Label htmlFor="a-kind">Type</Label>
            <select id="a-kind" className={selectCls} value={v.kind ?? "card"} disabled={v.feed === "mercury"} onChange={(e) => setV({ ...v, kind: e.target.value as Account["kind"] })}>
              <option value="card">Card</option><option value="loan">Loan</option><option value="processor">Payouts on the way</option><option value="bank">Bank</option></select></div>
          {field("last4", "Last 4", { inputMode: "numeric", maxLength: 4 })}
          <div className="grid gap-1.5"><Label htmlFor="a-bal">Balance</Label><Input id="a-bal" inputMode="decimal" value={bal} onChange={(e) => setBal(e.target.value)} /></div>
          {v.kind === "loan" ? field("original_amount", "Amount borrowed", { inputMode: "decimal" }) : field("credit_limit", "Credit limit", { inputMode: "decimal" })}
          {field("rate_note", "Rate", { placeholder: "e.g. 0% to Sep 2027" })}
          {field("ends_on", "Paid off by", { type: "date" })}
          <div className="col-span-2">{field("payoff_note", "Plan", { placeholder: "e.g. $250 every Friday" })}</div>
          <label className="col-span-2 flex items-center gap-2 text-sm"><Checkbox checked={!!v.is_personal} onCheckedChange={(c) => setV({ ...v, is_personal: !!c })} /> Personal card that carries business spending</label>
        </div>
        <DialogFooter><Button disabled={busy} onClick={save}>{busy && <Spinner />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
