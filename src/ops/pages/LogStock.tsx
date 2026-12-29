import { useRef, useState } from "react"
import { AiTag } from "@/ops/components/Ai"
import { ScanLine, Upload, CalendarRange, Trash2, Plus, Sparkles, Info, Camera } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { PHOTOS, PHOTOS_PDF, useFileDrop } from "@/ops/lib/fileDrop"
import { DatePicker } from "@/ops/components/DatePicker"
import { TextLink } from "@/ops/components/TextLink"
import { PageTitle } from "@/ops/Layout"
import { listProducts, useData, type Category, type Product } from "@/ops/lib/api"
import { addDays, daysBetween, num, plural, shortDate, today } from "@/ops/lib/format"
import { toAttachment } from "@/ops/lib/files"
import { callFunction, PHOTO_BUCKET, supabase } from "@/ops/lib/supabase"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Input } from "@/ops/ui/input"
import { Badge } from "@/ops/ui/badge"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Alert, AlertDescription } from "@/ops/ui/alert"
import { ProductList } from "@/ops/components/ProductList"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ops/ui/table"

type ReadItem = { name: string; qty: number; matched_product: string | null; category: Category | null; shelf_life_days: number | null; expires_on: string | null; machine_stock: boolean }
type ReadResult = { purchased_on: string | null; store: string | null; items: ReadItem[] }
type Item = { key: number; name: string; qty: string; exp: string; manual: boolean; product: Product | null; category: Category | null; shelf: number | null }

let keySeq = 1

