// Ask Boogie: owner-only floating helper that fixes the app's data from plain words.
// Boogie proposes field changes; nothing is written until the owner taps APPLY, and every
// APPLY lands in ops_ai_changes (the change log) with an UNDO. Mockup approved 2026-12-27.
import { useEffect, useRef, useState } from "react"
import { useLocation } from "react-router-dom"
import { ArrowUp, Check, ChevronLeft, History, RotateCw, Undo2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { callFunction, supabase } from "@/ops/lib/supabase"
import { addDays, fullDate, shortDate, today, when } from "@/ops/lib/format"
import { useMember } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { Spinner } from "@/ops/ui/spinner"
import boogie from "@/ops/assets/boogie-full.webp"

type Proposed = { op: string; table: string; id: string; field: string; value: unknown; date: string | null; why: string }
type Change = { op: string; table: string; id: string; field: string; label: string; before: unknown; after: unknown }
type Msg =
  | { from: "jordan"; text: string }
  | { from: "boogie"; text: string; asked?: string; proposed?: Proposed[]; changes?: Change[]; skipped?: string[]
      state?: "open" | "applying" | "applied" | "cancelled" | "undoing" | "undone"; logId?: string; error?: string }
type LogRow = { id: string; created_at: string; page: string | null; asked: string; changes: Change[]; undone_at: string | null; undo_note: string | null }
type Topic = { title: string; sub: string; ask: string }

// Dim rays behind Boogie, centred on his disco ball (brand rule). Jordan 2026-12-27: 20% always.
const RAYS = "repeating-conic-gradient(from 0deg at 45% 38%, rgba(250,212,88,.07) 0deg 7deg, rgba(0,0,0,0) 7deg 18deg), #161616"

const COMMON = [
  "A bill was already paid",
  "Change a bill's due date or amount",
  "Fix a trip's miles or hours",
  "Update a card balance",
  "Recategorize a ledger line",
]

/** Things worth fixing on the page Jordan is on, from the data itself (no AI). */
async function spotted(path: string): Promise<Topic[]> {
  const out: Topic[] = []
  const t = today()
  if (path.startsWith(p("/money")) || path.startsWith(p("/home"))) {
    const { data: bills } = await supabase.from("ops_money_bills").select("name, next_due, amount, autopay").eq("active", true).lte("next_due", addDays(t, 3)).order("next_due").limit(4)
    for (const b of bills ?? []) {
      const late = b.next_due < t
      out.push({ title: `${b.name} ${late ? "is past due" : b.next_due === t ? "is due today" : `is due ${shortDate(b.next_due)}`}`, sub: late ? "Already paid? I'll mark it and move it to next time." : "If it's already paid, I can mark it.", ask: `${b.name} is already paid` })
    }
  }
  if (path.startsWith(p("/money"))) {
    const { count } = await supabase.from("ops_money_txns").select("id", { count: "exact", head: true }).is("category_id", null).eq("pending", false).gte("posted_on", addDays(t, -60))
    if (count) out.push({ title: `${count} ledger line${count === 1 ? "" : "s"} with no category`, sub: "I'll suggest categories for you to check.", ask: "Suggest categories for the ledger lines with no category" })
  }
  if (path.startsWith(p("/trips"))) {
    const { data: trips } = await supabase.from("ops_trips").select("trip_date, kind").eq("miles", 0).gte("trip_date", addDays(t, -21)).order("trip_date", { ascending: false }).limit(3)
    for (const x of trips ?? []) out.push({ title: `${x.kind === "shopping" ? "Shopping run" : "Trip"} on ${shortDate(x.trip_date)} has 0 miles`, sub: "Tell me the miles and I'll fill it in.", ask: `The trip on ${fullDate(x.trip_date)} has 0 miles. ` })
  }
  return out.slice(0, 5)
}

export function AskBoogie() {
  const me = useMember()
  if (me.role !== "owner") return null
  return <AskBoogieInner />
}

function AskBoogieInner() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<"topics" | "chat" | "log">("topics")
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [topics, setTopics] = useState<Topic[] | null>(null)
  const [log, setLog] = useState<LogRow[] | null>(null)
  const [hintOff, setHintOff] = useState(() => sessionStorage.getItem("ask-boogie-hint") === "off")
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { let live = true; setTopics(null); spotted(pathname).then((x) => live && setTopics(x)).catch(() => live && setTopics([])); return () => { live = false } }, [pathname])
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }) }, [msgs, busy])
  useEffect(() => { if (open && view === "log") loadLog() }, [open, view])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    window.addEventListener("keydown", esc)
    return () => window.removeEventListener("keydown", esc)
  }, [open])

  async function loadLog() {
    const { data } = await supabase.from("ops_ai_changes").select("id, created_at, page, asked, changes, undone_at, undo_note").order("created_at", { ascending: false }).limit(20)
    setLog((data ?? []) as LogRow[])
  }

  const patch = (i: number, m: Partial<Extract<Msg, { from: "boogie" }>>) => setMsgs((all) => all.map((x, k) => (k === i && x.from === "boogie" ? { ...x, ...m } : x)))

  async function send(raw: string) {
    const message = raw.trim()
    if (!message || busy) return
    setView("chat"); setText("")
    const history = msgs.map((m) => ({ role: m.from, text: m.from === "boogie" && m.changes?.length ? `${m.text} (proposed: ${m.changes.map((c) => c.label).join("; ")}${m.state ? `, ${m.state}` : ""})` : m.text }))
    setMsgs((all) => [...all, { from: "jordan", text: message }])
    setBusy(true)
    try {
      const r = await callFunction<{ reply: string; proposed: Proposed[]; changes: Change[]; skipped: string[] }>("ops-ai", { mode: "assist", page: pathname, message, history, today: today() })
      setMsgs((all) => [...all, { from: "boogie", text: r.reply, asked: message, proposed: r.proposed, changes: r.changes, skipped: r.skipped, state: r.changes.length ? "open" : undefined }])
    } catch (e) {
      setMsgs((all) => [...all, { from: "boogie", text: "", error: e instanceof Error ? e.message : String(e) }])
    } finally { setBusy(false) }
  }

  async function applyAt(i: number) {
    const m = msgs[i]
    if (m.from !== "boogie" || !m.proposed) return
    patch(i, { state: "applying", error: undefined })
    try {
      const r = await callFunction<{ id: string; changes: Change[]; skipped: string[] }>("ops-ai", { mode: "assist_apply", page: pathname, asked: m.asked ?? "", reply: m.text, proposed: m.proposed, today: today() })
      patch(i, { state: "applied", logId: r.id, changes: r.changes, skipped: r.skipped })
      setLog(null)
    } catch (e) { patch(i, { state: "open", error: e instanceof Error ? e.message : String(e) }) }
  }

  async function undoAt(i: number) {
    const m = msgs[i]
    if (m.from !== "boogie" || !m.logId) return
    patch(i, { state: "undoing", error: undefined })
    try {
      const r = await callFunction<{ undone: number; skipped: string[] }>("ops-ai", { mode: "assist_undo", id: m.logId })
      patch(i, { state: "undone", skipped: r.skipped })
    } catch (e) { patch(i, { state: "applied", error: e instanceof Error ? e.message : String(e) }) }
  }

  async function undoLog(id: string) {
    try { await callFunction("ops-ai", { mode: "assist_undo", id }) } finally { loadLog() }
  }

  const count = topics?.length ?? 0
  const showHint = !open && !hintOff && count > 0

  return (
    <div className="no-print">
      {open && (
        <section role="dialog" aria-label="Ask Boogie"
          className="fixed inset-x-0 bottom-0 top-[70px] z-50 flex flex-col overflow-hidden rounded-t-2xl border border-primary bg-[#141414] shadow-2xl md:inset-x-auto md:bottom-[116px] md:right-[42px] md:top-auto md:h-[620px] md:max-h-[calc(100svh-140px)] md:w-[420px] md:rounded-2xl">
          <header className="flex items-center gap-3 border-b border-border px-4 py-3">
            {view !== "topics" && (
              <button type="button" onClick={() => setView("topics")} aria-label="Back to topics" className="-ml-1 flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-primary"><ChevronLeft className="size-5" /></button>
            )}
            <Avatar />
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-lg font-bold uppercase leading-tight tracking-wider text-primary">{view === "log" ? "Change log" : "Ask Boogie"}</h2>
              <p className="truncate text-xs text-muted-foreground">Fixes your data. Nothing changes until you tap Apply.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close Ask Boogie" className="flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-white/5 hover:text-foreground md:size-8"><X className="size-5 md:size-4" /></button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 text-sm">
            {view === "topics" && (
              <div className="space-y-5">
                {topics === null && <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Looking at this page…</p>}
                {topics && topics.length > 0 && (
                  <div>
                    <h3 className="mb-2 font-heading text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">Spotted on this page</h3>
                    <div className="space-y-2">
                      {topics.map((t) => (
                        <button key={t.title} type="button" onClick={() => (t.ask.endsWith(" ") ? (setText(t.ask), setView("chat"), setTimeout(() => input.current?.focus(), 0)) : send(t.ask))}
                          className="block w-full rounded-lg border border-border bg-card px-3 py-2.5 text-left hover:border-primary">
                          <b className="block">{t.title}</b><span className="text-xs text-muted-foreground">{t.sub}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <h3 className="mb-2 font-heading text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">Common fixes</h3>
                  <div className="flex flex-wrap gap-2">
                    {COMMON.map((c) => (
                      <button key={c} type="button" onClick={() => { setText(c + ": "); setView("chat"); setTimeout(() => input.current?.focus(), 0) }}
                        className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold hover:border-primary hover:text-primary">{c}</button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  {msgs.length > 0 && <button type="button" onClick={() => setView("chat")} className="text-primary underline underline-offset-2">Back to this chat</button>}
                  <button type="button" onClick={() => setView("log")} className="flex items-center gap-1 text-primary underline underline-offset-2"><History className="size-3.5" />Change log</button>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">Boogie can fix bills, ledger categories, receipts, trip miles and hours, and balances. It can't move money, delete anything, or change venue or investor terms.</p>
              </div>
            )}

            {view === "chat" && (
              <div className="space-y-3">
                {msgs.length === 0 && <p className="text-muted-foreground">Tell me what's wrong, like "Extra Space already charged on the 26th".</p>}
                {msgs.map((m, i) => m.from === "jordan" ? (
                  <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gold px-3 py-2 text-[#121212]">{m.text}</p>
                ) : (
                  <div key={i} className="max-w-[92%] space-y-2">
                    {m.text && <p className="whitespace-pre-wrap rounded-2xl rounded-bl-md bg-card px-3 py-2">{m.text}</p>}
                    {m.changes && m.changes.length > 0 && <ChangeCard m={m} onApply={() => applyAt(i)} onCancel={() => patch(i, { state: "cancelled" })} onUndo={() => undoAt(i)} />}
                    {m.skipped && m.skipped.length > 0 && <p className="px-1 text-xs text-muted-foreground">Left out: {m.skipped.join("; ")}.</p>}
                    {m.error && <p className="px-1 text-xs text-destructive">{m.error}</p>}
                  </div>
                ))}
                {busy && <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Boogie is checking the records…</p>}
                <div ref={end} />
              </div>
            )}

            {view === "log" && (
              <div className="space-y-3">
                {log === null && <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Loading…</p>}
                {log && log.length === 0 && <p className="text-muted-foreground">No changes yet.</p>}
                {log?.map((r) => (
                  <div key={r.id} className="rounded-lg border border-border bg-card p-3">
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{when(r.created_at)}{r.page ? ` · ${r.page.replace(/^\/ops/, "") || "/"}` : ""}</span>
                      {r.undone_at ? <span className="font-semibold">Undone</span> : (
                        <button type="button" onClick={() => undoLog(r.id)} className="flex items-center gap-1 font-heading font-semibold uppercase tracking-wider text-primary"><Undo2 className="size-3.5" />Undo</button>
                      )}
                    </div>
                    <p className="mb-1.5 italic">"{r.asked}"</p>
                    <ul className="list-disc space-y-0.5 pl-4 text-xs">{r.changes.map((c, k) => <li key={k} className={cn(r.undone_at && "line-through opacity-60")}>{c.label}</li>)}</ul>
                    {r.undo_note && <p className="mt-1 text-xs text-muted-foreground">Not undone: {r.undo_note}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {view !== "log" && (
            <form onSubmit={(e) => { e.preventDefault(); send(text) }} className="flex items-end gap-2 border-t border-border p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] md:pb-3">
              <textarea ref={input} value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Type a fix…"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text) } }}
                className="max-h-32 min-h-10 flex-1 resize-none rounded-lg border border-border bg-[#1c1c1c] px-3 py-2 text-base outline-none focus:border-primary md:text-sm" />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="bg-gold flex size-10 shrink-0 items-center justify-center rounded-full text-[#121212] disabled:opacity-40"><ArrowUp className="size-5" /></button>
            </form>
          )}
        </section>
      )}

      {showHint && (
        <button type="button" onClick={() => { setOpen(true); setView("topics") }}
          className="fixed bottom-[58px] right-[114px] z-40 hidden items-center gap-2 rounded-full border border-primary bg-[#161616] py-2 pl-4 pr-2 text-sm font-semibold shadow-lg md:flex">
          {count} thing{count === 1 ? "" : "s"} to fix on this page
          <span role="button" tabIndex={0} aria-label="Hide hint" onClick={(e) => { e.stopPropagation(); setHintOff(true); sessionStorage.setItem("ask-boogie-hint", "off") }} className="flex size-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"><X className="size-3.5" /></span>
        </button>
      )}

      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close Ask Boogie" : "Ask Boogie"} aria-expanded={open}
        style={{ background: RAYS, boxShadow: "0 0 0 6px rgba(250,212,88,.12), 0 12px 30px rgba(0,0,0,.6)" }}
        className={cn("fixed bottom-[calc(env(safe-area-inset-bottom)+94px)] right-4 z-40 flex size-[66px] items-center justify-center overflow-hidden rounded-full border-2 border-[#fad458] md:bottom-[42px] md:right-[42px] md:size-[60px]", open && "max-md:hidden")}>
        {open ? <X className="size-5 text-primary" strokeWidth={2.5} /> : <img src={boogie} alt="" className="block h-[37px] w-auto md:h-[38px]" />}
        {!open && count > 0 && <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-brand-pink text-[11px] font-bold text-[#121212] md:hidden">{count}</span>}
      </button>
    </div>
  )
}

function Avatar() {
  return (
    <span style={{ background: RAYS }} className="flex size-[38px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#fad458]">
      <img src={boogie} alt="" className="block h-6 w-auto" />
    </span>
  )
}

function ChangeCard({ m, onApply, onCancel, onUndo }: { m: Extract<Msg, { from: "boogie" }>; onApply: () => void; onCancel: () => void; onUndo: () => void }) {
  const s = m.state
  return (
    <div className={cn("rounded-xl border bg-[#17140c] p-3", s === "cancelled" || s === "undone" ? "border-border opacity-70" : "border-primary")}>
      <h4 className="mb-1.5 font-heading text-[13px] font-semibold uppercase tracking-wider text-primary">{m.changes!.length === 1 ? "1 change" : `${m.changes!.length} changes`}</h4>
      <ul className="mb-3 list-disc space-y-1 pl-4 text-[13px]">{m.changes!.map((c, k) => <li key={k} className={cn(s === "undone" && "line-through")}>{c.label}</li>)}</ul>
      {(s === "open" || s === "applying") && (
        <div className="flex gap-2">
          <button type="button" onClick={onApply} disabled={s === "applying"} className="bg-gold flex h-9 items-center gap-1.5 rounded-md px-4 font-heading text-sm font-bold uppercase tracking-wider text-[#121212] disabled:opacity-60">
            {s === "applying" ? <Spinner /> : <Check className="size-4" />}Apply
          </button>
          <button type="button" onClick={onCancel} disabled={s === "applying"} className="h-9 rounded-md border border-border px-4 font-heading text-sm font-bold uppercase tracking-wider">Cancel</button>
        </div>
      )}
      {s === "cancelled" && <p className="text-xs text-muted-foreground">Cancelled. Nothing changed.</p>}
      {(s === "applied" || s === "undoing") && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-success">✓ Done · in the change log</span>
          <button type="button" onClick={onUndo} disabled={s === "undoing"} className="flex items-center gap-1 font-heading font-semibold uppercase tracking-wider text-primary">{s === "undoing" ? <Spinner /> : <Undo2 className="size-3.5" />}Undo</button>
          <button type="button" onClick={() => window.location.reload()} className="flex items-center gap-1 text-primary underline underline-offset-2"><RotateCw className="size-3" />Refresh page to see it</button>
        </div>
      )}
      {s === "undone" && <p className="text-xs text-muted-foreground">Undone. Back to how it was.</p>}
    </div>
  )
}
