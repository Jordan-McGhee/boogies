// Statements: one section per account. Cards take an uploaded statement (PDF, CSV or photo); the AI
// reads it, Jordan checks the lines, and saving adds the new lines to the ledger, sets the balance,
// and moves the card's statement bill to the new due date and amount. Every statement stays viewable.
import { useEffect, useRef, useState } from "react"
import { ChevronDown, ExternalLink, FileUp, Upload } from "lucide-react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { AiTag } from "@/ops/components/Ai"
import { daysBetween, fullDate, shortDate, today, tsDay, when } from "@/ops/lib/format"
import { p as path } from "@/ops/lib/paths"
import { addReceipts, addStatement, confirmStatement, detectStatement, discardUpload, listProducts, receiptUrl, statementBillUpdate, statementsDue, usd, type Account, type Statement, type StatementGuess, type StatementLine } from "@/ops/lib/money"
import { selectCls, useMoney } from "@/ops/lib/moneyUi"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ops/ui/collapsible"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/ops/ui/sheet"
import { Spinner } from "@/ops/ui/spinner"
import { CatSelect } from "./parts"

async function openFile(path: string) {
  // Open the tab first so the browser doesn't block it as a pop-up, then point it at the signed link.
  const w = window.open("", "_blank")
  const url = await receiptUrl(path)
  if (url && w) w.location.href = url
  else { w?.close(); toast.error("Couldn't open the file") }
}

