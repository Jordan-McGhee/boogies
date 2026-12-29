import { useRef } from "react"
import { Upload } from "lucide-react"
import { cn } from "@/lib/utils"
import { useFileDrop } from "@/ops/lib/fileDrop"
import { Button } from "@/ops/ui/button"
import { Spinner } from "@/ops/ui/spinner"

/** The one drop box: drag any number of files onto it or choose them. Phones just get the button. */
export function DropBox({ title, sub = "or pick files from your computer", button = "Choose files", accept, onFiles, busy, className }: {
  title: string; sub?: string; button?: string; accept: string; onFiles: (files: File[]) => void; busy?: boolean; className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const { over, bind } = useFileDrop({ accept, onFiles, disabled: busy })
  return (
    <div {...bind} className={cn("flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-primary/40 bg-primary/[0.03] p-5 text-center transition-colors sm:flex-row sm:text-left", over && "border-primary bg-primary/10", className)}>
      <input ref={input} type="file" accept={accept} multiple className="hidden" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) onFiles(f) }} />
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">{busy ? <Spinner className="size-5" /> : <Upload className="size-5" />}</span>
      <div className="min-w-0 flex-1 max-sm:hidden">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{sub}</p>
      </div>
      <Button className="max-sm:w-full" disabled={busy} onClick={() => input.current?.click()}>{button}</Button>
    </div>
  )
}

/** Drop area around a photo grid. The dashed outline and hint only show with a mouse; phones keep the plain grid. */
export function PhotoDrop({ onFiles, disabled, className, children }: { onFiles: (files: File[]) => void; disabled?: boolean; className?: string; children: React.ReactNode }) {
  const { over, bind } = useFileDrop({ accept: "image/*", onFiles, disabled })
  return (
    <div {...bind} className={cn("rounded-lg transition-colors pointer-fine:border-2 pointer-fine:border-dashed pointer-fine:border-primary/40 pointer-fine:bg-primary/[0.03] pointer-fine:p-3", over && "pointer-fine:border-primary pointer-fine:bg-primary/10", className)}>
      {children}
      <p className="mt-2 hidden text-xs text-muted-foreground pointer-fine:block">Drop photos here, or press Add.</p>
    </div>
  )
}
