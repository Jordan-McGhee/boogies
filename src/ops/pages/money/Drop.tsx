// Drop files: card screenshots, statements and receipts, several at once, on any day.
import { useState } from "react"
import { Link } from "react-router-dom"
import { AlertTriangle, CircleCheck, Eye, FileText, Receipt as ReceiptIcon, SkipForward, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { daysBetween, hoursSince, plural, shortDate, today, tsDay } from "@/ops/lib/format"
import { clearDrop, forget, startDrop, useDrop, working, type DropItem } from "@/ops/lib/drop"
import { ANY_FILE } from "@/ops/lib/fileDrop"
import { fileTo, listProducts, removeFile, sourceText, type Statement } from "@/ops/lib/money"
import { useMoney } from "@/ops/lib/moneyUi"
import { openFile } from "@/ops/lib/openFile"
import { p } from "@/ops/lib/paths"
import { DropBox } from "@/ops/components/DropBox"
import { SelectMenu } from "@/ops/components/SelectMenu"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Spinner } from "@/ops/ui/spinner"

const ICON: Record<DropItem["state"], React.ReactNode> = {
  up: <Spinner className="text-primary" />, reading: <Spinner className="text-primary" />, waiting: <Spinner className="text-primary" />, filing: <Spinner className="text-primary" />,
  filed: <CircleCheck className="text-success" />, receipt: <ReceiptIcon className="text-success" />, ask: <AlertTriangle className="text-warning" />,
  skip: <SkipForward className="text-muted-foreground" />, error: <AlertTriangle className="text-destructive" />,
}

export default function Drop() {
  const { d } = useMoney()
  const { items } = useDrop()
  const busy = items.some(working)
  const inQueue = new Set(items.filter(working).map((x) => x.id))
  // Anything that never made it into the books, from this drop or an earlier one.
  const open = d.statements.filter((s) => !inQueue.has(s.id) && (s.status === "review" || s.status === "error" || (s.status === "reading" && hoursSince(s.created_at) > 0.1)))
  const receipts = d.receipts.filter((r) => r.status === "review").length
  const cards = d.accounts.filter((a) => a.kind === "card" || (a.kind === "loan" && a.feed !== "mercury"))
  const t = today()
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        {d.filesReady
          ? <DropBox title="Drop screenshots, statements and receipts" sub="Several at once, any day of the month" accept={ANY_FILE} onFiles={startDrop} className="py-10" />
          : <p className="rounded-xl border border-warning/50 bg-warning/5 p-4 text-sm text-warning">Uploads need one database step first. Run the "money files" SQL in Supabase, then refresh this page.</p>}

        {items.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{busy ? "Working through them" : "This drop"}</CardTitle>
              <CardDescription>{busy ? "You can leave this page. Keep ops open until they finish." : "Your plan already uses what came in."}</CardDescription>
              {!busy && <CardAction><Button size="sm" variant="outline" onClick={clearDrop}>Clear list</Button></CardAction>}
            </CardHeader>
            <CardContent className="divide-y">
              {items.map((x) => (
                <div key={x.key} className="flex items-start gap-3 py-3 first:pt-0">
                  <span className="mt-0.5 [&>svg]:size-5">{ICON[x.state]}</span>
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{x.name}</p><p className={cn("text-xs text-muted-foreground", x.state === "error" && "text-destructive", x.state === "ask" && "text-warning")}>{x.note}</p></div>
                  {x.as_of && <span className="shrink-0 text-xs text-muted-foreground">as of {shortDate(x.as_of)}</span>}
                </div>
              ))}
              {!busy && (d.updates.length + receipts > 0) && <div className="pt-4"><Button asChild className="max-sm:w-full"><Link to={p("/money/check")}>Check off {plural(d.updates.length + receipts, "update")}</Link></Button></div>}
            </CardContent>
          </Card>
        )}

        {open.length > 0 && d.filesReady && (
          <Card className="border-warning/50">
            <CardHeader><CardTitle>Not in your books yet</CardTitle><CardDescription>Tell ops what these are and it files them.</CardDescription></CardHeader>
            <CardContent className="divide-y">{open.map((s) => <Unfiled key={s.id} s={s} />)}</CardContent>
          </Card>
        )}
      </div>

      <Card className="lg:col-span-2">
        <CardHeader><CardTitle>What ops has now</CardTitle><CardDescription>A fresh screenshot of an old one helps your plan most.</CardDescription></CardHeader>
        <CardContent className="divide-y">
          {[...cards].sort((a, b) => (a.balance_as_of ?? "").localeCompare(b.balance_as_of ?? "")).map((a) => {
            const old = a.feed !== "mercury" && a.kind === "card" && (!a.balance_as_of || daysBetween(a.balance_as_of, t) > 14)
            return <div key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0"><span className="font-medium">{a.name}</span><span className={cn("text-right text-xs text-muted-foreground", old && "text-warning")}>{sourceText(a)}</span></div>
          })}
          <div className="space-y-1.5 pt-3 text-xs text-muted-foreground">
            <p>Mercury, HaHa and VTM come in on their own every hour.</p>
            <p>Show the balance, the due date and the newest charges in each screenshot. Scroll far enough back to overlap the last one.</p>
            <p>A name like "amex | 12.26" tells ops the card and the day when the picture doesn't.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function Unfiled({ s }: { s: Statement }) {
  const { d, reload } = useMoney()
  const [acct, setAcct] = useState(s.account_id ?? "")
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const run = async (what: () => Promise<unknown>, said: string) => {
    setBusy(true)
    try { await what(); forget(s.id); toast.success(said); await reload() }
    catch (e) { toast.error("Couldn't do that", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false); setSure(false) }
  }
  const name = s.file_name ?? (s.account_id ? `${d.accounts.find((a) => a.id === s.account_id)?.name ?? "Card"} file` : "File")
  return (
    <div className="space-y-2.5 py-3.5 first:pt-0">
      <div className="flex items-start gap-3">
        <FileText className="mt-0.5 size-5 shrink-0 text-warning" />
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{name}</p>
          <p className="text-xs text-muted-foreground">Added {shortDate(tsDay(s.created_at))}{s.lines?.length ? `, ${plural(s.lines.length, "line")} read` : ""}. {s.error ?? (s.status === "reading" ? "It stopped before it finished." : "Ready to file.")}</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:pl-8">
        <SelectMenu aria-label="Account" value={acct} onChange={(e) => setAcct(e.target.value)} disabled={busy} className="max-sm:w-full">
          <option value="">Pick the account</option>
          {d.accounts.filter((a) => ["card", "loan"].includes(a.kind) && a.feed !== "mercury").map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </SelectMenu>
        <Button size="sm" className="h-9" disabled={busy || !acct} onClick={() => run(() => fileTo(s.id, { account_id: acct }), "Filed. Check off what changed")}>{busy && <Spinner />} File it</Button>
        {!s.lines?.length && <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => run(async () => fileTo(s.id, { as: "receipt", products: await listProducts() }), "Read as a receipt")}>It's a receipt</Button>}
        <Button size="sm" variant="ghost" className="h-9" onClick={() => openFile(s.storage_path)}><Eye /> View</Button>
        <Button size="sm" variant="ghost" className={cn("h-9", sure && "text-destructive")} disabled={busy} onClick={() => (sure ? run(() => removeFile(s), "File removed") : setSure(true))}><Trash2 /> {sure ? "Tap again to remove" : "Remove"}</Button>
      </div>
    </div>
  )
}
