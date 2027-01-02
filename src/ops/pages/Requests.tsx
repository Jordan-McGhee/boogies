import { useMemo, useState } from "react"
import { AiTag } from "@/ops/components/Ai"
import { callFunction } from "@/ops/lib/supabase"
import { Textarea } from "@/ops/ui/textarea"
import { Banknote, ChevronDown, Copy, Inbox, Lock, Mail, Sparkles, MessageSquareHeart, PackagePlus, Search, ShieldAlert, TriangleAlert, Wrench } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { addNotices, listProducts } from "@/ops/lib/api"
import { daysBetween, money, shortDate, today, tsDay, when } from "@/ops/lib/format"
import { groupProducts, isOpen, newCount, norm, requests, statusOf, statusesFor, useRequests, type Group, type Req, type ReqKind } from "@/ops/lib/requests"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Badge } from "@/ops/ui/badge"
import { Input } from "@/ops/ui/input"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Tabs, TabsList, TabsTrigger } from "@/ops/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ops/ui/collapsible"
import { byName } from "@/ops/lib/sort"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/ops/ui/dropdown-menu"

const machineName = (r: { machine: Req["machine"] }) => r.machine?.venue ?? "Unknown machine"
const ago = (ts: string) => {
  const d = daysBetween(tsDay(ts), today())
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`
}
const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}` }
const cents = (c: number | null) => money((c ?? 0) / 100)

