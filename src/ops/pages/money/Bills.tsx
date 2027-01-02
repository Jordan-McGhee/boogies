import { useState } from "react"
import { Bell, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { cn } from "@/lib/utils"
import { supabase } from "@/ops/lib/supabase"
import { addDays, daysBetween, longDate, shortDate, today } from "@/ops/lib/format"
import { buildPlan, outgoings, promoPace, readPlan } from "@/ops/lib/plan"
import { dueSoon, onCard, payBill, saveBill, setBalance, sourceText, undoPayBill, usd, type Account, type Bill, type BillKind } from "@/ops/lib/money"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { useMoney } from "@/ops/lib/moneyUi"
import { DueBadge } from "./widgets"
import { Tile } from "./parts"

const KIND: Record<BillKind, string> = { tax: "Sales tax", license: "License", loan: "Loan", card: "Card", commission: "Commission", investor: "Investors", rent: "Rent", software: "Software", insurance: "Insurance", other: "Other" }

export default function Bills() {
  const { d, reload } = useMoney()
  const [edit, setEdit] = useState<Partial<Bill> | null>(null)
  const [editAcct, setEditAcct] = useState<Partial<Account> | null>(null)
  const bills = dueSoon(d.bills, 400)
  const debts = d.accounts.filter((a) => a.kind === "card" || a.kind === "loan")
  const total = debts.reduce((s, a) => s + Math.max(0, a.balance ?? 0), 0)
  const t = today()
  const soon = bills.filter((b) => b.days <= 30), later = bills.filter((b) => b.days > 30)
  const leaves = outgoings(d, addDays(t, 14)).reduce((x, b) => x + b.amount, 0)
  const loans = d.bills.filter((b) => b.kind === "loan" && b.repeat === "monthly" && b.amount)
  // The card closest to its limit is the one that can't take the next run.
  const tight = d.accounts.filter((a) => a.kind === "card" && a.credit_limit && a.balance !== null).sort((a, b) => b.balance! / b.credit_limit! - a.balance! / a.credit_limit!)[0]
  const plan = readPlan(d)
  const { weeks } = buildPlan(d, plan)
  const promos = plan.targets.flatMap((x) => { const a = d.accounts.find((y) => y.id === x.account_id); const pp = a && promoPace(a, a.balance ?? 0, x.carry); return a && pp && pp.perMonth > 0 ? [{ a, ...pp }] : [] })
  const need = promos.reduce((x, y) => x + y.perMonth, 0)
  const canPay = weeks.reduce((x, w) => x + w.paydowns.reduce((y, z) => y + z.amount, 0), 0) / 8 * 52 / 12
  const source = (b: Bill) => {
    if (b.live) return b.live === "sales" ? "Worked out from sales" : "Estimate from sales so far"
    if (b.amount === null) return "Amount varies"
    return b.amount_is_estimate ? "Typed estimate" : b.kind === "card" ? "From the card" : "Typed"
  }
  const row = (b: (typeof bills)[number]) => (
    <div key={b.id} className="flex items-center gap-3 py-3 first:pt-0">
      <Checkbox className="size-5" aria-label={`Mark ${b.name} paid`} checked={false} onCheckedChange={(c) => c && pay(b)} />
      <button type="button" onClick={() => setEdit(b)} className="min-w-0 flex-1 text-left normal-case tracking-normal">
        <span className="block text-sm font-semibold">{b.name}</span>
        <span className="block text-xs text-muted-foreground">{longDate(b.next_due)}. {b.autopay ? "Autopay" : "You pay"}{b.account_id ? ` from ${d.accounts.find((a) => a.id === b.account_id)?.name ?? ""}` : ""}. {source(b)}</span>
      </button>
      {b.amount !== null && <span className="text-sm tabular-nums">{usd(b.amount, true)}</span>}
      <DueBadge days={b.days} />
    </div>
  )
  const remind = d.settings.remind_to

  const pay = async (b: Bill) => {
    try {
      await payBill(b, b.amount)
      await reload()
      toast.success(`${b.name} marked paid`, { description: b.repeat === "none" ? "Done." : "Moved to its next due date.", action: { label: "Undo", onClick: async () => { await undoPayBill(b); await reload() } } })
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={`Leaves Mercury by ${shortDate(addDays(t, 14))}`} value={usd(leaves)} sub="Bills, checks and set-asides" />
        <Tile label="Total owed" value={usd(total)} sub="Cards and machine loans" />
        <Tile label="Machine payments" value={usd(loans.reduce((x, b) => x + b.amount!, 0))} sub={loans.length ? `Every month${loans.some((b) => onCard(d, b)) ? ", some on a card" : ""}` : "None"} />
        {tight && <Tile label={`Room on ${tight.name}`} value={usd(Math.max(0, tight.credit_limit! - tight.balance!))} sub={`Of ${usd(tight.credit_limit, false)}`} tone={tight.balance! / tight.credit_limit! > 0.9 ? "warn" : undefined} />}
      </div>
      {promos.length > 0 && canPay < need * 0.95 && (
        <p className="rounded-xl border border-warning/60 px-4 py-3 text-sm"><b>The payoff dates don't fit yet.</b> {promos.map((x) => `${x.a.name} needs about ${usd(x.perMonth, false)} a month to clear before its 0% ends ${shortDate(x.a.ends_on!)}, ${x.a.ends_on!.slice(0, 4)}`).join(", and ")}. The next 8 weeks leave room for {canPay >= 1 ? `about ${usd(canPay, false)} a month` : "nothing extra"}.</p>
      )}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Coming up</CardTitle>
          <CardDescription>Next 30 days. Tick one when it's paid, or tap it to change it.</CardDescription>
          <CardAction><Button size="sm" variant="outline" onClick={() => setEdit({ repeat: "monthly", remind_days: [3, 0], next_due: today(), kind: "other" })}><Plus /> Add</Button></CardAction>
        </CardHeader>
        <CardContent className="divide-y">
          {!soon.length && <p className="py-3 text-sm text-muted-foreground">{bills.length ? "Nothing due in the next 30 days." : "No bills yet. Add sales tax, licenses, loans and anything else with a due date."}</p>}
          {soon.map(row)}
          <p className="flex items-center gap-2 pt-3 text-xs text-muted-foreground"><Bell className="size-3.5" /> Reminders email {remind || "you"} at 8 AM on each bill's reminder days.</p>
        </CardContent>
      </Card>
      {later.length > 0 && <Card><CardHeader><CardTitle>After that</CardTitle></CardHeader><CardContent className="divide-y">{later.map(row)}</CardContent></Card>}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What you owe</CardTitle>
          <CardDescription>Cards and loans. Drop a screenshot to update one, or tap a name to type it in.</CardDescription>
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
                <p className={cn("text-xs text-muted-foreground", a.feed !== "mercury" && (!a.balance_as_of || daysBetween(a.balance_as_of, t) > 35 || (a.balance_source === "manual" && a.kind === "card")) && "text-warning")}>{sourceText(a)}</p>
                {a.is_personal && <p className="text-xs text-warning">Personal card carrying business spending</p>}
              </div>
            )
          })}
        </CardContent>
      </Card>

      </div>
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
              <SelectMenu id="b-kind" value={v.kind ?? "other"} onChange={(e) => setV({ ...v, kind: e.target.value as BillKind })}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectMenu></div>
            <div className="grid gap-1.5"><Label htmlFor="b-amt">Amount</Label><Input id="b-amt" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="Leave blank if it varies" disabled={!!v.live} />{v.live && <p className="text-2xs text-muted-foreground">Worked out from sales. It updates by itself.</p>}</div>
            <div className="grid gap-1.5"><Label htmlFor="b-due">Next due</Label><Input id="b-due" type="date" value={v.next_due ?? ""} onChange={(e) => setV({ ...v, next_due: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="b-rep">Repeats</Label>
              <SelectMenu id="b-rep" value={v.repeat ?? "monthly"} onChange={(e) => setV({ ...v, repeat: e.target.value as Bill["repeat"] })}>{["none", "weekly", "monthly", "quarterly", "yearly"].map((r) => <option key={r} value={r}>{r === "none" ? "Once" : r[0].toUpperCase() + r.slice(1)}</option>)}</SelectMenu></div>
            <div className="grid gap-1.5"><Label htmlFor="b-acct">Paid from</Label>
              <SelectMenu id="b-acct" value={v.account_id ?? ""} onChange={(e) => setV({ ...v, account_id: e.target.value || null })}><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectMenu></div>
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
        <DialogHeader><DialogTitle>{v.id ? v.name : "Add a card or loan"}</DialogTitle><DialogDescription>Balance is what you owe today. A dropped screenshot updates it for you.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">{field("name", "Name", { placeholder: "e.g. Amex" })}</div>
          <div className="grid gap-1.5"><Label htmlFor="a-kind">Type</Label>
            <SelectMenu id="a-kind" value={v.kind ?? "card"} disabled={v.feed === "mercury"} onChange={(e) => setV({ ...v, kind: e.target.value as Account["kind"] })}>
              <option value="card">Card</option><option value="loan">Loan</option><option value="processor">Payouts on the way</option><option value="bank">Bank</option></SelectMenu></div>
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
