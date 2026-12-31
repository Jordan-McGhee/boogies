import { useState } from "react"
import { Presentation } from "lucide-react"
import { cn } from "@/lib/utils"
import { useAuth } from "@/ops/lib/auth"
import { setShowcase, showcase } from "@/ops/lib/showcase"
import { supabase } from "@/ops/lib/supabase"
import { Button } from "@/ops/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { Switch } from "@/ops/ui/switch"

/** Owner switch that swaps every page to sample data. Turning it off asks for the password, so a guest can't. */
export function ShowcaseSwitch({ slim, className }: { slim?: boolean; className?: string }) {
  const { realMember } = useAuth()
  const [ask, setAsk] = useState(false)
  if (realMember?.role !== "owner") return null
  const flip = () => (showcase.on ? setAsk(true) : setShowcase(true))
  return (
    <>
      {slim ? (
        <button type="button" role="switch" aria-checked={showcase.on} aria-label="Showcase mode" onClick={flip} className={cn("flex w-full items-center justify-center rounded-lg py-2 hover:bg-white/5", showcase.on ? "text-primary" : "text-[#d8d1bf]", className)}><Presentation className="size-5" /></button>
      ) : (
        <label className={cn("flex cursor-pointer items-center gap-3 font-heading text-base font-semibold uppercase tracking-wider text-[#d8d1bf]", className)}>
          <Presentation className={cn("size-4 shrink-0", showcase.on && "text-primary")} />Showcase
          <Switch checked={showcase.on} onCheckedChange={flip} aria-label="Showcase mode" className="ml-auto h-5 w-9 [&>span]:size-4 [&>span]:data-[state=checked]:translate-x-4" />
        </label>
      )}
      <ExitDialog open={ask} onOpenChange={setAsk} />
    </>
  )
}

function ExitDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { session } = useAuth()
  const [password, setPassword] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "wrong">("idle")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setState("busy")
    const { error } = await supabase.auth.signInWithPassword({ email: session?.user.email ?? "", password })
    if (error) { setState("wrong"); return }
    setShowcase(false)
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); setPassword(""); setState("idle") }}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader><DialogTitle>Show the real numbers?</DialogTitle><DialogDescription>Type your password to leave showcase mode.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="showcase-password">Password</Label>
            <Input id="showcase-password" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setState("idle") }} />
            {state === "wrong" && <p role="alert" className="text-sm text-destructive">That password didn't work. You're still in showcase mode.</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Stay in showcase</Button>
            <Button type="submit" disabled={!password || state === "busy"}>{state === "busy" && <Spinner />}Show real numbers</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Small tag so nobody takes the sample numbers for real ones. */
export function SampleTag({ className }: { className?: string }) {
  if (!showcase.on) return null
  return <span className={cn("whitespace-nowrap rounded-md border border-primary px-1.5 py-0.5 text-center font-heading text-2xs font-semibold uppercase tracking-wider text-primary", className)}>Sample data</span>
}
