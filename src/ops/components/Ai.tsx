// Everything AI writes in the app carries the gold ✦ AI tag. AI reads, reviews and explains:
// it never sets a quantity or a money total, and it only runs when someone taps or uploads.
import { Link } from "react-router-dom"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"
import { p } from "@/ops/lib/paths"
import type { Finding } from "@/ops/lib/ai"
import { Button } from "@/ops/ui/button"
import { Spinner } from "@/ops/ui/spinner"

export function AiTag({ className, label = "AI" }: { className?: string; label?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full bg-gold px-2 py-0.5 font-sans text-[10px] font-bold uppercase tracking-wider text-primary-foreground normal-case", className)}>
      <span aria-hidden>✦</span> {label}
    </span>
  )
}

export function AiFindings({ title, busy, error, findings, labels, onClose, onRetry, className }: {
  title: string; busy?: boolean; error?: string | null; findings: Finding[] | null; labels?: Map<string, string>
  onClose?: () => void; onRetry?: () => void; className?: string
}) {
  return (
    <section aria-label={title} aria-live="polite" className={cn("mb-6 rounded-xl border border-primary bg-[#17140c] p-4 md:p-5", className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><AiTag /><h2 className="font-heading text-lg font-bold uppercase tracking-wide">{title}</h2></div>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">Suggestions only. The numbers are the app's own math.</span>
          {onClose && <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close review"><X /></Button>}
        </div>
      </div>
      {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Reading the numbers…</p>}
      {error && <p className="text-sm text-destructive">{error} {onRetry && <button type="button" onClick={onRetry} className="underline underline-offset-2">Try again</button>}</p>}
      {findings && !findings.length && <p className="text-sm text-muted-foreground">Nothing worth flagging right now.</p>}
      {findings && findings.length > 0 && (
        <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed">
          {findings.map((f, i) => (
            <li key={i}>
              <b>{f.title}</b> {f.body}
              {f.link && <> <Link to={p(f.link)} className="text-primary underline underline-offset-2">{labels?.get(f.link) ?? "Open"}</Link></>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
