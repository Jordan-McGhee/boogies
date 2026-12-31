// Where Claude sends the owner to approve the iPhone widget's private connection. Opened without a
// link from Claude, it shows whether anything is connected and lets the owner end it.
import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Check, ShieldCheck, X } from "lucide-react"
import { Logo } from "@/ops/Layout"
import { p } from "@/ops/lib/paths"
import { showcase } from "@/ops/lib/showcase"
import { callFunction } from "@/ops/lib/supabase"
import { Alert, AlertDescription } from "@/ops/ui/alert"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Spinner } from "@/ops/ui/spinner"

const ASKED = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "resource"]
const SEES = ["Sales totals, by day and by place", "Best sellers", "Your to do list", "How full each machine is"]
const NEVER = ["Bank, card, bill or receipt details", "Customer names or emails", "Changing anything"]
const hostOf = (url: string) => { try { return new URL(url).hostname } catch { return "an unknown address" } }

export default function Connect() {
  const [params] = useSearchParams()
  const asking = params.has("redirect_uri")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [count, setCount] = useState<number | null>(null)
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError("")
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  useEffect(() => {
    if (asking || showcase.on) return
    callFunction<{ count: number }>("widget/connections", {}).then((r) => setCount(r.count)).catch((e: Error) => setError(e.message))
  }, [asking])

  const allow = () => run(async () => {
    const { redirect } = await callFunction<{ redirect: string }>("widget/approve", Object.fromEntries(ASKED.flatMap((k) => { const v = params.get(k); return v === null ? [] : [[k, v]] })))
    window.location.assign(redirect)
  })
  const disconnect = () => run(async () => {
    const r = await callFunction<{ count: number }>("widget/connections", { disconnect: true })
    setCount(r.count); setBusy(false)
  })

  return (
    <div className="starburst-page flex min-h-svh flex-col items-center justify-center px-4 py-10">
      <div className="mb-8"><Logo big /></div>
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle className="text-gold font-heading text-3xl font-extrabold uppercase">{asking ? "Connect the widget" : "iPhone widget"}</CardTitle>
          <CardDescription>{asking ? <>Claude wants to show Boogie's numbers in your widget. This sends you back to <b className="text-foreground">{hostOf(params.get("redirect_uri")!)}</b>.</>
            : showcase.on ? "Turn showcase mode off to manage the connection."
            : count === null ? (error ? "Couldn't check the connection." : "Checking the connection…")
            : count ? "The widget is connected through Claude." : "Not connected. Add the Boogie's connector in Claude to start."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {asking && (
            <>
              <List title="Claude can read" items={SEES} icon={<Check className="size-4 shrink-0 text-success" />} />
              <List title="Never included" items={NEVER} icon={<X className="size-4 shrink-0 text-muted-foreground" />} />
              <p className="flex gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0 text-primary" /> Only allow this if you just started it in Claude. You can end it any time on this page.</p>
            </>
          )}
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          {asking && showcase.on && <Alert><AlertDescription>Turn showcase mode off first.</AlertDescription></Alert>}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" asChild><Link to={p("/home")}>{asking ? "Cancel" : "Home"}</Link></Button>
            {asking ? <Button className="flex-1" disabled={busy || showcase.on} onClick={allow}>{busy && <Spinner />} Allow</Button>
              : !!count && <Button variant="outline" className="flex-1" disabled={busy} onClick={disconnect}>Disconnect</Button>}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

const List = ({ title, items, icon }: { title: string; items: string[]; icon: React.ReactNode }) => (
  <div>
    <p className="mb-2 text-2xs font-bold uppercase tracking-widest text-muted-foreground">{title}</p>
    <ul className="space-y-1.5 text-sm">{items.map((i) => <li key={i} className="flex items-center gap-2">{icon}{i}</li>)}</ul>
  </div>
)
