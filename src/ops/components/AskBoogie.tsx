// Ask Boogie: owner-only floating helper that answers money and restock questions from the same
// numbers the Plan page shows, and fixes the app's data from plain words.
// Boogie proposes field changes; nothing is written until the owner taps APPLY, and every
// APPLY lands in ops_ai_changes (the change log) with an UNDO. Mockup approved 2026-12-27.
import { useEffect, useRef, useState } from "react"
import { useLocation } from "react-router-dom"
import { ArrowUp, Check, ChevronLeft, History, RotateCw, Undo2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { callFunction, supabase } from "@/ops/lib/supabase"
import { addDays, fullDate, shortDate, today, when } from "@/ops/lib/format"
import { ASK_EVENT } from "@/ops/lib/askBoogie"
import { useMember } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { Button } from "@/ops/ui/button"
import { Spinner } from "@/ops/ui/spinner"
import boogie from "@/ops/assets/boogie-full.webp"

type Proposed = { op: string; table: string; id: string; field: string; value: unknown; date: string | null; why: string }
type Change = { op: string; table: string; id: string; field: string; label: string; before: unknown; after: unknown }
type Sums = { lines: { label: string; amount: number }[]; total: number }
type Msg =
  | { from: "jordan"; text: string }
  | { from: "boogie"; text: string; asked?: string; proposed?: Proposed[]; changes?: Change[]; skipped?: string[]; sums?: Sums | null
      state?: "open" | "applying" | "applied" | "cancelled" | "undoing" | "undone"; logId?: string; error?: string }
type LogRow = { id: string; created_at: string; page: string | null; asked: string; changes: Change[]; undone_at: string | null; undo_note: string | null }
type Topic = { title: string; sub: string; ask: string }

// Dim rays behind Boogie, centred on his disco ball (brand rule). Jordan 2026-12-27: 20% always.
const dollarsCents = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const RAYS = "repeating-conic-gradient(from 0deg at 45% 38%, rgba(250,212,88,.07) 0deg 7deg, rgba(0,0,0,0) 7deg 18deg), #161616"

const QUESTIONS = [
  "How much can I spend today?",
  "What should I restock right now?",
  "Can I pay extra on a card this week?",
  "Which week ahead is the tightest?",
  "What happens if I spend $500 on stock?",
]
const COMMON = [
  "A bill was already paid",
  "Change a bill's due date or amount",
  "Fix a trip's miles or hours",
  "Update a card balance",
  "Recategorize a ledger line",
]

// Working the numbers out takes a few reads, so a back-and-forth reuses them for 5 minutes.
let facts: { at: number; data: Promise<unknown> } | null = null
function moneyFacts() {
  if (!facts || Date.now() - facts.at > 5 * 60_000) facts = { at: Date.now(), data: import("@/ops/lib/aiData").then((m) => m.possibleFacts()).catch(() => { facts = null; return null }) }
  return facts.data
}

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

  // Opened from a page, sometimes with a question already in it.
  const sendRef = useRef(send)
  useEffect(() => { sendRef.current = send })
  useEffect(() => {
    const on = (e: Event) => { const q = (e as CustomEvent<string>).detail; setOpen(true); if (q) void sendRef.current(q); else setView((v) => (v === "log" ? "topics" : v)) }
    window.addEventListener(ASK_EVENT, on)
    return () => window.removeEventListener(ASK_EVENT, on)
  }, [])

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
      const r = await callFunction<{ reply: string; sums?: Sums | null; proposed: Proposed[]; changes: Change[]; skipped: string[] }>("ops-ai", { mode: "assist", page: pathname, message, history, today: today(), facts: await moneyFacts() })
      setMsgs((all) => [...all, { from: "boogie", text: r.reply, sums: r.sums, asked: message, proposed: r.proposed, changes: r.changes, skipped: r.skipped, state: r.changes.length ? "open" : undefined }])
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
      facts = null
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
      facts = null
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
          className="fixed inset-x-0 bottom-0 top-[70px] z-50 flex flex-col overflow-hidden rounded-t-2xl border border-primary bg-[#141414] shadow-2xl md:inset-x-auto md:bottom-[60px] md:right-[12px] md:top-auto md:h-[560px] md:max-h-[calc(100svh-84px)] md:w-[360px] md:rounded-2xl">
          <header className="flex items-center gap-3 border-b border-border px-4 py-3">
            {view !== "topics" && (
              <button type="button" onClick={() => setView("topics")} aria-label="Back to topics" className="-ml-1 flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-primary"><ChevronLeft className="size-5" /></button>
            )}
            <Avatar />
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-lg font-bold uppercase leading-tight tracking-wider text-primary">{view === "log" ? "Change log" : "Ask Boogie"}</h2>
              <p className="truncate text-xs text-muted-foreground">Ask about money, or fix something.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close Ask Boogie" className="flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-white/5 hover:text-foreground md:size-8"><X className="size-5 md:size-4" /></button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 text-sm">
            {view === "topics" && (
              <div className="space-y-5">
                <div>
                  <h3 className="mb-2 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider text-muted-foreground">What's possible</h3>
                  <div className="flex flex-wrap gap-2">
                    {QUESTIONS.map((c) => <button key={c} type="button" onClick={() => send(c)} className="rounded-md border border-border px-3 py-1.5 text-left text-xs font-semibold hover:border-primary hover:text-primary">{c}</button>)}
                  </div>
                </div>
                {topics === null && <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Looking at this page…</p>}
                {topics && topics.length > 0 && (
                  <div>
                    <h3 className="mb-2 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider text-muted-foreground">Spotted on this page</h3>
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
                  <h3 className="mb-2 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider text-muted-foreground">Common fixes</h3>
                  <div className="flex flex-wrap gap-2">
                    {COMMON.map((c) => (
                      <button key={c} type="button" onClick={() => { setText(c + ": "); setView("chat"); setTimeout(() => input.current?.focus(), 0) }}
                        className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:border-primary hover:text-primary">{c}</button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  {msgs.length > 0 && <button type="button" onClick={() => setView("chat")} className="text-primary underline underline-offset-2">Back to this chat</button>}
                  <button type="button" onClick={() => setView("log")} className="flex items-center gap-1 text-primary underline underline-offset-2"><History className="size-3.5" />Change log</button>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">Answers use the same numbers as your Plan page. Boogie can also fix bills, ledger categories, receipts, trip miles and hours, and balances. Nothing changes until you tap Apply. It can't move money, delete anything, or change venue or investor terms.</p>
              </div>
            )}

            {view === "chat" && (
              <div className="space-y-3">
                {msgs.length === 0 && <p className="text-muted-foreground">Ask what you can afford, or tell me what's wrong, like "Extra Space already charged on the 26th".</p>}
                {msgs.map((m, i) => m.from === "jordan" ? (
                  <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-xl rounded-br-sm bg-gold px-3 py-2 text-[#121212]">{m.text}</p>
                ) : (
                  <div key={i} className="max-w-[92%] space-y-2">
                    {m.text && <p className="whitespace-pre-wrap rounded-xl rounded-bl-sm bg-card px-3 py-2">{m.text}</p>}
                    {m.sums && (
                      <div className="rounded-xl border border-border bg-card px-3 py-2 text-[0.8125rem]">
                        {m.sums.lines.map((l, k) => <div key={k} className="flex justify-between gap-3 py-0.5"><span>{l.label}</span><span className="tabular-nums">{dollarsCents(l.amount)}</span></div>)}
                        <div className="mt-1 flex justify-between gap-3 border-t border-border pt-1 font-bold"><span>Total</span><span className="tabular-nums">{dollarsCents(m.sums.total)}</span></div>
                      </div>
                    )}
                    {m.changes && m.changes.length > 0 && <ChangeCard m={m} onApply={() => applyAt(i)} onCancel={() => patch(i, { state: "cancelled" })} onUndo={() => undoAt(i)} />}
                    {m.skipped && m.skipped.length > 0 && <p className="px-1 text-xs text-muted-foreground">Left out: {m.skipped.join("; ")}.</p>}
                    {m.error && <p className="px-1 text-xs text-destructive">{m.error}</p>}
                  </div>
                ))}
                {busy && <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Boogie is checking the numbers…</p>}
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
              <textarea ref={input} value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Ask or type a fix…"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text) } }}
                className="max-h-32 min-h-10 flex-1 resize-none rounded-lg border border-border bg-[#1c1c1c] px-3 py-2 text-base outline-none focus:border-primary md:text-sm" />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="bg-gold flex size-10 shrink-0 items-center justify-center rounded-full text-[#121212] disabled:opacity-40"><ArrowUp className="size-5" /></button>
            </form>
          )}
        </section>
      )}

      {showHint && (
        <button type="button" onClick={() => { setOpen(true); setView("topics") }}
          className="fixed bottom-[14px] right-[56px] z-40 hidden items-center gap-2 rounded-md border border-primary bg-[#161616] py-1 pl-3 pr-1 text-sm font-semibold shadow-lg md:flex">
          {count} thing{count === 1 ? "" : "s"} to fix on this page
          <span role="button" tabIndex={0} aria-label="Hide hint" onClick={(e) => { e.stopPropagation(); setHintOff(true); sessionStorage.setItem("ask-boogie-hint", "off") }} className="flex size-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"><X className="size-3.5" /></span>
        </button>
      )}

      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close Ask Boogie" : "Ask Boogie"} aria-expanded={open}
        style={{ background: RAYS, boxShadow: "0 12px 30px rgba(0,0,0,.6)" }}
        className={cn("fixed bottom-[calc(env(safe-area-inset-bottom)+94px)] right-4 z-40 flex size-[48px] items-center justify-center overflow-hidden rounded-full border-2 border-[#fad458] md:border md:bottom-[12px] md:right-[12px] md:size-[36px]", open && "max-md:hidden")}>
        {open ? <X className="size-5 text-primary" strokeWidth={2.5} /> : <img src={boogie} alt="" className="block h-[27px] w-auto md:h-[22px]" />}
        {!open && count > 0 && <span className="absolute right-0 top-0 flex size-4 items-center justify-center rounded-full bg-brand-pink text-2xs font-bold text-[#121212] md:hidden">{count}</span>}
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
      <h4 className="mb-1.5 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider text-primary">{m.changes!.length === 1 ? "1 change" : `${m.changes!.length} changes`}</h4>
      <ul className="mb-3 list-disc space-y-1 pl-4 text-[0.8125rem]">{m.changes!.map((c, k) => <li key={k} className={cn(s === "undone" && "line-through")}>{c.label}</li>)}</ul>
      {(s === "open" || s === "applying") && (
        <div className="flex gap-2">
          <Button onClick={onApply} disabled={s === "applying"}>{s === "applying" ? <Spinner /> : <Check />} Apply</Button>
          <Button variant="outline" onClick={onCancel} disabled={s === "applying"}>Cancel</Button>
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
