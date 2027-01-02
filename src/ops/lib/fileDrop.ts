import { useEffect, useState } from "react"
import { toast } from "sonner"

export const PHOTOS = "image/*"
export const PHOTOS_PDF = "image/*,application/pdf"
export const STATEMENTS = "application/pdf,text/csv,.csv,image/*"
export const CONTRACTS = "application/pdf,image/jpeg,image/png,image/webp,image/heic"
/** Anything for the books. Spreadsheets are let in so the page can say what to do with them. */
export const ANY_FILE = "image/*,application/pdf,text/csv,.csv,.xlsx,.xls"

const KIND: Record<string, string> = { [PHOTOS]: "Use photos.", [PHOTOS_PDF]: "Use a PDF or a photo.", [STATEMENTS]: "Use a PDF, a CSV or a photo.", [CONTRACTS]: "Use a PDF or a photo.", [ANY_FILE]: "Use a screenshot, a PDF, a CSV or a photo." }

/** Same test the file window does for `accept`. Some computers give iPhone photos no type, so those go by name. */
function matches(f: File, accept: string) {
  const name = f.name.toLowerCase()
  const type = f.type || (/\.hei[cf]$/.test(name) ? "image/heic" : "")
  return accept.split(",").some((a) => (a.startsWith(".") ? name.endsWith(a) : a.endsWith("/*") ? type.startsWith(a.slice(0, -1)) : type === a))
}

/** Keeps the files a spot can take and says so if any were left out. */
export function usable(files: File[], accept: string) {
  const ok = files.filter((f) => matches(f, accept))
  if (ok.length < files.length) toast.error(files.length === 1 ? "Can't use that file" : "Some files were skipped", { description: KIND[accept] })
  return ok
}

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes("Files")

/** Spread `bind` on any element to let files be dropped on it. `over` is true while files hover above it. */
export function useFileDrop({ accept, onFiles, disabled }: { accept: string; onFiles: (files: File[]) => void; disabled?: boolean }) {
  const [over, setOver] = useState(false)
  return {
    over: over && !disabled,
    bind: {
      onDragOver: (e: React.DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation()
        e.dataTransfer.dropEffect = disabled ? "none" : "copy"
        setOver(true)
      },
      // Moving onto something inside the box also fires "leave", so only count really leaving it.
      onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) },
      onDrop: (e: React.DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation(); setOver(false)
        if (disabled) return
        const files = usable([...e.dataTransfer.files], accept)
        if (files.length) onFiles(files)
      },
    },
  }
}

/** A file dropped beside a box would make the browser open it and leave the page, losing anything unsaved. */
export function useBlockStrayDrops() {
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = "none"
    }
    window.addEventListener("dragover", stop); window.addEventListener("drop", stop)
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop) }
  }, [])
}
