import { useState } from "react"
import { Eye, EyeOff, LockKeyhole, Mail, UserX } from "lucide-react"
import { toast } from "sonner"
import { Logo } from "@/ops/Layout"
import { supabase } from "@/ops/lib/supabase"
import { useAuth } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Spinner } from "@/ops/ui/spinner"
import { Alert, AlertDescription } from "@/ops/ui/alert"

function Shell({ title, blurb, children }: { title: string; blurb: string; children: React.ReactNode }) {
  return (
    <div className="starburst-page flex min-h-svh flex-col items-center justify-center px-4 py-10">
      <div className="mb-8"><Logo big /></div>
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle className="font-['Luckiest_Guy'] text-3xl font-normal tracking-wide text-primary">{title}</CardTitle>
          <CardDescription>{blurb}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  )
}

function PasswordInput({ id, value, onChange, autoComplete }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative"><LockKeyhole className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input id={id} type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} className="h-12 px-9" />
      <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground hover:text-foreground">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
    </div>
  )
}

export default function Login() {
  const [email, setEmail] = useState("")
  const [pw, setPw] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pw })
    setBusy(false)
    if (error) setErr("That email and password don't match an account. Only invited team members can sign in.")
  }

  const forgot = async () => {
    const addr = email.trim().toLowerCase()
    if (!addr) { setErr("Type your email first, then tap Forgot password."); return }
    const { error } = await supabase.auth.resetPasswordForEmail(addr, { redirectTo: window.location.origin + p("/") })
    if (error) toast.error("Couldn't send the reset link", { description: error.message })
    else toast.success("Reset link sent", { description: `If ${addr} is on the team, a link to set a new password is on its way.` })
  }

  return (
    <Shell title="Sign in" blurb="Team only. Use the email Jordan invited.">
      <form onSubmit={submit} className="space-y-4">
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        <div className="space-y-1.5">
          <Label htmlFor="email" className="text-xs font-bold uppercase tracking-wider">Email</Label>
          <div className="relative"><Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 pl-9" /></div>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="pw" className="text-xs font-bold uppercase tracking-wider">Password</Label>
            <button type="button" onClick={forgot} className="text-xs font-semibold normal-case tracking-normal text-primary underline underline-offset-4">Forgot password?</button>
          </div>
          <PasswordInput id="pw" value={pw} onChange={setPw} autoComplete="current-password" />
        </div>
        <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy || !pw}>{busy ? <><Spinner /> Signing in…</> : "Sign in"}</Button>
      </form>
      <p className="mt-5 text-center text-xs text-muted-foreground">Stay signed in on this device for 30 days</p>
    </Shell>
  )
}

/** After an invite or reset link: choose a password, then carry on into the app. */
export function SetPassword() {
  const { passwordSet, session } = useAuth()
  const [pw, setPw] = useState("")
  const [pw2, setPw2] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("")
    if (pw.length < 8) { setErr("Use at least 8 characters."); return }
    if (pw !== pw2) { setErr("The two passwords don't match."); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) { setErr(error.message); return }
    window.history.replaceState(null, "", window.location.pathname)
    toast.success("Password saved")
    passwordSet()
  }
  return (
    <Shell title="Set password" blurb={session?.user.email ? `Choose a password for ${session.user.email}.` : "Choose a password for your account."}>
      <form onSubmit={submit} className="space-y-4">
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        <div className="space-y-1.5"><Label htmlFor="npw" className="text-xs font-bold uppercase tracking-wider">New password</Label>
          <PasswordInput id="npw" value={pw} onChange={setPw} autoComplete="new-password" /></div>
        <div className="space-y-1.5"><Label htmlFor="npw2" className="text-xs font-bold uppercase tracking-wider">Type it again</Label>
          <PasswordInput id="npw2" value={pw2} onChange={setPw2} autoComplete="new-password" /></div>
        <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy}>{busy ? <><Spinner /> Saving…</> : "Save password"}</Button>
      </form>
    </Shell>
  )
}

/** Signed in, but the email isn't on the team list. */
export function NotOnTeam() {
  const { session, signOut } = useAuth()
  return (
    <Shell title="Not on the team" blurb={`${session?.user.email ?? "This account"} isn't set up for Boogie's Ops. Ask Jordan to add you.`}>
      <div className="flex flex-col items-center gap-4">
        <UserX className="size-10 text-muted-foreground" />
        <Button size="lg" className="h-12 w-full" onClick={signOut}>Sign out</Button>
      </div>
    </Shell>
  )
}