export default function LogStock() {
  const products = useData(listProducts)
  const [state, setState] = useState<"empty" | "reading" | "done">("empty")
  const [items, setItems] = useState<Item[]>([])
  const [purchased, setPurchased] = useState(today())
  const [receipt, setReceipt] = useState<File | null>(null)
  const [dateShots, setDateShots] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const scanInput = useRef<HTMLInputElement>(null)
  const uploadInput = useRef<HTMLInputElement>(null)
  const datesInput = useRef<HTMLInputElement>(null)

  const estimate = (it: Item) => {
    const days = it.product?.shelf_life_days ?? it.shelf
    return days ? addDays(purchased, days) : ""
  }

  const read = async (file: File, shots: File[]) => {
    setReceipt(file); setState("reading")
    try {
      const r = await callFunction<ReadResult>("ops-ai", {
        mode: "receipt", today: today(),
        receipt: await toAttachment(file),
        date_photos: await Promise.all(shots.map(toAttachment)),
        products: (products.data ?? []).map((x) => x.name),
      })
      const byName = new Map((products.data ?? []).map((x) => [x.name.toLowerCase(), x]))
      if (r.purchased_on && r.purchased_on <= today()) setPurchased(r.purchased_on)
      // Things like paper towels come back flagged, so they start off the list.
      const kept = r.items.filter((i) => i.machine_stock)
      const dropped = r.items.length - kept.length
      setItems(kept.map((i) => {
        const product = i.matched_product ? byName.get(i.matched_product.toLowerCase()) ?? null : null
        return { key: keySeq++, name: product?.name ?? i.name, qty: String(i.qty || 1), exp: i.expires_on ?? "", manual: false, product, category: product?.category ?? i.category, shelf: i.shelf_life_days }
      }))
      setState("done")
      if (dropped) toast(`Left off ${plural(dropped, "item")} that isn't machine stock`, { description: r.items.filter((i) => !i.machine_stock).map((i) => i.name).join(", ") })
    } catch (e) {
      setState(items.length ? "done" : "empty")
      toast.error("Couldn't read the receipt", { description: e instanceof Error ? e.message : String(e) })
    }
  }

  const addReceipt = (files: File[]) => {
    if (!files.length) return
    if (files.length > 1) toast.info("One receipt at a time here", { description: `Reading ${files[0].name}. Save it, then add the next one.` })
    void read(files[0], dateShots)
  }
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; addReceipt(f) }
  const addDates = (fs: File[]) => {
    if (!fs.length) return
    const next = [...dateShots, ...fs]; setDateShots(next)
    if (receipt) read(receipt, next)
    else toast.success(`${plural(fs.length, "photo")} added`, { description: "They'll be read along with the receipt." })
  }
  const receiptDrop = useFileDrop({ accept: PHOTOS_PDF, onFiles: addReceipt, disabled: state === "reading" })
  const datesDrop = useFileDrop({ accept: PHOTOS, onFiles: addDates, disabled: state === "reading" })

  const update = (key: number, patch: Partial<Item>) => setItems((xs) => xs.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  const remove = (it: Item) => {
    const before = items
    setItems(items.filter((i) => i.key !== it.key))
    toast(`Removed ${it.name || "item"}`, { description: "It won't be added to stock.", action: { label: "Undo", onClick: () => setItems(before) } })
  }
  const addByHand = () => { setItems([...items, { key: keySeq++, name: "", qty: "1", exp: "", manual: true, product: null, category: null, shelf: null }]); setState("done") }

  const save = async () => {
    const rows = items.filter((i) => i.name.trim() && num(i.qty) > 0)
    if (!rows.length) return
    setSaving(true)
    try {
      const { data: u } = await supabase.auth.getUser()
      let receipt_path: string | null = null
      if (receipt && u.user) {
        const ext = receipt.type === "application/pdf" ? "pdf" : "jpg"
        const path = `${u.user.id}/receipts/${purchased}-${crypto.randomUUID()}.${ext}`
        const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, receipt, { contentType: receipt.type || "image/jpeg" })
        if (!up.error) receipt_path = path
      }
      // Find or create each product, then add the stock rows.
      const known = new Map((products.data ?? []).map((x) => [x.name.toLowerCase(), x]))
      const stock = []
      for (const it of rows) {
        const name = it.name.trim()
        let prod = it.product ?? known.get(name.toLowerCase()) ?? null
        if (!prod) {
          const { data, error } = await supabase.from("ops_products")
            .upsert({ name, category: it.category, shelf_life_days: it.shelf }, { onConflict: "name" })
            .select("id, name, category, haha_product_id, shelf_life_days").single()
          if (error) throw error
          prod = data as Product
          known.set(name.toLowerCase(), prod)
        }
        const est = it.exp ? "" : estimate({ ...it, product: prod })
        stock.push({
          product_id: prod.id, qty: Math.round(num(it.qty)), purchased_on: purchased, location: "storage", receipt_path,
          expires_on: it.exp || est || null, expiry_is_estimate: !it.exp && !!est, created_by: u.user?.id ?? null,
        })
      }
      const { error } = await supabase.from("ops_stock_items").insert(stock)
      if (error) throw error
      toast.success(`${plural(stock.length, "item")} saved to stock`, { description: <>Expiring items will show on <TextLink to="/home">Home</TextLink> 30 days ahead.</> })
      setItems([]); setReceipt(null); setDateShots([]); setState("empty"); products.reload()
    } catch (e) {
      toast.error("Couldn't save stock", { description: e instanceof Error ? e.message : String(e) })
    } finally { setSaving(false) }
  }

  const nameCell = (it: Item) => it.manual
    ? <Input aria-label="Product" placeholder="Product name" list="ops-products" value={it.name} className="h-10"
        onChange={(e) => update(it.key, { name: e.target.value, product: products.data?.find((x) => x.name.toLowerCase() === e.target.value.toLowerCase()) ?? null })} />
    : <span className="font-medium">{it.name}{!it.product && <Badge variant="outline" className="ml-2 text-3xs">New</Badge>}</span>

  const expiryCell = (it: Item) => {
    const est = estimate(it)
    return (
      <div className="space-y-1">
        <DatePicker value={it.exp || est} label={`Expiration for ${it.name}`} placeholder="Add expiry" min={today()} className="h-10 w-full" onChange={(v) => update(it.key, { exp: v })} />
        {it.exp
          ? <p className="text-xs text-muted-foreground">{daysBetween(today(), it.exp)} days left · <button type="button" className="underline underline-offset-2" onClick={() => update(it.key, { exp: "" })}>clear</button></p>
          : est
            ? <p className="flex items-center gap-1 text-xs text-warning"><Sparkles className="size-3" /> Estimated from usual shelf life ({daysBetween(today(), est)} days). Pick a date to change it.</p>
            : <p className="text-xs text-muted-foreground">No estimate for this item</p>}
      </div>
    )
  }

  return (
    <>
      <PageTitle title="Log new stock" sub={<>Scan a receipt. Expiration dates fill in from each item’s usual shelf life. <TextLink to="/stock">Back to Stock</TextLink></>} />
      <datalist id="ops-products">{products.data?.map((x) => <option key={x.id} value={x.name} />)}</datalist>
      <input ref={scanInput} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      <input ref={uploadInput} type="file" accept="image/*,application/pdf" hidden onChange={pick} />
      <input ref={datesInput} type="file" accept="image/*" multiple hidden onChange={(e) => {
        const fs = Array.from(e.target.files ?? []); e.target.value = ""; addDates(fs)
      }} />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card {...receiptDrop.bind} className={cn("items-center gap-3 border-2 border-dashed border-primary/40 bg-card/60 py-8 text-center transition-colors", receiptDrop.over && "border-primary bg-primary/10")}>
          <ScanLine className="size-8 text-primary" />
          <p className="flex items-center gap-2 text-sm font-semibold">Scan or upload a receipt <AiTag /></p>
          <p className="-mt-2 text-xs text-muted-foreground">{receipt ? receipt.name : <>Photo or PDF<span className="hidden pointer-fine:inline">. Drop it here or press Upload.</span></>}</p>
          <div className="flex gap-2">
            <Button onClick={() => scanInput.current?.click()} disabled={state === "reading"}>{state === "reading" ? <><Spinner /> Reading…</> : <><ScanLine /> Scan</>}</Button>
            <Button variant="outline" onClick={() => uploadInput.current?.click()} disabled={state === "reading"}><Upload /> Upload</Button>
          </div>
        </Card>
        <Card {...datesDrop.bind} className={cn("items-center gap-3 border-2 border-dashed py-8 text-center transition-colors", datesDrop.over && "border-primary bg-primary/10")}>
          <CalendarRange className="size-8 text-primary" />
          <p className="text-sm font-semibold">Snap date stamps (optional)</p>
          <p className="-mt-2 px-6 text-xs text-muted-foreground">Receipts don't print expiration dates. A photo of the case fills them in.<span className="hidden pointer-fine:inline"> Drop photos here.</span></p>
          <Button variant="outline" onClick={() => datesInput.current?.click()} disabled={state === "reading"}><Camera /> Add photos{dateShots.length ? ` · ${dateShots.length}` : ""}</Button>
        </Card>
      </div>

      {state === "empty" && (
        <Alert><Info /><AlertDescription>Scan a receipt to fill in the list. You can also <button type="button" onClick={addByHand} className="font-semibold text-primary underline underline-offset-4">add items by hand</button>.</AlertDescription></Alert>
      )}

      {state === "reading" && (
        <Card><CardContent className="space-y-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="flex gap-4"><Skeleton className="shimmer h-10 flex-1" /><Skeleton className="shimmer h-10 w-20" /><Skeleton className="shimmer h-10 w-40" /><Skeleton className="shimmer h-10 w-10" /></div>)}
        </CardContent></Card>
      )}

      {state === "done" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">{receipt ? "From your receipt" : "New stock"} <Badge variant="secondary">{plural(items.length, "item")}</Badge></CardTitle>
            <CardDescription>Expiration dates are estimated from each product's usual shelf life. Change any that's off, like from the date on the case. Remove anything that isn't machine stock.</CardDescription>
            <div className="flex flex-wrap items-center gap-2 pt-2 text-xs text-muted-foreground">Bought on
              <DatePicker value={purchased} max={today()} label="Bought on" className="h-8 px-2.5 text-xs" onChange={setPurchased} /> {shortDate(purchased) === shortDate(today()) ? "· today" : ""}
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 md:hidden">
              {items.map((it) => (
                <div key={it.key} className="space-y-3 rounded-xl border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">{nameCell(it)}</div>
                    <Button variant="ghost" size="icon" aria-label={`Remove ${it.name}`} className="-mr-2 -mt-2 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(it)}><Trash2 /></Button>
                  </div>
                  <div className="grid grid-cols-[5rem_1fr] gap-3">
                    <Input aria-label="Quantity" inputMode="numeric" value={it.qty} onChange={(e) => update(it.key, { qty: e.target.value })} className="h-10" />
                    {expiryCell(it)}
                  </div>
                </div>
              ))}
            </div>
            <Table className="hidden md:table">
              <TableHeader><TableRow>
                {["Product", "Qty", "Expires", ""].map((h) => <TableHead key={h} className="text-xs font-bold uppercase tracking-wider text-primary">{h}</TableHead>)}
              </TableRow></TableHeader>
              <TableBody>
                {items.map((it) => (
                  <TableRow key={it.key}>
                    <TableCell>{nameCell(it)}</TableCell>
                    <TableCell className="w-28"><Input aria-label="Quantity" value={it.qty} onChange={(e) => update(it.key, { qty: e.target.value })} className="h-10 w-20" /></TableCell>
                    <TableCell className="w-72 py-3">{expiryCell(it)}</TableCell>
                    <TableCell className="w-14 text-right">
                      <Button variant="ghost" size="icon" aria-label={`Remove ${it.name}`} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(it)}><Trash2 /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <Button variant="outline" onClick={addByHand}><Plus /> Add item by hand</Button>
              <Button className="sm:ml-auto" size="lg" disabled={saving || !items.some((i) => i.name.trim())} onClick={save}>{saving ? <><Spinner /> Saving…</> : "Save stock"}</Button>
            </div>
          </CardContent>
        </Card>
      )}
      <ProductList products={products.data} onChanged={products.setData} />
    </>
  )
}
