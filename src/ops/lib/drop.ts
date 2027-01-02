// Dropped files, worked through one batch at a time: upload, read, then file oldest first.
// It lives outside the page, so moving around ops doesn't stop it.
import { useSyncExternalStore } from "react"
import { listProducts, type Product } from "@/ops/lib/api"
import { dropFile, fileTo, isSalesExport, isSheet, readFile, type Filed } from "@/ops/lib/money"
import { plural } from "@/ops/lib/format"

export type DropItem = {
  key: string; name: string; /** Its row, once it's uploaded. */ id?: string
  state: "up" | "reading" | "waiting" | "filing" | "filed" | "receipt" | "ask" | "skip" | "error"
  note: string; as_of?: string
}
let items: DropItem[] = []
let filed = 0
const subs = new Set<() => void>()
let snap = { items, /** Goes up each time something lands in the books. */ filed }
const tell = () => { snap = { items, filed }; subs.forEach((f) => f()) }
const set = (key: string, patch: Partial<DropItem>) => { items = items.map((x) => (x.key === key ? { ...x, ...patch } : x)); tell() }
export const useDrop = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => snap)
export const working = (x: DropItem) => ["up", "reading", "waiting", "filing"].includes(x.state)
export const clearDrop = () => { items = items.filter(working); tell() }
export const forget = (id: string) => { items = items.filter((x) => x.id !== id); tell() }

const MAX = 20 * 1024 * 1024
const why = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))
async function pool<T>(xs: T[], n: number, run: (x: T) => Promise<void>) {
  const left = [...xs]
  await Promise.all(Array.from({ length: Math.min(n, left.length) }, async () => { for (let x = left.shift(); x; x = left.shift()) await run(x) }))
}
function settle(key: string, r: Filed) {
  if (r.result === "read") return set(key, { state: "waiting", as_of: r.as_of, note: "Read. Filing next" })
  if (r.result === "filed") set(key, { state: "filed", note: r.added || r.updates ? `${plural(r.added, "new line")}, ${plural(r.updates, "update")} to check off` : "Nothing new. Everything on it was already in" })
  else if (r.result === "receipt") set(key, { state: "receipt", note: "A receipt. Ready for you to check" })
  else set(key, { state: "ask", note: r.reason })
  filed++; tell()
}

let queue: Promise<void> = Promise.resolve()
export function startDrop(files: File[]) {
  const batch = files.map((file) => ({ file, key: crypto.randomUUID() }))
  items = [...batch.map(({ file, key }): DropItem => ({ key, name: file.name, ...(isSalesExport(file) ? { state: "skip", note: "Not needed. HaHa and VTM sales already come in every hour" }
    : isSheet(file) ? { state: "skip", note: "Ops can't read Excel files. Save it as a CSV or drop a screenshot" }
    : file.size > MAX ? { state: "skip", note: "Too big. Keep each file under 20 MB" } : { state: "up", note: "Uploading" }) })), ...items]
  tell()
  const todo = batch.filter((b) => items.find((x) => x.key === b.key)?.state === "up")
  // One batch after another, so a line on two files can't be added twice.
  if (todo.length) queue = queue.then(() => work(todo)).catch(() => undefined)
}
async function work(batch: { file: File; key: string }[]) {
  const products: Product[] = await listProducts().catch(() => [])
  await pool(batch, 3, async ({ file, key }) => {
    try {
      const id = await dropFile(file)
      set(key, { id, state: "reading", note: "Reading" })
      settle(key, await readFile(id, products))
    } catch (e) { set(key, { state: "error", note: why(e) }); filed++; tell() }
  })
  const ready = items.filter((x) => x.state === "waiting" && batch.some((b) => b.key === x.key)).sort((a, b) => (a.as_of ?? "").localeCompare(b.as_of ?? ""))
  for (const x of ready) {
    set(x.key, { state: "filing", note: "Filing" })
    try { settle(x.key, await fileTo(x.id!)) }
    catch (e) { set(x.key, { state: "error", note: why(e) }); filed++; tell() }
  }
}
