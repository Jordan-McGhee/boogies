import { Link } from "react-router-dom"
import { cn } from "@/lib/utils"
import { p } from "@/ops/lib/paths"

/** Inline link to another page: always underlined. `to` is an app path like "/trips". */
export function TextLink({ to, className, children, onClick }: {
  to: string; className?: string; children: React.ReactNode; onClick?: (e: React.MouseEvent) => void
}) {
  return (
    <Link to={p(to)} onClick={onClick}
      className={cn("font-semibold text-primary underline decoration-2 underline-offset-[3px] hover:decoration-brand-pink", className)}>
      {children}
    </Link>
  )
}
