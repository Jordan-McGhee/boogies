import { useEffect, useRef, useState } from "react"
import { AiTag } from "@/ops/components/Ai"
import { Input } from "@/ops/ui/input"
import { Pager } from "@/ops/components/Paged"
import { PAGE_SIZE, usePaged } from "@/ops/lib/paged"
import { Link } from "react-router-dom"
import { Package, ShoppingCart, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useData } from "@/ops/lib/api"
import { addDays, shortDate, today } from "@/ops/lib/format"
import { addReceipts, confirmReceipt, deleteReceipt, listProducts, receiptUrl, rereadReceipt, usd, type Receipt, type ReceiptLine } from "@/ops/lib/money"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/ops/ui/sheet"
import { Spinner } from "@/ops/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"
import { CatSelect } from "./parts"
import { selectCls, useMoney } from "@/ops/lib/moneyUi"
import { useMember } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { lastShoppingMiles, logShoppingRun, shoppingRunOn } from "@/ops/lib/shoppingRuns"

const STATUS: Record<Receipt["status"], [string, string]> = {
  reading: ["Reading", "bg-muted text-muted-foreground"],
  review: ["Check", "bg-warning/15 text-warning"],
  done: ["Done", "bg-success/15 text-success"],
  personal: ["Personal", "bg-muted text-muted-foreground"],
  error: ["Couldn't read", "bg-destructive/15 text-destructive"],
}
const TYPE_CLS: Record<ReceiptLine["type"], string> = {
  stock: "bg-secondary text-primary", personal: "bg-destructive/15 text-destructive", supplies: "bg-muted text-foreground", other: "bg-muted text-muted-foreground",
}
const TYPES: ReceiptLine["type"][] = ["stock", "personal", "supplies", "other"]

