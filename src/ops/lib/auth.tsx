import { createContext, useContext, useEffect, useState } from "react"
import type { Session } from "@supabase/supabase-js"
import { linkType, supabase } from "@/ops/lib/supabase"

export type Role = "owner" | "restocker"
export type Member = { id: string; email: string; display_name: string; role: Role; is_paid: boolean; active: boolean }

type Auth = {
  loading: boolean
  session: Session | null
  member: Member | null
  /** Signed in from an invite or reset link and still needs to choose a password. */
  needsPassword: boolean
  passwordSet: () => void
  signOut: () => Promise<void>
}

const Ctx = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [member, setMember] = useState<Member | null>(null)
  const [loading, setLoading] = useState(true)
  const [needsPassword, setNeedsPassword] = useState(linkType === "invite" || linkType === "recovery")

  useEffect(() => {
    let alive = true
    const load = async (s: Session | null) => {
      setSession(s)
      if (!s?.user.email) { setMember(null); setLoading(false); return }
      const { data } = await supabase.from("ops_members").select("id, email, display_name, role, is_paid, active")
        .eq("email", s.user.email.toLowerCase()).maybeSingle()
      if (!alive) return
      setMember(data && data.active ? (data as Member) : null)
      setLoading(false)
    }
    supabase.auth.getSession().then(({ data }) => load(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setNeedsPassword(true)
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        // Run outside the auth callback so Supabase isn't re-entered while it holds its lock.
        setTimeout(() => load(s), 0)
      }
    })
    return () => { alive = false; sub.subscription.unsubscribe() }
  }, [])

  const value: Auth = {
    loading, session, member, needsPassword,
    passwordSet: () => setNeedsPassword(false),
    signOut: async () => { await supabase.auth.signOut(); setMember(null); setSession(null) },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const a = useContext(Ctx)
  if (!a) throw new Error("useAuth outside AuthProvider")
  return a
}

/** The signed-in member. Only used inside the guarded app, where a member always exists. */
export function useMember(): Member {
  const m = useAuth().member
  if (!m) throw new Error("no member")
  return m
}

export const useRole = (): Role => useMember().role