export default function Statements() {
  const { d, reload } = useMoney()
  const [open, setOpen] = useState<Statement | null>(null)
  const reading = d.statements.some((s) => s.status === "reading")
  useEffect(() => {
    if (!reading) return
    const id = setInterval(() => { void reload() }, 6000)
    return () => clearInterval(id)
  }, [reading, reload])
  const cards = d.accounts.filter((a) => a.feed !== "mercury")
  const live = d.accounts.filter((a) => a.feed === "mercury")
  return (
    <div className="space-y-6">
      <UploadBox cards={cards} />
      <AllStatements onOpen={setOpen} />
      <Card>
        <CardHeader>
          <CardTitle>Card and loan statements</CardTitle>
          <CardDescription>Drop a statement on a card (PDF, CSV or a photo). Once you check it, the new lines go into the ledger, the balance updates, and the card's bill moves to the new due date and amount.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {cards.map((a) => <AccountRow key={a.id} a={a} onOpen={setOpen} />)}
          {!cards.length && <p className="text-sm text-muted-foreground">No cards yet. Add cards and loans on Bills & debt.</p>}
        </CardContent>
      </Card>
      {live.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Live feeds</CardTitle><CardDescription>Mercury updates every hour, so it needs no statements.</CardDescription></CardHeader>
          <CardContent className="divide-y">
            {live.map((a) => (
              <div key={a.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className={cn("size-2 rounded-full", a.balance_updated_at ? "bg-success" : "bg-warning")} />
                <span className="flex-1 font-medium">{a.name}</span>
                <span className="text-xs text-muted-foreground">{a.balance_updated_at ? when(a.balance_updated_at) : "not synced yet"}{a.balance !== null && ` · ${a.kind === "card" ? "owed" : "balance"} ${usd(a.balance, true)}`}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      <StatementSheet s={open} onClose={() => setOpen(null)} onSaved={async () => { setOpen(null); await reload() }} />
    </div>
  )
}

type Item = {
  key: string; file: File; status: "checking" | "filed" | "unsure" | "not" | "error" | "gone"
  path?: string; guess?: StatementGuess; pick?: string; error?: string; busy?: boolean
}

/** "Due in 9 days" / "Past due" / "Nothing due" for what the AI read off the statement. */
function DueBadge({ g }: { g: StatementGuess }) {
  if (g.closing_balance !== null && g.closing_balance <= 0) return <Badge variant="outline" className="text-success">Nothing due</Badge>
  if (!g.payment_due_date) return <Badge variant="outline" className="text-muted-foreground">No due date found</Badge>
  const n = daysBetween(today(), g.payment_due_date)
  if (n < 0) return <Badge variant="outline" className="border-destructive/40 bg-destructive/15 text-destructive">Past due</Badge>
  if (n <= 14) return <Badge variant="outline" className="border-warning/40 bg-warning/15 text-warning">{n === 0 ? "Due today" : `Due in ${n} day${n === 1 ? "" : "s"}`}</Badge>
  return <Badge variant="outline" className="text-success">Due {shortDate(g.payment_due_date)}</Badge>
}

function Facts({ g }: { g: StatementGuess }) {
  const f: [string, string][] = []
  if (g.payment_due_date) f.push(["Due", shortDate(g.payment_due_date)])
  if (g.minimum_payment !== null) f.push(["Minimum", usd(g.minimum_payment, true)])
  if (g.closing_balance !== null) f.push(["New balance", usd(g.closing_balance, true)])
  if (g.period_end) f.push(["Period ends", shortDate(g.period_end)])
  if (!f.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
      {f.map(([k, v]) => <div key={k} className="text-xs text-muted-foreground">{k}<b className="block text-sm text-foreground tabular-nums">{v}</b></div>)}
    </div>
  )
}

/** One drop box for any statement: the AI says which card it's for and when it's due, then it's filed there. */
function UploadBox({ cards }: { cards: Account[] }) {
  const { reload } = useMoney()
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const set = (key: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => x.key === key ? { ...x, ...patch } : x))
  const name = (id: string | null | undefined) => cards.find((a) => a.id === id)?.name

  const file = async (it: Item, accountId: string) => {
    if (!it.path) return
    set(it.key, { busy: true })
    try { await addStatement(accountId, it.path); set(it.key, { status: "filed", pick: accountId, busy: false }); await reload() }
    catch (e) { set(it.key, { busy: false }); toast.error("Couldn't file it", { description: e instanceof Error ? e.message : String(e) }) }
  }
  const check = async (it: Item) => {
    try {
      const { path: p, guess } = await detectStatement(it.file)
      const known = guess.account_id && cards.some((a) => a.id === guess.account_id) ? guess.account_id : null
      if (guess.is_statement && known) {
        await addStatement(known, p)
        set(it.key, { status: "filed", path: p, guess, pick: known })
        await reload()
      } else set(it.key, { status: guess.is_statement ? "unsure" : "not", path: p, guess, pick: "" })
    } catch (e) { set(it.key, { status: "error", error: e instanceof Error ? e.message : String(e) }) }
  }
  const add = (files: File[]) => {
    const ok = files.filter((f) => f.type.startsWith("image/") || f.type === "application/pdf" || f.type === "text/csv" || f.name.toLowerCase().endsWith(".csv"))
    if (ok.length < files.length) toast.error("Some files were skipped", { description: "Use a PDF, a CSV or a photo." })
    const fresh = ok.map((f) => ({ key: crypto.randomUUID(), file: f, status: "checking" as const }))
    setItems((xs) => [...fresh, ...xs])
    fresh.forEach((it) => { void check(it) })
  }
  const remove = async (it: Item) => {
    if (it.path) await discardUpload(it.path).catch(() => null)
    set(it.key, { status: "gone" })
  }
  const toReceipts = async (it: Item) => {
    set(it.key, { busy: true })
    try {
      await addReceipts([it.file], "upload", await listProducts())
      if (it.path) await discardUpload(it.path).catch(() => null)
      set(it.key, { status: "gone" })
      toast.success("Moved to Receipts", { description: "Reading it there now." })
      nav(path("/money/receipts"))
    } catch (e) { set(it.key, { busy: false }); toast.error("Couldn't move it", { description: e instanceof Error ? e.message : String(e) }) }
  }
  const shown = items.filter((x) => x.status !== "gone")

  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload a statement</CardTitle>
        <CardDescription>Drop one or more statements (PDF, CSV or a photo). The AI figures out which card it's for and when it's due.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2.5">
        <input ref={input} type="file" accept="application/pdf,text/csv,.csv,image/*" multiple className="hidden" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; add(f) }} />
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); add([...e.dataTransfer.files]) }}
          className={cn("flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-primary/40 bg-primary/[0.03] p-5 text-center sm:flex-row sm:text-left", drag && "border-primary bg-primary/10")}>
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Upload className="size-5" /></span>
          <div className="min-w-0 flex-1 max-sm:hidden">
            <p className="text-sm font-semibold">Drop statements here</p>
            <p className="text-xs text-muted-foreground">or pick files from your computer</p>
          </div>
          <Button className="max-sm:w-full" onClick={() => input.current?.click()}>Choose files</Button>
        </div>
        {shown.map((it) => (
          <div key={it.key} className="rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {it.status === "checking" ? <><Spinner className="size-3.5" /><span>Checking what this is…</span></>
                : it.status === "error" ? <span className="font-semibold text-destructive">Couldn't check it</span>
                : <>
                  <AiTag />
                  <b>{it.status === "filed" ? name(it.pick) : it.status === "unsure" ? "Card statement, card not sure" : "Not a statement"}</b>
                  {it.guess && it.status !== "not" && <DueBadge g={it.guess} />}
                  {it.status === "not" && <Badge variant="outline" className="text-muted-foreground">Not filed</Badge>}
                </>}
              <span className="ml-auto max-w-full truncate text-xs text-muted-foreground">{it.file.name}</span>
            </div>
            {it.guess && it.status !== "not" && <Facts g={it.guess} />}
            {it.status === "filed" && <p className="mt-1.5 text-xs text-muted-foreground">Filed under {name(it.pick)}. Reading the lines now. They'll be ready to check below in a minute or two.</p>}
            {(it.status === "unsure" || it.status === "not") && it.guess?.reason && <p className="mt-1.5 text-xs text-muted-foreground">{it.guess.reason}</p>}
            {it.status === "error" && <p className="mt-1.5 text-xs text-destructive">{it.error}</p>}
            {(it.status === "unsure" || it.status === "not") && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {it.status === "not" && <Button size="sm" disabled={it.busy} onClick={() => void toReceipts(it)}>Move to Receipts</Button>}
                <select aria-label="Card" className={cn(selectCls, "min-w-0 max-sm:flex-1")} value={it.pick ?? ""} onChange={(e) => set(it.key, { pick: e.target.value })}>
                  <option value="">{it.status === "not" ? "File under a card anyway…" : "Pick the card…"}</option>
                  {cards.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <Button size="sm" variant={it.status === "unsure" ? "default" : "outline"} disabled={!it.pick || it.busy} onClick={() => void file(it, it.pick!)}>{it.busy ? <Spinner /> : null}File it</Button>
                <Button size="sm" variant="outline" disabled={it.busy} onClick={() => void remove(it)}>Remove</Button>
              </div>
            )}
            {it.status === "error" && <div className="mt-2"><Button size="sm" variant="outline" onClick={() => set(it.key, { status: "gone" })}>Dismiss</Button></div>}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

const STATUS: Record<Statement["status"], [string, string]> = {
  reading: ["Reading", "text-muted-foreground"],
  review: ["Ready to check", "border-primary/40 bg-primary/10 text-primary"],
  done: ["Saved", "text-success"],
  error: ["Couldn't read", "border-destructive/40 bg-destructive/15 text-destructive"],
}

const KIND_LABEL: Record<string, string> = { card: "Cards", loan: "Loans" }

/** Every uploaded statement, grouped by account type (cards, then loans) and account, newest first. */
function AllStatements({ onOpen }: { onOpen: (s: Statement) => void }) {
  const { d } = useMoney()
  if (!d.statements.length) return null
  const accounts = new Map(d.accounts.map((a) => [a.id, a]))
  const byAccount = new Map<string, Statement[]>()
  for (const s of d.statements) byAccount.set(s.account_id, [...(byAccount.get(s.account_id) ?? []), s])
  const kinds = [...new Set([...byAccount.keys()].map((id) => accounts.get(id)?.kind ?? "other"))]
    .sort((x, y) => (x === "card" ? 0 : x === "loan" ? 1 : 2) - (y === "card" ? 0 : y === "loan" ? 1 : 2))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Uploaded statements</CardTitle>
        <CardDescription>Grouped by account, newest first. Open the file or its lines any time.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {kinds.map((kind) => (
          <Collapsible key={kind} defaultOpen className="space-y-2">
            <CollapsibleTrigger className="group flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground">
              <ChevronDown className="size-3.5 transition-transform group-data-[state=closed]:-rotate-90" />{KIND_LABEL[kind] ?? "Other accounts"}
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2">
              {[...byAccount.entries()].filter(([id]) => (accounts.get(id)?.kind ?? "other") === kind)
                .sort(([x], [y]) => (accounts.get(x)?.name ?? "").localeCompare(accounts.get(y)?.name ?? ""))
                .map(([id, list]) => <AccountStatements key={id} name={accounts.get(id)?.name ?? "Account"} list={list} onOpen={onOpen} />)}
            </CollapsibleContent>
          </Collapsible>
        ))}
      </CardContent>
    </Card>
  )
}

function AccountStatements({ name, list, onOpen }: { name: string; list: Statement[]; onOpen: (s: Statement) => void }) {
  const [all, setAll] = useState(false)
  const sorted = [...list].sort((x, y) => (y.period_end ?? y.created_at).localeCompare(x.period_end ?? x.created_at))
  const shown = all ? sorted : sorted.slice(0, 4)
  // Closed unless something here still needs you (being read, ready to check or couldn't read).
  const open = list.some((s) => s.status !== "done")
  const latest = sorted.find((s) => s.payment_due)
  return (
    <Collapsible defaultOpen={open} className="rounded-lg border text-sm">
      <CollapsibleTrigger className="group flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-left font-sans text-sm normal-case tracking-normal">
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=closed]:-rotate-90" />
        <span className="font-semibold">{name}</span>
        <span className="text-xs text-muted-foreground">{list.length} statement{list.length === 1 ? "" : "s"}{latest?.payment_due ? ` · last due ${shortDate(latest.payment_due)}` : ""}</span>
        {open && <Badge variant="outline" className="ml-auto border-primary/40 bg-primary/10 text-primary">Needs you</Badge>}
      </CollapsibleTrigger>
      <CollapsibleContent>
      <div className="divide-y border-t">
        {shown.map((s) => {
          const [label, cls] = STATUS[s.status]
          return (
            <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
              <p className="min-w-0 flex-1 basis-48 text-xs">
                <span className="font-medium text-foreground">{s.period_start && s.period_end ? `${shortDate(s.period_start)} to ${fullDate(s.period_end)}` : s.period_end ? `Ends ${fullDate(s.period_end)}` : "Period not read yet"}</span>
                <span className="text-muted-foreground">{" · uploaded "}{shortDate(tsDay(s.created_at))}</span>
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {s.closing_balance !== null && <span className="tabular-nums">Balance {usd(s.closing_balance, true)}</span>}
                {s.payment_due && <span className="text-muted-foreground">Due {shortDate(s.payment_due)}{s.minimum_due ? ` · min ${usd(s.minimum_due, true)}` : ""}</span>}
                <Badge variant="outline" className={cls}>{s.status === "reading" && <Spinner className="size-3" />}{label}</Badge>
                {(s.status === "review" || s.status === "done") && <button type="button" onClick={() => onOpen(s)} className="font-semibold text-primary underline underline-offset-2">{s.status === "review" ? "Check it" : "Lines"}</button>}
                <button type="button" onClick={() => openFile(s.storage_path)} className="flex items-center gap-1 text-primary underline underline-offset-2"><ExternalLink className="size-3" />View file</button>
              </div>
            </div>
          )
        })}
      </div>
      {sorted.length > 4 && <button type="button" onClick={() => setAll(!all)} className="px-3 pb-2 text-xs font-semibold text-primary underline underline-offset-2">{all ? "Show fewer" : `Show all ${sorted.length}`}</button>}
      </CollapsibleContent>
    </Collapsible>
  )
}

function AccountRow({ a, onOpen }: { a: Account; onOpen: (s: Statement) => void }) {
  const { d, reload } = useMoney()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const due = statementsDue(d.accounts, d.statements).find((x) => x.account.id === a.id)
  const mine = d.statements.filter((s) => s.account_id === a.id).sort((x, y) => (y.period_end ?? y.created_at).localeCompare(x.period_end ?? x.created_at))
  const pending = mine.filter((s) => s.status !== "done")
  const done = mine.filter((s) => s.status === "done")
  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try { await addStatement(a.id, file); toast.success("Statement uploaded", { description: "Reading it now. It'll be ready to check in a minute or two." }); await reload() }
    catch (e) { toast.error("Couldn't upload", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(e.dataTransfer.files?.[0]) }}
      className={cn("rounded-lg border p-3 transition-colors", drag && "border-primary bg-primary/5")}>
      <input ref={input} type="file" accept="application/pdf,text/csv,.csv,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void upload(f) }} />
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("size-2 rounded-full", a.feed === "manual" ? "bg-muted-foreground" : due?.late ? "bg-warning" : "bg-success")} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{a.name}{a.last4 && <span className="ml-1 font-normal text-muted-foreground">•• {a.last4}</span>}{a.is_personal && <span className="ml-2 text-xs font-normal text-warning">personal card</span>}</p>
          <p className="text-xs text-muted-foreground">
            {a.balance !== null ? `Owed ${usd(a.balance, true)}${a.balance_as_of ? ` as of ${shortDate(a.balance_as_of)}` : ""}` : "No balance yet"}
            {" · "}{due?.last ? `last statement ended ${shortDate(due.last)}` : "no statements yet"}
            {due?.late && a.feed === "statement" && <span className="text-warning"> · next one is due</span>}
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Spinner /> : <FileUp />} Upload</Button>
      </div>
      {pending.map((p) => (
        <div key={p.id} className="mt-2 flex flex-wrap items-center gap-2 pl-5 text-xs">
          {p.status === "reading" && <span className="flex items-center gap-2 text-muted-foreground"><Spinner className="size-3" /> Reading statement…</span>}
          {p.status === "error" && <span className="text-destructive">Couldn't read it: {p.error ?? "unknown error"}</span>}
          {p.status === "review" && <button type="button" onClick={() => onOpen(p)} className="font-semibold text-primary underline underline-offset-2">Statement ready to check ({(p.lines ?? []).length} lines)</button>}
          <button type="button" onClick={() => openFile(p.storage_path)} className="flex items-center gap-1 text-muted-foreground underline underline-offset-2"><ExternalLink className="size-3" />View file</button>
        </div>
      ))}
      {done.length > 0 && (
        <Collapsible className="mt-2 pl-5">
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs font-semibold text-primary"><ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />{done.length} statement{done.length === 1 ? "" : "s"}</CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2 divide-y rounded-md border text-xs">
              {done.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <span className="min-w-36 font-medium">{s.period_start && s.period_end ? `${shortDate(s.period_start)} to ${fullDate(s.period_end)}` : `Uploaded ${shortDate(s.created_at.slice(0, 10))}`}</span>
                  <span className="tabular-nums">Balance {usd(s.closing_balance, true)}</span>
                  {s.payment_due && <span className="text-muted-foreground">Due {shortDate(s.payment_due)}{s.minimum_due ? ` · min ${usd(s.minimum_due, true)}` : ""}</span>}
                  <span className="text-muted-foreground">{s.added} lines added</span>
                  <span className="ml-auto flex gap-3">
                    <button type="button" onClick={() => onOpen(s)} className="text-primary underline underline-offset-2">Lines</button>
                    <button type="button" onClick={() => openFile(s.storage_path)} className="flex items-center gap-1 text-primary underline underline-offset-2"><ExternalLink className="size-3" />View file</button>
                  </span>
                </div>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

export function StatementSheet({ s, onClose, onSaved }: { s: Statement | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { d } = useMoney()
  const [lines, setLines] = useState<StatementLine[]>([])
  const [busy, setBusy] = useState(false)
  const [updateBill, setUpdateBill] = useState(true)
  useEffect(() => { setLines(s?.lines ?? []); setUpdateBill(true) }, [s])
  if (!s) return <Sheet open={false} />
  const done = s.status === "done"
  const account = d.accounts.find((a) => a.id === s.account_id)
  const bill = statementBillUpdate(s, account, d.bills, d.accounts)
  const fresh = lines.filter((l) => !l.already)
  const save = async () => {
    setBusy(true)
    try {
      const n = await confirmStatement(s, lines, bill && updateBill ? { id: bill.bill.id, next_due: bill.next_due, amount: bill.amount } : null)
      const open = fresh.filter((l) => !l.category_id).length
      const spent = fresh.reduce((t, l) => t + (l.amount < 0 ? -l.amount : 0), 0)
      toast.success(`${n} lines added to the ledger`, { description: [`${usd(spent, true)} in new charges.`, open ? `${open} need a category (in Needs you).` : "All categorized.", s.closing_balance !== null ? `Balance set to ${usd(s.closing_balance, true)}.` : "", bill && updateBill ? `${bill.bill.name} now due ${shortDate(bill.next_due)}, ${usd(bill.amount, true)}.` : ""].filter(Boolean).join(" "), duration: 10000 })
      await onSaved()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="font-heading text-2xl uppercase">{account?.name} statement</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-x-2">
            <AiTag />{s.period_start && s.period_end ? `${shortDate(s.period_start)} to ${shortDate(s.period_end)}` : "Period not found"} · closing balance {usd(s.closing_balance, true)}
            {s.payment_due && ` · due ${shortDate(s.payment_due)}`}{s.minimum_due ? ` · minimum ${usd(s.minimum_due, true)}` : ""}
            {" · "}{done ? `${s.added} lines added` : `${fresh.length} new, ${lines.length - fresh.length} already in the ledger`}
          </SheetDescription>
          <div className="pt-1"><button type="button" onClick={() => openFile(s.storage_path)} className="flex items-center gap-1 text-sm text-primary underline underline-offset-2"><ExternalLink className="size-3.5" />View the statement</button></div>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-8">
          <div className="divide-y rounded-lg border">
            {lines.map((l, i) => (
              <div key={i} className={cn("flex flex-wrap items-center gap-2 px-3 py-2 text-sm", l.already && "opacity-50")}>
                <span className="w-14 text-muted-foreground">{shortDate(l.date)}</span>
                <span className="min-w-0 flex-1 truncate" title={l.description}>{l.description}</span>
                {l.already ? <Badge className="bg-muted text-muted-foreground">already in</Badge>
                  : done ? null
                  : <CatSelect cats={d.cats} value={l.category_id} onChange={(v) => setLines(lines.map((x, k) => k === i ? { ...x, category_id: v } : x))} className="h-7 w-44 text-xs" />}
                <span className={cn("w-24 text-right tabular-nums", l.amount > 0 && "text-success")}>{usd(l.amount, true)}</span>
              </div>
            ))}
          </div>
          {!done && (
            <>
              {bill ? (
                <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
                  <Checkbox checked={updateBill} onCheckedChange={(v) => setUpdateBill(v === true)} className="mt-0.5" />
                  <span>Update <b>{bill.bill.name}</b>: due {shortDate(bill.bill.next_due)} → <b>{shortDate(bill.next_due)}</b>, {usd(bill.bill.amount, true)} → <b>{usd(bill.amount, true)}</b>
                    <span className="block text-xs text-muted-foreground">{bill.promo ? "0% card, so the bill is the minimum payment." : "Paid in full, so the bill is the whole statement balance."}</span></span>
                </label>
              ) : (
                <p className="text-xs text-muted-foreground">{s.payment_due ? "No statement bill for this card on Bills & debt, so only the ledger and balance update." : "No due date read off this statement, so its bill isn't changed."}</p>
              )}
              <Button className="w-full" disabled={busy || (!fresh.length && !bill)} onClick={save}>{busy ? <Spinner /> : null} Add {fresh.length} lines to the ledger{bill && updateBill ? " and update the bill" : ""}</Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