export default function Receipts() {
  const { d, reload } = useMoney()
  const products = useData(listProducts)
  const [filter, setFilter] = useState("open")
  const [open, setOpen] = useState<Receipt | null>(null)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const reading = d.receipts.some((r) => r.status === "reading")

  // While anything is being read, check back every few seconds.
  useEffect(() => {
    if (!reading) return
    const id = setInterval(() => { void reload() }, 5000)
    return () => clearInterval(id)
  }, [reading, reload])

  const add = async (files: File[]) => {
    files = files.filter((f) => f.type.startsWith("image/") || f.type === "application/pdf")
    if (!files.length) return
    setBusy(true)
    try { await addReceipts(files, "upload", products.data ?? await listProducts()); toast.success(`${files.length} added`, { description: "Reading now." }); await reload() }
    catch (e) { toast.error("Couldn't upload", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }

  const [q, setQ] = useState("")
  const list = d.receipts.filter((r) => (filter === "all" || (filter === "open" ? ["reading", "review", "error"].includes(r.status) : ["done", "personal"].includes(r.status)))
    && (!q.trim() || `${r.vendor ?? ""} ${(r.lines ?? []).map((l) => l.name).join(" ")}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => (b.receipt_date ?? b.created_at).localeCompare(a.receipt_date ?? a.created_at))
  const paged = usePaged(list, PAGE_SIZE, `${filter}|${q}`)
  const month = d.receipts.filter((r) => (r.receipt_date ?? r.created_at).slice(0, 7) === new Date().toISOString().slice(0, 7))

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
      <div className="space-y-4">
        <input ref={input} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void add(f) }} />
        <button type="button" onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void add([...e.dataTransfer.files]) }}
          className={cn("flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-primary/40 bg-card px-4 py-8 text-center normal-case tracking-normal hover:bg-secondary/40", drag && "bg-secondary/60")}>
          {busy ? <Spinner className="size-7 text-primary" /> : <Upload className="size-7 text-primary" />}
          <span className="font-heading text-lg font-bold uppercase tracking-wider">Drop receipts here</span>
          <span className="text-xs text-muted-foreground">Photos or PDFs, as many as you like. No tagging needed.</span>
        </button>
        <Card className="gap-2 py-4"><CardContent className="space-y-1 px-4 text-xs text-muted-foreground">
          <p className="text-sm font-semibold text-foreground">What happens to each one</p>
          <p className="flex items-center gap-2"><AiTag /> AI reads the store, date, total, tax, card and every line.</p>
          <p>Personal lines are split off so they never count as business costs.</p>
          <p>It finds the matching bank or card charge (same amount within $1, within a few days).</p>
          <p>Stock lines can go straight to Stock, with shelf-life dates like Log stock.</p>
        </CardContent></Card>
      </div>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Receipts</CardTitle>
          <CardDescription>This month · {month.length} receipts · {usd(month.reduce((s, r) => s + (r.total ?? 0), 0), true)}</CardDescription>
          <CardAction>
            <ToggleGroup type="single" size="sm" value={filter} onValueChange={(v) => v && setFilter(v)} className="rounded-lg border p-0.5">
              {[["open", "To check"], ["done", "Done"], ["all", "All"]].map(([v, l]) => <ToggleGroupItem key={v} value={v} className="h-7 px-2.5 text-[11px] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{l}</ToggleGroupItem>)}
            </ToggleGroup>
          </CardAction>
        </CardHeader>
        <CardContent className="divide-y">
          <div className="pb-3"><Input aria-label="Search receipts" placeholder="Search store or item" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-64 max-w-full" /></div>
          {!list.length && <p className="py-6 text-center text-sm text-muted-foreground">{q ? "Nothing matches." : filter === "open" ? "Nothing to check." : "No receipts yet."}</p>}
          {paged.rows.map((r) => (
            <button key={r.id} type="button" disabled={r.status === "reading"} onClick={() => setOpen(r)} className="flex w-full items-center gap-3 py-3 text-left normal-case tracking-normal hover:bg-muted/40 disabled:opacity-70">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-secondary/50 text-[10px] font-bold uppercase text-primary">{r.status === "reading" ? <Spinner className="size-4" /> : r.via}</div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{r.vendor ?? (r.status === "reading" ? "Reading…" : "Receipt")}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[r.receipt_date && shortDate(r.receipt_date), r.card_last4 && `card ••${r.card_last4}`, d.cats.find((c) => c.id === r.category_id)?.label, r.personal_amount > 0 && `${usd(r.personal_amount, true)} personal`, !r.txn_id && r.status === "review" && "no matching charge yet"].filter(Boolean).join(" · ")}
                </p>
              </div>
              {(r.lines ?? []).some((l) => l.type === "stock") && <Package className={cn("size-4", r.stock_added_at ? "text-success" : "text-muted-foreground")} aria-label={r.stock_added_at ? "Stock added" : "Has stock lines"} />}
              {r.total !== null && <span className="text-sm tabular-nums">{usd(r.total, true)}</span>}
              <Badge className={cn("w-24 justify-center", STATUS[r.status][1])}>{STATUS[r.status][0]}</Badge>
            </button>
          ))}
          <Pager {...paged} className="border-0" />
        </CardContent>
      </Card>

      <ReceiptSheet r={open} onClose={() => setOpen(null)} products={products.data ?? []} onSaved={async () => { setOpen(null); await reload() }} />
    </div>
  )
}

function ReceiptSheet({ r, onClose, onSaved, products }: { r: Receipt | null; onClose: () => void; onSaved: () => Promise<void>; products: Awaited<ReturnType<typeof listProducts>> }) {
  const { d } = useMoney()
  const [lines, setLines] = useState<ReceiptLine[]>([])
  const [cat, setCat] = useState<string | null>(null)
  const [txn, setTxn] = useState<string | null>(null)
  const [addStock, setAddStock] = useState(true)
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const me = useMember()
  // Shopping run: on by default for a recent stock receipt that isn't on a run yet.
  const [run, setRun] = useState(false)
  const [runMiles, setRunMiles] = useState("")
  const [runHours, setRunHours] = useState("")
  const day = r?.receipt_date ?? null
  const sameDay = useData(() => (day ? shoppingRunOn(me.id, day) : Promise.resolve(null)), [me.id, day])
  const lastMiles = useData(() => lastShoppingMiles(me.id), [me.id])

  useEffect(() => {
    if (!r) return
    const recent = !r.receipt_date || Date.now() - new Date(r.receipt_date).getTime() < 14 * 864e5
    setRun(r.trip_id === null && recent && (r.lines ?? []).some((l) => l.type === "stock")); setRunMiles(""); setRunHours("")
    setLines(r.lines ?? []); setCat(r.category_id); setTxn(r.txn_id); // An old receipt's stock is long gone: don't add it to storage (or its dates to Dating out) unless asked.
    setAddStock(!r.stock_added_at && (!r.receipt_date || Date.now() - new Date(r.receipt_date).getTime() < 14 * 864e5)); setUrl(null)
    if (r.storage_path) receiptUrl(r.storage_path).then(setUrl)
  }, [r])

  if (!r) return <Sheet open={false} />
  const amt = r.total ?? 0
  // Charges near this receipt for the picker: unmatched money-out lines within ±10 days.
  const near = d.txns.filter((t) => t.amount < 0 && (!t.receipt_id || t.receipt_id === r.id) && (!r.receipt_date || Math.abs(new Date(t.posted_on).getTime() - new Date(r.receipt_date).getTime()) <= 10 * 864e5))
    .sort((a, b) => Math.abs(Math.abs(a.amount) - amt) - Math.abs(Math.abs(b.amount) - amt)).slice(0, 15)
  const personal = lines.filter((l) => l.type === "personal").reduce((s, l) => s + Number(l.amount || 0), 0)
  const stockCount = lines.filter((l) => l.type === "stock").length
  const acct = (id: string) => d.accounts.find((a) => a.id === id)?.name ?? ""

  // trip_id is undefined until the shopping-runs SQL is run, so the option stays hidden till then.
  const canRun = r.trip_id === null && !!r.receipt_date
  const joins = sameDay.data
  const milesNum = Number(runMiles) || 0
  const save = async () => {
    setBusy(true)
    try {
      await confirmReceipt(r, { txn_id: txn, category_id: cat, lines, addStock: addStock && stockCount > 0 && !r.stock_added_at, products })
      let runNote = ""
      if (canRun && run) {
        const res = await logShoppingRun({ memberId: me.id, receipt: { id: r.id, vendor: r.vendor, total: r.total, receipt_date: r.receipt_date, trip_id: null }, date: r.receipt_date!, miles: milesNum, hours: Number(runHours) || 0 })
        runNote = res.created ? " Shopping run logged." : " Added to that day's shopping run."
      }
      toast.success("Saved", { description: (addStock && stockCount && !r.stock_added_at ? `Books updated and ${stockCount} stock lines added to Stock.` : "Books updated.") + runNote })
      await onSaved()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  const retry = async () => {
    setBusy(true)
    try { await rereadReceipt(r.id, products); toast.success("Read again"); await onSaved() }
    catch (e) { toast.error("Still couldn't read it", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  const remove = async () => {
    setBusy(true)
    try { await deleteReceipt(r); toast("Receipt deleted"); await onSaved() }
    catch (e) { toast.error("Couldn't delete", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }

  return (
    <Sheet open={!!r} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="font-heading text-2xl uppercase">{r.vendor ?? "Receipt"}</SheetTitle>
          <SheetDescription className="flex items-center gap-2">{r.status !== "error" && <AiTag />}{r.status === "error" ? r.error : "Read by AI. Fix anything that's wrong, then save."}</SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-8">
          {url && (r.media_type === "application/pdf"
            ? <a href={url} target="_blank" rel="noreferrer" className="block rounded-lg border p-3 text-sm font-semibold text-primary underline">Open the PDF</a>
            : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Receipt" className="max-h-72 w-full rounded-lg border object-contain" /></a>)}
          {r.status === "error" ? (
            <div className="flex gap-2"><Button onClick={retry} disabled={busy}>{busy && <Spinner />} Try again</Button><Button variant="outline" onClick={remove} disabled={busy}><Trash2 /> Delete</Button></div>
          ) : <>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <Field label="Date" value={r.receipt_date ? shortDate(r.receipt_date) : "—"} />
              <Field label="Total" value={usd(r.total, true)} />
              <Field label="Card" value={r.card_last4 ? `••${r.card_last4}` : "—"} />
              <Field label="Tax" value={usd(r.tax, true)} />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Category (business part)</p>
              <CatSelect cats={d.cats} value={cat} onChange={setCat} className="w-full" />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Matching charge</p>
              <select aria-label="Matching charge" className={cn(selectCls, "w-full")} value={txn ?? ""} onChange={(e) => setTxn(e.target.value || null)}>
                <option value="">Not in the ledger yet</option>
                {near.map((t) => <option key={t.id} value={t.id}>{shortDate(t.posted_on)} · {usd(t.amount, true)} · {t.description.slice(0, 34)} · {acct(t.account_id)}</option>)}
              </select>
              {!txn && <p className="text-xs text-muted-foreground">Card charges show up after you upload that card's statement. You can link it then.</p>}
            </div>
            {lines.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Lines</p>
                <div className="divide-y rounded-lg border">
                  {lines.map((l, i) => (
                    <div key={i} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <span className="w-7 text-muted-foreground">{l.qty}×</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate" title={l.name}>{l.name}</span>
                        {l.type === "stock" && (() => {
                          const shelf = products.find((p) => p.name.toLowerCase() === (l.matched_product ?? l.name).toLowerCase())?.shelf_life_days ?? l.shelf_life_days
                          return <span className="block text-[11px] text-muted-foreground">{shelf ? `Expires ≈ ${shortDate(addDays(r.receipt_date ?? today(), shelf))} (estimated)` : "No expiry estimate"}</span>
                        })()}
                      </span>
                      <span className="tabular-nums">{usd(l.amount, true)}</span>
                      <select aria-label={`Type for ${l.name}`} value={l.type} onChange={(e) => setLines(lines.map((x, k) => k === i ? { ...x, type: e.target.value as ReceiptLine["type"] } : x))}
                        className={cn("h-7 w-24 rounded-md border-0 px-1.5 text-xs font-semibold capitalize [&>option]:bg-card", TYPE_CLS[l.type])}>
                        {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
                {personal > 0 && <p className="mt-2 text-xs text-muted-foreground">{usd(personal, true)} personal (plus its share of tax) stays out of business costs.</p>}
                {stockCount > 0 && !r.stock_added_at && (
                  <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={addStock} onCheckedChange={(v) => setAddStock(!!v)} /> Add the {stockCount} stock lines to Stock</label>
                )}
                {r.stock_added_at && <p className="mt-2 text-xs text-success">Stock lines already added to Stock.</p>}
              </div>
            )}
            {r.trip_id && <p className="flex items-center gap-2 text-xs text-success"><ShoppingCart className="size-3.5" />On a shopping run. <Link to={p(`/trips/${r.trip_id}`)} className="font-semibold underline">Open trip</Link></p>}
            {canRun && (
              <div className="space-y-3 rounded-lg border p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold"><Checkbox checked={run} onCheckedChange={(v) => setRun(!!v)} /><ShoppingCart className="size-4 text-primary" /> Log as a shopping run</label>
                {run && (joins
                  ? <p className="text-xs text-muted-foreground">Joins your {shortDate(r.receipt_date!)} shopping run ({joins.miles} mi). Change miles on the trip if this stop added any.</p>
                  : <>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="space-y-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Round-trip miles
                        <Input inputMode="decimal" placeholder={lastMiles.data ? String(lastMiles.data) : "0"} value={runMiles} onChange={(e) => setRunMiles(e.target.value)} className="h-9 text-sm normal-case tracking-normal text-foreground" />
                      </label>
                      <label className="space-y-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Hours (optional)
                        <Input inputMode="decimal" placeholder="0" value={runHours} onChange={(e) => setRunHours(e.target.value)} className="h-9 text-sm normal-case tracking-normal text-foreground" />
                      </label>
                    </div>
                    <p className="text-xs text-muted-foreground">{lastMiles.data && !runMiles ? <>Last run was {lastMiles.data} mi. <button type="button" className="font-semibold text-primary underline" onClick={() => setRunMiles(String(lastMiles.data))}>Use it</button>. </> : null}Starts a {shortDate(r.receipt_date!)} trip in Trips. Other receipts from that day join it.</p>
                  </>)}
              </div>
            )}
            <div className="flex gap-2">
              <Button className="flex-1" disabled={busy || r.status === "reading"} onClick={save}>{busy ? <><Spinner /> Saving…</> : "Looks right"}</Button>
              <Button variant="outline" size="icon" aria-label="Delete receipt" disabled={busy} onClick={remove}><Trash2 /></Button>
            </div>
          </>}
        </div>
      </SheetContent>
    </Sheet>
  )
}
function Field({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{label}</p><p className="font-medium">{value}</p></div>
}
