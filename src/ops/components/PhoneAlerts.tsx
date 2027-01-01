import { useEffect, useState } from "react"
import { BellRing, ChevronDown } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { ALERT_KINDS, isIphone, pushState, sendTest, setKinds, turnOff, turnOn, type PushState } from "@/ops/lib/push"
import { OPS_HOST } from "@/ops/lib/paths"
import { showcase } from "@/ops/lib/showcase"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Switch } from "@/ops/ui/switch"

const device = isIphone ? "this iPhone" : "this device"
const why = (e: unknown) => ({ description: e instanceof Error ? e.message : undefined })

/** Turns phone alerts on for this device and picks which kinds it gets. */
export function PhoneAlerts() {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (showcase.on || !OPS_HOST) return
    // If this can't be read (no signal, or the table isn't there yet), the card stays hidden.
    pushState().then(setState).catch(() => {})
  }, [])
  if (!state) return null
  const on = state.status === "on"

  const flip = async () => {
    setBusy(true)
    try {
      if (on) { await turnOff(); setState({ status: "off" }) } else {
        const next = await turnOn()
        setState(next); setOpen(next.status === "on")
      }
    } catch (e) { toast.error("Couldn't change phone alerts", why(e)) }
    setBusy(false)
  }
  const flipKind = async (kind: string) => {
    if (state.status !== "on") return
    const off = state.off.includes(kind) ? state.off.filter((k) => k !== kind) : [...state.off, kind]
    setState({ ...state, off })
    try { await setKinds(state.endpoint, off) } catch (e) { setState(state); toast.error("That change wasn't saved", why(e)) }
  }
  const test = async () => {
    if (state.status !== "on") return
    setBusy(true)
    try { await sendTest(state.endpoint); toast("Test alert sent") } catch (e) { toast.error("The test didn't go through", why(e)) }
    setBusy(false)
  }

  const note = {
    on: `On for ${device}`,
    off: `Off. Turn this on, then tap Allow when ${device} asks.`,
    blocked: isIphone ? "Blocked. In iPhone Settings, open Notifications, then Boogie's Ops, and allow them." : "Blocked in this browser's settings for this site.",
    unsupported: isIphone ? "Open ops from its Home Screen icon to turn these on." : "This browser can't show alerts.",
  }[state.status]

  return (
    <Card className="mb-4 gap-0 py-3 md:py-4">
      <CardContent>
        <div className="flex items-center gap-3">
          <BellRing className="size-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight">Phone alerts</h2>
            <p className="text-sm text-muted-foreground">{note}</p>
          </div>
          {(on || state.status === "off") && <Switch checked={on} disabled={busy} onCheckedChange={flip} aria-label="Phone alerts" />}
        </div>
        {on && (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-2 flex h-11 w-full items-center justify-between border-t pt-1 font-heading text-sm font-semibold text-primary md:h-9">
            Choose alerts <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          </button>
        )}
        {on && open && (
          <>
            {ALERT_KINDS.map(({ when, items }) => (
              <section key={when} className="pt-3">
                <h3 className="pb-1 text-sm text-primary">{when}</h3>
                {items.map(({ kind, label, sub }) => (
                  <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-3 border-t py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{label}</span>
                      <span className="block text-xs text-muted-foreground">{sub}</span>
                    </span>
                    <Switch checked={!state.off.includes(kind)} onCheckedChange={() => flipKind(kind)} aria-label={label} />
                  </label>
                ))}
              </section>
            ))}
            <Button variant="outline" className="mt-3 w-full md:w-auto" disabled={busy} onClick={test}>Send a test alert</Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