async function changeStatus(ids: string[], kind: ReqKind, value: string, what: string) {
  try {
    const undo = await requests.setStatus(ids, value)
    toast(`${what}: ${statusOf(kind, value).label}`, { action: { label: "Undo", onClick: () => { undo().catch(() => toast.error("Couldn't undo. Try again.")) } } })
  } catch (e) {
    toast.error(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`)
  }
}

function StatusMenu({ kind, value, ids, what }: { kind: ReqKind; value: string; ids: string[]; what: string }) {
  const cur = statusOf(kind, value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Status: ${cur.label}. Change status`} className={cn("inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-3 text-xs font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring", cur.tone)}>
          {cur.label}<ChevronDown className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="text-xs uppercase tracking-wider text-muted-foreground">Set status</DropdownMenuLabel>
        {[...statusesFor(kind)].sort((a, b) => byName(a.label, b.label)).map((s) => (
          <DropdownMenuItem key={s.value} disabled={s.value === value} onSelect={() => changeStatus(ids, kind, s.value, what)}>
            <span className={cn("size-2.5 rounded-full", s.tone.split(" ")[0])} />{s.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={value === "spam"} onSelect={() => changeStatus(ids, kind, "spam", what)} className="text-muted-foreground"><ShieldAlert />Mark as spam</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ------------------------------------------------------------------ products */
function ProductGroup({ g }: { g: Group }) {
  const [open, setOpen] = useState(false)
  const n = g.items.length
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b last:border-b-0">
      <div className="flex items-start gap-3 px-3 py-3 sm:items-center sm:gap-4 sm:px-4">
        <div className={cn("flex size-14 shrink-0 flex-col items-center justify-center rounded-xl", n > 1 ? "bg-primary text-primary-foreground" : "bg-secondary text-primary")}>
          <span className="font-heading text-xl font-bold leading-none">{n}×</span>
          <span className="mt-0.5 text-[0.5625rem] font-bold uppercase tracking-wider opacity-80">asked</span>
        </div>
        <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
          <CollapsibleTrigger className="block w-full min-w-0 rounded-md text-left normal-case tracking-normal outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-1">
            <span className="block break-words font-semibold leading-snug">{g.product}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span className="font-medium text-foreground/80">{machineName(g)}</span>
              {g.category && <Badge variant="outline" className="text-3xs">{g.category}</Badge>}
              <span>Last asked {ago(g.items[0].created_at)}</span>
            </span>
          </CollapsibleTrigger>
          <div className="mt-2 sm:mt-0"><StatusMenu kind="product" value={g.status} ids={g.items.map((i) => i.id)} what={g.product} /></div>
        </div>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={open ? "Hide requests" : "Show each request"}>
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <ul className="mx-3 mb-3 space-y-1 rounded-lg bg-muted/60 p-2 sm:ml-[5.5rem] sm:mr-4">
          {g.items.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 rounded-md px-2 py-1.5 text-sm">
              <span className="min-w-0 break-words">
                <span className="font-medium">{when(r.created_at)}</span>
                <span className="text-muted-foreground"> · typed “{r.product}”</span>
                {r.details && <span className="block text-muted-foreground">Note: {r.details}</span>}
              </span>
              {r.status !== "spam" && (
                <button type="button" className="shrink-0 text-xs font-semibold normal-case tracking-normal text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  onClick={() => changeStatus([r.id], "product", "spam", "Request")}>Spam</button>
              )}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/* ------------------------------------------------------------------ refunds */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-2xs font-bold uppercase tracking-wider text-muted-foreground">{label}</dt><dd className="mt-0.5 text-sm font-medium">{children}</dd></div>
}

function MoneyCard({ r }: { r: Req }) {
  const what = `${cents(r.amount_cents)} request`
  const daysLeft = r.kind === "overcharge" && r.order_date ? 14 - daysBetween(r.order_date, today()) : null
  const copy = () => navigator.clipboard.writeText(r.email ?? "").then(() => toast.success("Email copied"), () => toast.error("Couldn't copy. Select the address instead."))
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{r.kind === "refund" ? "Refund" : "Overcharge review"}</Badge>
              <span className="text-xs text-muted-foreground">Sent {when(r.created_at)}</span>
            </div>
            <p className="mt-2 font-heading text-3xl font-bold tabular-nums">{cents(r.amount_cents)}</p>
            <p className="mt-1 font-semibold">{r.reason}</p>
          </div>
          <StatusMenu kind={r.kind} value={r.status} ids={[r.id]} what={what} />
        </div>
        {r.details && <p className="mt-3 break-words rounded-lg bg-muted/60 p-3 text-sm">“{r.details}”</p>}
        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Machine">{machineName(r)}</Field>
          <Field label="Order">{r.order_date ? shortDate(r.order_date) : "Not given"}{r.order_time ? `, ${clock(r.order_time)}` : ""}</Field>
          <Field label="Card">•••• {r.card_last4}</Field>
          <Field label="Email">
            <span className="flex items-center gap-1">
              <span className="select-all break-all">{r.email}</span>
              <button type="button" aria-label="Copy email" onClick={copy} className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><Copy className="size-3.5" /></button>
            </span>
          </Field>
        </dl>
        {daysLeft !== null && r.status === "new" && (
          <p className={cn("mt-4 flex items-center gap-2 text-sm font-medium", daysLeft <= 3 ? "text-destructive" : "text-muted-foreground")}>
            <TriangleAlert className="size-4 shrink-0" />
            {daysLeft > 1 ? `${daysLeft} days left in the 14-day review window` : daysLeft === 1 ? "Last day of the 14-day review window" : daysLeft === 0 ? "Review window ends today" : "Past the 14-day review window"}
          </p>
        )}
        {r.status === "new" && (
          <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
            <Button className="uppercase tracking-wide" onClick={() => changeStatus([r.id], r.kind, "refunded", what)}><Banknote /> Mark refunded</Button>
            <Button variant="outline" className="uppercase tracking-wide" onClick={() => changeStatus([r.id], r.kind, "denied", what)}>Deny</Button>
          </div>
        )}
        {r.email && <DraftReply r={r} />}
      </CardContent>
    </Card>
  )
}

/** AI drafts a reply; Jordan edits it and sends it from his own email. Nothing is sent from here. */
function DraftReply({ r }: { r: Req }) {
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const draft = async () => {
    setBusy(true)
    try {
      // Only what the reply needs: no email address or card digits go to the AI.
      const res = await callFunction<{ reply: string }>("ops-ai", { mode: "reply", request: {
        kind: r.kind === "refund" ? "refund request" : "overcharge review", status: r.status, amount: cents(r.amount_cents),
        reason: r.reason, details: r.details, machine: machineName(r), order_date: r.order_date, sent: r.created_at.slice(0, 10),
      } })
      setText(res.reply)
    } catch (e) { toast.error("Couldn't draft a reply", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  const subject = `Your Boogie's ${r.kind === "refund" ? "refund" : "charge"} request`
  return (
    <div className="mt-4 border-t pt-4">
      {text === null ? (
        <Button variant="outline" size="sm"  disabled={busy} onClick={draft}>{busy ? <Spinner /> : <Sparkles />} Draft a reply</Button>
      ) : (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><AiTag /> Draft reply · edit before sending</p>
          <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" asChild><a href={`mailto:${encodeURIComponent(r.email ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}><Mail /> Open in email</a></Button>
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Reply copied"))}><Copy /> Copy</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={draft}>{busy ? <Spinner /> : <Sparkles />} Redo</Button>
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ machine problems */
function IssueCard({ r }: { r: Req }) {
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(false)
  const soldOut = r.issue === "Item sold out"
  const canNotice = soldOut && r.machine?.vertical === "mini_market" && !["fixed", "spam"].includes(r.status)
  const addNotice = async () => {
    if (!r.machine) return
    setBusy(true)
    try {
      const item = (r.details ?? "").trim()
      // Name a product on Pack only when the customer's words match exactly one of ours.
      const q = norm(item)
      const hits = q.length >= 3 ? (await listProducts()).filter((p) => norm(p.name).includes(q) || q.includes(norm(p.name))) : []
      await addNotices([{ machine_id: r.machine.id, body: `Customer says ${item || "an item"} is sold out`, product_ids: hits.length === 1 ? [hits[0].id] : [] }])
      setAdded(true)
      if (r.status === "new") await requests.setStatus([r.id], "fixing")
      toast.success(`Pack notice added for ${r.machine.venue}`, { description: "Restockers see it on Pack. They don't see the request." })
    } catch (e) {
      toast.error(`Couldn't add the notice: ${e instanceof Error ? e.message : String(e)}`)
    } finally { setBusy(false) }
  }
  return (
    <Card className="gap-0 py-0">
      <CardContent className="flex items-start gap-3 p-4 sm:p-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#2a2418] text-[#fad458]"><Wrench className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{r.issue} <span className="font-normal text-muted-foreground">· {machineName(r)}</span></p>
          {r.details && <p className="mt-1 break-words text-sm">{soldOut ? <>Item: <b>{r.details}</b></> : `“${r.details}”`}</p>}
          <p className="mt-1 text-xs text-muted-foreground">Sent {when(r.created_at)}</p>
          {added && <p className="mt-3 text-sm font-medium text-success">Added to Pack.</p>}
          {canNotice && !added && (
            <Button variant="outline" size="sm" className="mt-3 uppercase tracking-wide" disabled={busy} onClick={addNotice}>
              {busy ? <Spinner /> : <PackagePlus />} Add to Pack notice
            </Button>
          )}
        </div>
        <StatusMenu kind="issue" value={r.status} ids={[r.id]} what={r.issue ?? "Problem"} />
      </CardContent>
    </Card>
  )
}

/* ------------------------------------------------------------------ page */
function Empty({ text }: { text: string }) {
  return <div className="flex flex-col items-center gap-2 py-14 text-center text-muted-foreground"><Inbox className="size-8" /><p className="text-sm">{text}</p></div>
}

const TABS = [
  { v: "products", label: "Products", short: "Products", icon: MessageSquareHeart },
  { v: "money", label: "Refunds", short: "Refunds", icon: Banknote },
  { v: "issues", label: "Machine problems", short: "Problems", icon: Wrench },
] as const
type Tab = (typeof TABS)[number]["v"]

export default function Requests() {
  const { list, loaded, error } = useRequests()
  const [tab, setTab] = useState<Tab>("products")
  const [show, setShow] = useState("open")
  const [q, setQ] = useState("")

  const pick = (r: Req) => (show === "open" ? isOpen(r) : show === "done" ? !isOpen(r) && r.status !== "spam" : show === "spam" ? r.status === "spam" : r.status !== "spam")
  const products = list.filter((r) => r.kind === "product")
  const moneyReqs = list.filter((r) => r.kind === "refund" || r.kind === "overcharge")
  const issues = list.filter((r) => r.kind === "issue")
  const groups = useMemo(() => groupProducts(products.filter(pick))
    .filter((g) => !q || norm(g.product).includes(norm(q)) || norm(machineName(g)).includes(norm(q))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [list, show, q])
  const counts: Record<Tab, number> = { products: newCount(products), money: newCount(moneyReqs), issues: newCount(issues) }
  const shownMoney = moneyReqs.filter(pick)
  const shownIssues = issues.filter(pick)
  const emptyText = (what: string) => (show === "open" ? `No open ${what}.` : show === "spam" ? "Nothing marked as spam." : "Nothing here yet.")

  return (
    <>
      <PageTitle title="Customer requests" sub="Sent from the QR form on your machines.">
        <span className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold text-primary"><Lock className="size-3.5" /> Only you can see this page</span>
      </PageTitle>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="mb-4">
        <TabsList className="h-auto w-full justify-start gap-5 rounded-none border-0 border-b bg-transparent p-0 md:gap-6">
          {TABS.map(({ v, label, short, icon: Icon }) => (
            <TabsTrigger key={v} value={v} className="h-10 flex-none rounded-none border-0 border-b-2 border-transparent px-0 text-[0.8125rem] data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary">
              <Icon className="hidden size-4 sm:block" /><span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span>
              {counts[v] > 0 && <span className="rounded-full bg-brand-pink px-1.5 text-3xs font-bold text-[#121212]">{counts[v]}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <ToggleGroup type="single" value={show} onValueChange={(v) => v && setShow(v)} className="rounded-lg border bg-card p-0.5">
          {[["open", "Open"], ["done", "Done"], ["all", "All"], ["spam", "Spam"]].map(([v, l]) => (
            <ToggleGroupItem key={v} value={v} className="h-8 px-2.5">{l}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        {tab === "products" && (
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product or machine" aria-label="Search product or machine" className="h-9 pl-9" />
          </div>
        )}
      </div>

      {error && <div className="mb-4"><LoadError message={error} retry={() => requests.refresh()} /></div>}

      {!loaded ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}</div>
      ) : tab === "products" ? (
        <>
          <Card className="gap-0 py-0">
            {groups.length ? groups.map((g) => <ProductGroup key={g.key} g={g} />) : <Empty text={q ? "No matches." : emptyText("product requests")} />}
          </Card>
          <p className="mt-3 text-xs text-muted-foreground">The same product typed at the same machine is one row, even with different capitals or spacing. Most-asked first. Changing a row's status changes every request in it.</p>
        </>
      ) : tab === "money" ? (
        <div className="space-y-3">
          {shownMoney.length ? shownMoney.map((r) => <MoneyCard key={r.id} r={r} />) : <Card><Empty text={emptyText("refund requests")} /></Card>}
        </div>
      ) : (
        <div className="space-y-3">
          {shownIssues.length ? shownIssues.map((r) => <IssueCard key={r.id} r={r} />) : <Card><Empty text={emptyText("machine problems")} /></Card>}
        </div>
      )}
    </>
  )
}
