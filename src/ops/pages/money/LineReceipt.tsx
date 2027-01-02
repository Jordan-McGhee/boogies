// The receipt spot on a ledger line: add one, or open the one that's there.
import { useState } from "react"
import { Paperclip } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useData } from "@/ops/lib/api"
import { PHOTOS_PDF } from "@/ops/lib/fileDrop"
import { daysBetween, shortDate } from "@/ops/lib/format"
import { attachReceipt, linkReceipt, listProducts, rereadReceipt, usd, type Receipt, type Txn } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { DropBox } from "@/ops/components/DropBox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { ReceiptSheet } from "./Receipts"

const NONE = ["transfer", "loan", "tax", "commission", "investor"]

/** The button. `missing` marks a cost that should have one. */
export function LineReceipt({ t, locked, missing, onAdd, onOpen }: { t: Txn; locked: boolean; missing: boolean; onAdd: () => void; onOpen: (r: Receipt) => void }) {
  const { d } = useMoney()
  const cls = "inline-flex items-center gap-1 font-sans text-xs font-semibold normal-case tracking-normal underline underline-offset-2"
  if (t.receipt_id) {
    const r = d.receipts.find((x) => x.id === t.receipt_id)
    if (!r) return <span className="text-xs">Yes</span>
    if (r.status === "reading") return <span className="text-xs text-muted-foreground">Reading it</span>
    const todo = r.status === "review" || r.status === "error"
    return <button type="button" className={cn(cls, todo ? "text-warning" : "text-foreground")} onClick={() => onOpen(r)}><Paperclip className="size-3.5" />{r.status === "review" ? "Check it" : r.status === "error" ? "Couldn't read" : "View"}</button>
  }
  if (locked || t.amount >= 0 || NONE.includes(d.cats.find((c) => c.id === t.category_id)?.kind ?? "")) return null
  return <button type="button" className={cn(cls, missing ? "text-warning" : "text-muted-foreground")} onClick={onAdd}>Add receipt</button>
}

/** The add window and the receipt panel, once per page. */
export function LineReceiptPanels({ line, receipt, onLine, onReceipt }: { line: Txn | null; receipt: Receipt | null; onLine: (t: Txn | null) => void; onReceipt: (r: Receipt | null) => void }) {
  const { d, reload } = useMoney()
  const products = useData(listProducts)
  const [busy, setBusy] = useState(false)
  const say = (e: unknown) => toast.error("Couldn't add the receipt", { description: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) })
  const add = async (files: File[]) => {
    if (!line) return
    setBusy(true)
    try {
      const id = await attachReceipt(line, files[0])
      onLine(null)
      toast.success("Receipt added", { description: files.length > 1 ? "A line takes one receipt, so only the first was used. Use Drop files for the rest." : "Ops is reading it. Then you can check the items and add stock." })
      await reload()
      // Reading takes a few seconds. The line already has its receipt either way.
      void rereadReceipt(id, products.data ?? []).catch(() => null).then(() => reload())
    } catch (e) { say(e) } finally { setBusy(false) }
  }
  const pick = async (r: Receipt) => {
    if (!line) return
    setBusy(true)
    try { await linkReceipt(line, r); onLine(null); toast.success("Receipt linked"); await reload() } catch (e) { say(e) } finally { setBusy(false) }
  }
  // Receipts with no charge yet, closest amount first.
  const off = (r: Receipt) => Math.abs((r.total ?? 0) + (line?.amount ?? 0))
  const free = line ? d.receipts.filter((r) => !r.txn_id && r.total !== null && r.status !== "reading" && off(r) <= Math.max(1, Math.abs(line.amount) * 0.1)
    && (!r.receipt_date || Math.abs(daysBetween(r.receipt_date, line.posted_on)) <= 14)).sort((a, b) => off(a) - off(b)).slice(0, 5) : []
  return (
    <>
      <Dialog open={!!line} onOpenChange={(o) => !o && !busy && onLine(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add a receipt</DialogTitle><DialogDescription>{line && `${line.counterparty || line.description}, ${shortDate(line.posted_on)}, ${usd(Math.abs(line.amount))}`}</DialogDescription></DialogHeader>
          <div className="grid grid-cols-1 gap-4">
            <DropBox title="Drop a photo or PDF" sub="It goes on this line" button="Choose a file" accept={PHOTOS_PDF} onFiles={add} busy={busy} />
            {free.length > 0 && (
              <div>
                <p className="text-sm font-semibold">Or use one you already added</p>
                <div className="divide-y">
                  {free.map((r) => (
                    <button key={r.id} type="button" disabled={busy} onClick={() => pick(r)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left font-sans text-sm normal-case tracking-normal hover:bg-muted/40">
                      <span className="min-w-0 truncate">{r.vendor ?? "Receipt"}{r.receipt_date && <span className="text-muted-foreground">, {shortDate(r.receipt_date)}</span>}</span><span className="tabular-nums">{usd(r.total)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <ReceiptSheet r={receipt} onClose={() => onReceipt(null)} products={products.data ?? []} onSaved={async () => { onReceipt(null); await reload() }} />
    </>
  )
}
