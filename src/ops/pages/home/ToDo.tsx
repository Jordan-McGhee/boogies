// Boogie's To Do on Home: tasks Jordan types in, together with what the app spots on its own.
import { useState } from "react"
import { Link } from "react-router-dom"
import { ChevronDown, CircleCheck, Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { DatePicker } from "@/ops/components/DatePicker"
import { useData } from "@/ops/lib/api"
import { setReminderDone } from "@/ops/lib/accounts"
import { daysBetween, longDate, shortDate, today } from "@/ops/lib/format"
import { p } from "@/ops/lib/paths"
import { addTodo, deleteTodo, doneDay, listTodos, setTodoDone, todoGroup, updateTodo, type Group, type Todo } from "@/ops/lib/todos"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Input } from "@/ops/ui/input"
import { Skeleton } from "@/ops/ui/skeleton"

/** Something the app spotted. `reminder` is an account reminder's id: those can be ticked off. */
export type AutoItem = { key: string; icon: React.ReactNode; title: string; sub: string; to: string; action: string; urgent?: boolean; reminder?: string }

const AUTO_SHOWN = 3
const fail = (e: unknown) => toast.error("Couldn't save", { description: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) })
const dueText = (t: Todo) => {
  if (!t.due_on) return "No date"
  const n = daysBetween(today(), t.due_on)
  return n < 0 ? `Overdue since ${shortDate(t.due_on)}` : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due ${longDate(t.due_on)}`
}

export function ToDo({ items, loading, reloadReminders }: { items: AutoItem[]; loading: boolean; reloadReminders: () => unknown }) {
  const todos = useData(listTodos)
  const [body, setBody] = useState("")
  const [due, setDue] = useState("")
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [open, setOpen] = useState({ auto: false, later: false, done: false })
  const toggle = (k: keyof typeof open) => setOpen((o) => ({ ...o, [k]: !o[k] }))

  const mine = (todos.data ?? []).filter((t) => !t.done_at)
  const done = (todos.data ?? []).filter((t) => t.done_at)
  const of = (g: Group) => mine.filter((t) => todoGroup(t) === g).sort((a, b) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"))
  const isNow = (i: AutoItem) => !!i.urgent || !!i.reminder
  const autoNow = items.filter(isNow), auto = items.filter((i) => !isNow(i))
  const now = of("now"), next = of("next"), later = of("later")
  const count = now.length + autoNow.length

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!body.trim() || busy) return
    setBusy(true)
    try { await addTodo(body.trim(), due || null); setBody(""); setDue(""); await todos.reload() } catch (x) { fail(x) } finally { setBusy(false) }
  }
  const tick = async (label: string, save: (done: boolean) => Promise<void>, reload: () => unknown) => {
    const run = async (v: boolean) => { try { await save(v); await reload(); return true } catch (x) { fail(x); return false } }
    if (await run(true)) toast.success("Done", { description: label, action: { label: "Undo", onClick: () => void run(false) } })
  }

  const mineRow = (t: Todo) => editing === t.id
    ? <EditRow key={t.id} t={t} close={() => setEditing(null)} reload={todos.reload} />
    : (
      <li key={t.id} className="group flex items-center gap-3 py-2.5">
        <Tick label={t.body} onTick={() => tick(t.body, (v) => setTodoDone(t.id, v), todos.reload)} />
        <button type="button" onClick={() => setEditing(t.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left normal-case tracking-normal" aria-label={`Edit: ${t.body}`}>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-semibold">{t.body}</span>
            <span className={cn("block text-xs", t.due_on && t.due_on < today() ? "font-semibold text-warning" : "text-muted-foreground")}>{dueText(t)}</span>
          </span>
          <Pencil className="size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover:text-primary group-hover:opacity-100" aria-hidden="true" />
        </button>
      </li>
    )
  const autoRow = (i: AutoItem) => (
    <li key={i.key} className="flex items-center gap-3 py-2.5">
      {i.reminder
        ? <Tick label={i.title} onTick={() => tick(i.title, (v) => setReminderDone([i.reminder!], v), reloadReminders)} />
        : <span className="grid w-5 shrink-0 place-items-center [&_svg]:size-5">{i.icon}</span>}
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{i.title}</p><p className="text-xs text-muted-foreground">{i.sub}</p></div>
      <Button size="sm" variant={i.urgent ? "default" : "outline"} asChild><Link to={p(i.to)}>{i.action}</Link></Button>
    </li>
  )

  return (
    <Card className="gap-4 md:gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">Boogie's To Do {count > 0 && <span className="rounded-full bg-secondary px-2 py-0.5 text-2xs font-bold tracking-normal text-primary" aria-label={`${count} to do now`}>{count}</span>}</CardTitle>
        <CardDescription>Tick off your own tasks. Items with a button clear once the work is done.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a task" aria-label="Add a task" maxLength={300} className="min-w-0 flex-1 basis-full sm:basis-40" />
          <DatePicker value={due} onChange={setDue} min={today()} placeholder="Due date" label="Due date" className="flex-1 border-solid border-border sm:flex-none" />
          <Button type="submit" variant="outline" disabled={!body.trim() || busy}><Plus /> Add</Button>
        </form>
        {todos.error && <p className="mt-3 text-sm text-warning">Your tasks couldn't load. {todos.error}</p>}

        {loading && !items.length && <div className="mt-4 space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="shimmer h-10" />)}</div>}
        {!loading && !todos.loading && !items.length && !mine.length && <p className="flex items-center gap-2 pt-4 text-sm text-muted-foreground"><CircleCheck className="size-4 text-success" /> All caught up.</p>}

        {count > 0 && <Section title="Now">{now.map(mineRow)}{autoNow.map(autoRow)}</Section>}
        {next.length + auto.length > 0 && (
          <Section title="Next">
            {next.map(mineRow)}
            {(open.auto ? auto : auto.slice(0, AUTO_SHOWN)).map(autoRow)}
          </Section>
        )}
        <div className="flex flex-wrap gap-x-5">
          {auto.length > AUTO_SHOWN && <More open={open.auto} onClick={() => toggle("auto")}>{open.auto ? "Show fewer" : `${auto.length - AUTO_SHOWN} more from ops`}</More>}
          {later.length > 0 && <More open={open.later} onClick={() => toggle("later")}>Later · {later.length}</More>}
          {done.length > 0 && <More open={open.done} onClick={() => toggle("done")}>Done this week · {done.length}</More>}
        </div>
        {open.later && later.length > 0 && <Section title="Later">{later.map(mineRow)}</Section>}
        {open.done && done.length > 0 && (
          <Section title="Done this week">
            {done.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5 text-sm text-muted-foreground">
                <Checkbox className="size-5" checked aria-label={`Put back: ${t.body}`} onCheckedChange={async () => { try { await setTodoDone(t.id, false); await todos.reload() } catch (x) { fail(x) } }} />
                <span className="min-w-0 flex-1 break-words line-through">{t.body}</span><span className="shrink-0 text-xs">{shortDate(doneDay(t))}</span>
              </li>
            ))}
          </Section>
        )}
      </CardContent>
    </Card>
  )
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-4"><h3 className="text-2xs font-bold tracking-widest text-muted-foreground">{title}</h3><ul className="divide-y">{children}</ul></section>
)
const More = ({ open, onClick, children }: { open: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-expanded={open} onClick={onClick} className="mt-2 flex min-h-9 items-center gap-1 font-heading text-xs font-semibold text-muted-foreground hover:text-primary">
    {children}<ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
  </button>
)
/** Checkbox with a finger-sized tap area. Shows the tick straight away while the save runs. */
function Tick({ label, onTick }: { label: string; onTick: () => Promise<void> }) {
  const [on, setOn] = useState(false)
  return (
    <label className="-m-2 grid shrink-0 cursor-pointer place-items-center p-2">
      <Checkbox className="size-5 border-primary/60" checked={on} aria-label={`Done: ${label}`} onCheckedChange={async () => { if (on) return; setOn(true); await onTick(); setOn(false) }} />
    </label>
  )
}

function EditRow({ t, close, reload }: { t: Todo; close: () => void; reload: () => unknown }) {
  const [body, setBody] = useState(t.body)
  const [due, setDue] = useState(t.due_on ?? "")
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); await reload(); close() } catch (x) { fail(x); setBusy(false) } }
  return (
    <li className="py-3">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (body.trim()) void run(() => updateTodo(t, { body: body.trim(), due_on: due || null })) }} onKeyDown={(e) => { if (e.key === "Escape") close() }}>
        <Input autoFocus value={body} onChange={(e) => setBody(e.target.value)} aria-label="Task" maxLength={300} className="basis-full" />
        <DatePicker value={due} onChange={setDue} placeholder="Due date" label="Due date" className="border-solid border-border" />
        {due && <Button type="button" variant="ghost" onClick={() => setDue("")}>No date</Button>}
        <span className="ml-auto flex gap-2">
          <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label="Delete task" onClick={() => run(() => deleteTodo(t.id))}><Trash2 /></Button>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button type="submit" disabled={busy || !body.trim()}>Save</Button>
        </span>
      </form>
    </li>
  )
}
