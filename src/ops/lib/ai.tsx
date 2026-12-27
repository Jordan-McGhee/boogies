// AI page reviews: one call per tap, findings shown with <AiFindings />.
import { useState } from "react"
import { Sparkles } from "lucide-react"
import { callFunction } from "@/ops/lib/supabase"
import { today } from "@/ops/lib/format"
import { AiFindings } from "@/ops/components/Ai"
import { Button } from "@/ops/ui/button"
import { Spinner } from "@/ops/ui/spinner"

export type Finding = { title: string; body: string; link: string | null }
export type AiLink = { path: string; label: string }
export type ReviewPage = "home" | "money" | "par" | "stock" | "shopping" | "digest"

export async function aiReview(page: ReviewPage, data: unknown, links: AiLink[] = []) {
  const r = await callFunction<{ findings: Finding[] }>("ops-ai", { mode: "review", page, data, links, today: today() })
  return r.findings ?? []
}

/** "Review with AI" button. Put the panel where it should open with <AiFindings />, or let it render under the button. */
export function useAiReview(page: ReviewPage, getData: () => unknown, links: AiLink[] = []) {
  const [state, setState] = useState<{ busy: boolean; findings: Finding[] | null; error: string | null }>({ busy: false, findings: null, error: null })
  const run = async () => {
    setState({ busy: true, findings: null, error: null })
    try { setState({ busy: false, findings: await aiReview(page, getData(), links), error: null }) }
    catch (e) { setState({ busy: false, findings: null, error: e instanceof Error ? e.message : String(e) }) }
  }
  const close = () => setState({ busy: false, findings: null, error: null })
  const labels = new Map(links.map((l) => [l.path, l.label]))
  return {
    ...state,
    button: (
      <Button variant="outline" onClick={run} disabled={state.busy} className="border-primary text-primary hover:bg-primary/10">
        {state.busy ? <Spinner /> : <Sparkles />} Review with AI
      </Button>
    ),
    panel: (state.busy || state.findings || state.error) ? (
      <AiFindings title="AI review of this page" busy={state.busy} error={state.error} findings={state.findings} labels={labels} onClose={close} onRetry={run} />
    ) : null,
  }
}

