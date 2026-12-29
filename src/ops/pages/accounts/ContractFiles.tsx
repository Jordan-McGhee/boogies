import { useRef, useState } from "react"
import { FileText, FileUp, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { receiptUrl } from "@/ops/lib/money"
import { selectCls } from "@/ops/lib/moneyUi"
import { deleteFile, FILE_KIND, fileUnder, placeFiles, type Contract, type ContractFile, type FileKind, type Unplaced } from "@/ops/lib/venue"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))

async function openFile(path: string) {
  // Open the tab first so the browser doesn't block it as a pop-up, then point it at the signed link.
  const w = window.open("", "_blank")
  const url = await receiptUrl(path)
  if (url && w) w.location.href = url
  else { w?.close(); toast.error("Couldn't open the file") }
}

/** Files that no row was waiting for: say which account and what each one is. */
function PlaceDialog({ list, contracts, home, onClose, onDone }: { list: Unplaced[]; contracts: Contract[]; home?: string; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState(() => list.map((u) => ({ u, contract_id: home ?? "", kind: "contract" as FileKind, name: u.file.name.replace(/\.[a-z0-9]+$/i, "").replace(/_+/g, " ").trim().slice(0, 160) })))
  const [busy, setBusy] = useState(false)
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const save = async () => {
    setBusy(true)
    let left = rows
    try {
      for (const r of rows) { await fileUnder(r.u, r.contract_id, r.kind, r.name); left = left.filter((x) => x !== r) }
      toast.success(rows.length === 1 ? "File added" : `${rows.length} files added`); onDone(); onClose()
    } catch (e) { setRows(left); toast.error("Couldn't add a file", { description: errText(e) }); if (left.length < rows.length) onDone() }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto bg-card sm:max-w-lg">
        <DialogHeader className="text-left"><DialogTitle>Where do these go?</DialogTitle><DialogDescription>Only you can see them.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          {rows.map((r, i) => (
            <div key={r.u.sha} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
              <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor={`fn-${i}`}>Name</Label><Input id={`fn-${i}`} maxLength={160} value={r.name} onChange={(e) => set(i, { name: e.target.value })} className="h-11 text-base" /></div>
              <div className="grid gap-1.5"><Label htmlFor={`fc-${i}`}>Account</Label><select id={`fc-${i}`} className={cn(selectCls, "h-11 w-full text-base")} value={r.contract_id} onChange={(e) => set(i, { contract_id: e.target.value })}><option value="" disabled>Pick one</option>{contracts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div className="grid gap-1.5"><Label htmlFor={`fk-${i}`}>What it is</Label><select id={`fk-${i}`} className={cn(selectCls, "h-11 w-full text-base")} value={r.kind} onChange={(e) => set(i, { kind: e.target.value as FileKind })}>{Object.entries(FILE_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            </div>
          ))}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy || rows.some((r) => !r.contract_id || !r.name.trim())}>{busy ? <><Spinner /> Adding…</> : "Add"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Adds any number of files at once. Ones that ops is waiting for file themselves. */
export function AddFiles({ contracts, home, label = "Add files", variant = "outline", onDone }: { contracts: Contract[]; home?: string; label?: string; variant?: "outline" | "default"; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [unknown, setUnknown] = useState<Unplaced[]>([])
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])]; e.target.value = ""
    if (!files.length) return
    setBusy(true)
    try {
      const r = await placeFiles(files, contracts)
      if (r.filed.length) toast.success(`${r.filed.length} ${r.filed.length === 1 ? "file" : "files"} filed`, { description: [...new Set(r.filed.map((f) => contracts.find((c) => c.id === f.contract_id)?.name))].join(", ") })
      if (r.already.length) toast.info(`Already there: ${r.already.join(", ")}`)
      setUnknown(r.unknown)
    } catch (x) { toast.error("Couldn't add the files", { description: errText(x) }) }
    finally { setBusy(false); onDone() }
  }
  return (
    <>
      <input ref={ref} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" className="hidden" onChange={pick} />
      <Button variant={variant} disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Spinner /> : <FileUp />} {label}</Button>
      {unknown.length > 0 && <PlaceDialog list={unknown} contracts={contracts} home={home} onClose={() => setUnknown([])} onDone={onDone} />}
    </>
  )
}

export function FileRow({ f, onDone }: { f: ContractFile; onDone: () => void }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try { await deleteFile(f); toast.success("File deleted"); setSure(false); onDone() }
    catch (e) { toast.error("Couldn't delete", { description: errText(e) }) }
    finally { setBusy(false) }
  }
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-background px-3 py-2.5">
      <FileText className="size-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{f.name}</p>{(f.note || !f.storage_path) && <p className="text-xs text-muted-foreground">{f.note}{!f.storage_path && <span className="text-warning">{f.note && " · "}Waiting for the PDF</span>}</p>}</div>
      {f.storage_path && <Button variant="ghost" size="sm" className="text-primary" onClick={() => openFile(f.storage_path!)}>Open</Button>}
      {f.storage_path && <Button variant="ghost" size="icon" aria-label={`Delete ${f.name}`} onClick={() => setSure(true)}><Trash2 /></Button>}
      {sure && <Dialog open onOpenChange={(o) => !o && setSure(false)}><DialogContent className="bg-card sm:max-w-sm">
        <DialogHeader className="text-left"><DialogTitle>Delete this file?</DialogTitle><DialogDescription>"{f.name}" goes for good. The terms you saved stay.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" onClick={() => setSure(false)} disabled={busy}>Cancel</Button><Button variant="destructive" onClick={remove} disabled={busy}>{busy && <Spinner />}Delete</Button></DialogFooter>
      </DialogContent></Dialog>}
    </div>
  )
}
