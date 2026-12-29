import { useEffect, useMemo, useRef } from "react"
import { Camera, X } from "lucide-react"
import { Button } from "@/ops/ui/button"
import { PhotoDrop } from "@/ops/components/DropBox"

/** Photo grid with an Add tile you can also drop photos on. Opens the camera or photo library on phones. */
export function PhotoPicker({ files, onChange, disabled, saved = [], onRemoveSaved }: {
  files: File[]; onChange: (f: File[]) => void; disabled?: boolean
  /** Photos already uploaded (with a draft), shown before the new ones. */
  saved?: { path: string; url: string }[]; onRemoveSaved?: (path: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  return (
    <PhotoDrop disabled={disabled} onFiles={(f) => onChange([...files, ...f])}>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {saved.map((ph, i) => (
          <div key={ph.path} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
            {ph.url && <img src={ph.url} alt={`Saved photo ${i + 1}`} className="size-full object-cover" />}
            {!disabled && onRemoveSaved && (
              <button type="button" aria-label={`Remove saved photo ${i + 1}`} onClick={() => onRemoveSaved(ph.path)}
                className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"><X className="size-3.5" /></button>
            )}
          </div>
        ))}
        {urls.map((u, i) => (
          <div key={u} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
            <img src={u} alt={`Photo ${i + 1}`} className="size-full object-cover" />
            {!disabled && (
              <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"><X className="size-3.5" /></button>
            )}
          </div>
        ))}
        <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}
          className="aspect-square h-auto flex-col gap-1 border-dashed border-primary/40 text-primary">
          <Camera className="size-5" /><span className="text-3xs">Add</span>
        </Button>
        <input ref={input} type="file" accept="image/*" multiple hidden
          onChange={(e) => { onChange([...files, ...Array.from(e.target.files ?? [])]); e.target.value = "" }} />
      </div>
    </PhotoDrop>
  )
}
