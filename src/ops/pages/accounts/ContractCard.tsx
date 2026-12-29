import { useState } from "react"
import { Link } from "react-router-dom"
import { AlertTriangle, Pencil, Plus, Trash2, X } from "lucide-react"
import { toast } from "sonner"
import { LoadError } from "@/ops/Layout"
import { AiTag } from "@/ops/components/Ai"
import { TextLink } from "@/ops/components/TextLink"
import { useData } from "@/ops/lib/api"
import { shortDate, today } from "@/ops/lib/format"
import { addMonths, monthEnd, monthLabel, monthStart, termsOn, usd, type Terms } from "@/ops/lib/money"
import { selectCls } from "@/ops/lib/moneyUi"
import { p } from "@/ops/lib/paths"
import { addContract, dayRange, dealHistory, dealText, dealsOn, firstOpenMonth, isOpenMonth, loadVenue, openMonths, paidBy, readContract, removeDeal, saveContract, saveDeal, siteLabel, type Contract, type KeyTerm, type VenueData } from "@/ops/lib/venue"
import { AddFiles, FileRow } from "@/ops/pages/accounts/ContractFiles"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Switch } from "@/ops/ui/switch"
import { Textarea } from "@/ops/ui/textarea"

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))
const field = "h-11 text-base"
const KINDS: [Terms["commission"], string][] = [["none", "No commission"], ["pct_net_sales", "Percent of sales after tax"], ["pct_profit", "Percent of net profit"], ["pct_profit_min", "Percent of net profit, or a minimum if that's more"]]

/** Changes the commission from a month on. Months with a sent or locked statement can't be picked, so nothing already paid moves. */
function DealDialog({ c, onClose, onSaved }: { c: Contract; onClose: () => void; onSaved: () => void }) {
  const first = firstOpenMonth(c), now = monthStart(today())
  const months: string[] = []
  for (let m = first; m <= addMonths(now, 6) || months.length < 4; m = addMonths(m, 1)) months.push(m)
  const t0 = c.machines.find((m) => m.terms)?.terms
  const cur = t0 && termsOn(t0, today())
  const [start, setStart] = useState(months.find((m) => m > now) ?? months[0])
  const [kind, setKind] = useState<Terms["commission"]>(cur?.commission ?? "none")
  const [pct, setPct] = useState(cur?.pct ? String(Number((cur.pct * 100).toFixed(2))) : "")
  const [min, setMin] = useState(cur?.monthly_min ? String(cur.monthly_min) : "")
  const [on, setOn] = useState(c.machines.map((m) => m.id))
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const deal = { commission: kind, pct: kind === "none" ? 0 : Number(pct) / 100, monthly_min: kind === "pct_profit_min" ? Number(min) : 0 }
  const bad = !on.length || (kind !== "none" && !(deal.pct > 0 && deal.pct <= 1)) || (kind === "pct_profit_min" && !(deal.monthly_min > 0))
  // A deal already set to start later still takes over then.
  const later = dealHistory(c).filter((h) => h.starts_on > start)
  const save = async () => {
    setBusy(true)
    try { await saveDeal(on, start, deal, note); toast.success("Commission updated", { description: `${dealText(deal)}, from ${monthLabel(start)}.` }); onSaved(); onClose() }
    catch (e) { toast.error("Couldn't save", { description: errText(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto bg-card sm:max-w-md">
        <DialogHeader className="text-left"><DialogTitle>Change the commission</DialogTitle><DialogDescription>Statements and Money use the new deal from the month you pick. Earlier months keep the old one.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-1.5"><Label htmlFor="dl-start">Starts</Label><select id="dl-start" className={cn(selectCls, "w-full", field)} value={start} onChange={(e) => setStart(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></div>
          <div className="grid gap-1.5"><Label htmlFor="dl-kind">Commission</Label><select id="dl-kind" className={cn(selectCls, "w-full", field)} value={kind} onChange={(e) => setKind(e.target.value as Terms["commission"])}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          {kind !== "none" && <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><Label htmlFor="dl-pct">Percent</Label><Input id="dl-pct" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} className={field} /></div>
            {kind === "pct_profit_min" && <div className="grid gap-1.5"><Label htmlFor="dl-min">Minimum a month $</Label><Input id="dl-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className={field} /></div>}
          </div>}
          {c.machines.length > 1 && <fieldset className="space-y-2"><legend className="mb-1.5 text-sm font-medium">Machines</legend>{c.machines.map((m) => <label key={m.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm"><Checkbox checked={on.includes(m.id)} onCheckedChange={(x) => setOn(x ? [...on, m.id] : on.filter((i) => i !== m.id))} />{siteLabel(c, m)}</label>)}</fieldset>}
          <div className="grid gap-1.5"><Label htmlFor="dl-note">Why it changed</Label><Input id="dl-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who agreed, and how" className={field} /><p className="text-xs text-muted-foreground">Get it in writing and add that file here too.</p></div>
          {later.length > 0 && <p className="text-sm text-warning">Another change starts in {monthLabel(later.at(-1)!.starts_on)} and will replace this one then.</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy || bad}>{busy ? <><Spinner /> Saving…</> : "Save"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Everything about the contract except the commission. "Read it with AI" fills this in; nothing saves until Save. */
function DetailsDialog({ c, onClose, onSaved }: { c: Contract; onClose: () => void; onSaved: () => void }) {
  const [note, setNote] = useState(c.deal_note ?? "")
  const [terms, setTerms] = useState<(KeyTerm & { id: number })[]>(() => c.key_terms.map((t, id) => ({ ...t, id })))
  const [flags, setFlags] = useState(c.flags)
  const [name, setName] = useState(c.name)
  const [payTo, setPayTo] = useState(c.pay_to ?? "")
  const [sites, setSites] = useState(c.sites)
  const [list, setList] = useState(c.list_required)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [read, setRead] = useState<string | null>(null)
  const pays = c.machines.some((m) => m.terms && m.terms.commission !== "none")
  const files = c.files.filter((f) => f.kind === "contract" && f.storage_path)
  const [pick, setPick] = useState(files.at(-1)?.id ?? "")
  const term = (id: number, patch: Partial<KeyTerm>) => setTerms(terms.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  const ask = async () => {
    setReading(true)
    try {
      const r = await readContract(files.find((f) => f.id === pick)!.storage_path!)
      setNote(r.deal_note); setTerms(r.key_terms.map((t, id) => ({ ...t, id: Date.now() + id }))); setFlags(r.flags)
      setRead(dealText({ commission: r.commission, pct: (r.percent ?? 0) / 100, monthly_min: r.monthly_minimum ?? 0 }))
    } catch (e) { toast.error("Couldn't read it", { description: errText(e) }) }
    finally { setReading(false) }
  }
  const save = async () => {
    setBusy(true)
    try {
      await saveContract(c.id, { name: name.trim(), pay_to: payTo.trim() || null, deal_note: note.trim() || null, sites, flags, list_required: list, key_terms: terms.map(({ k, v }) => ({ k: k.trim(), v: v.trim() })).filter((t) => t.k && t.v) })
      toast.success("Terms saved"); onSaved(); onClose()
    } catch (e) { toast.error("Couldn't save", { description: errText(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto bg-card sm:max-w-xl">
        <DialogHeader className="text-left"><DialogTitle>Edit terms</DialogTitle><DialogDescription>These are your notes on the contract. To change what you pay, use Change commission.</DialogDescription></DialogHeader>
        <div className="space-y-5">
          {files.length > 0 && <div className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <AiTag />
              {files.length > 1 ? <select aria-label="Contract to read" className={cn(selectCls, "h-10 min-w-0 flex-1")} value={pick} onChange={(e) => setPick(e.target.value)}>{files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select> : <span className="min-w-0 flex-1 truncate text-sm">{files[0].name}</span>}
              <Button variant="outline" size="sm" disabled={reading} onClick={ask}>{reading ? <><Spinner /> Reading…</> : "Read it again"}</Button>
            </div>
            <p className="text-xs text-muted-foreground">{read ? <>It read the commission as: <b className="text-foreground">{read}</b>. Check the rest below against the PDF before you save.</> : "Replaces the summary, key terms and warnings below. Nothing saves until you press Save."}</p>
          </div>}
          <div className="grid gap-1.5"><Label htmlFor="ct-note">The deal in plain words</Label><Textarea id="ct-note" rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="text-base" /></div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Key terms</p>
            {terms.map((t) => (
              <div key={t.id} className="flex items-start gap-2">
                <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                  <Input aria-label="Term" maxLength={80} value={t.k} onChange={(e) => term(t.id, { k: e.target.value })} placeholder="Renews" className={field} />
                  <Textarea aria-label={`What it says: ${t.k || "new term"}`} rows={1} maxLength={500} value={t.v} onChange={(e) => term(t.id, { v: e.target.value })} className="min-h-11 text-base" />
                </div>
                <Button variant="ghost" size="icon" className="size-11" aria-label={`Remove ${t.k || "term"}`} onClick={() => setTerms(terms.filter((x) => x.id !== t.id))}><Trash2 /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setTerms([...terms, { k: "", v: "", id: Date.now() }])}><Plus /> Add a term</Button>
          </div>
          {pays && <div className="space-y-3 border-t pt-4">
            <p className="text-sm font-medium">On the statement</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="ct-name">Venue name</Label><Input id="ct-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={field} /></div>
              <div className="grid gap-1.5"><Label htmlFor="ct-pay">Check is made out to</Label><Input id="ct-pay" maxLength={120} value={payTo} onChange={(e) => setPayTo(e.target.value)} placeholder={name} className={field} /></div>
              {c.machines.map((m) => <div key={m.id} className="grid gap-3 sm:col-span-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                <div className="grid gap-1.5"><Label htmlFor={`sl-${m.id}`}>Site</Label><Input id={`sl-${m.id}`} maxLength={60} value={sites[m.id]?.label ?? ""} placeholder={m.name} onChange={(e) => setSites({ ...sites, [m.id]: { ...sites[m.id], label: e.target.value } })} className={field} /></div>
                <div className="grid gap-1.5"><Label htmlFor={`sa-${m.id}`}>Address</Label><Input id={`sa-${m.id}`} maxLength={160} value={sites[m.id]?.address ?? ""} onChange={(e) => setSites({ ...sites, [m.id]: { ...sites[m.id], address: e.target.value } })} className={field} /></div>
              </div>)}
            </div>
            <label className="flex min-h-11 items-center justify-between gap-4 text-sm"><span>The contract asks for every sale with each check</span><Switch checked={list} onCheckedChange={setList} /></label>
          </div>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy || reading || !name.trim()}>{busy ? <><Spinner /> Saving…</> : "Save"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Body({ c, accountId, v, onDone }: { c: Contract; accountId: string; v: VenueData; onDone: () => void }) {
  const [deal, setDeal] = useState(false)
  const [details, setDetails] = useState(false)
  const t = today()
  const deals = dealsOn(c, t), history = dealHistory(c), first = firstOpenMonth(c)
  const agreements = c.files.filter((f) => f.kind === "contract"), sent = c.files.filter((f) => f.kind !== "contract")
  const others = c.account_ids.filter((x) => x !== accountId).length
  const drafts = openMonths(c), locked = c.statements.filter((s) => s.status === "locked").sort((a, b) => b.period_end.localeCompare(a.period_end))
  const dismiss = async (i: number) => {
    const was = c.flags
    try {
      await saveContract(c.id, { flags: was.filter((_, k) => k !== i) }); onDone()
      toast.success("Dismissed", { action: { label: "Undo", onClick: () => saveContract(c.id, { flags: was }).then(onDone).catch(() => toast.error("Couldn't undo")) } })
    } catch (e) { toast.error("Couldn't save", { description: errText(e) }) }
  }
  const drop = async (ids: string[]) => { try { await removeDeal(ids); toast.success("Change removed"); onDone() } catch (e) { toast.error("Couldn't remove", { description: errText(e) }) } }
  return (
    <>
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3"><div><CardTitle>Contract</CardTitle>{others > 0 && <p className="text-sm text-muted-foreground">Shared by {c.machines.map((m) => siteLabel(c, m)).join(" and ")}, with one statement for {c.machines.length === 2 ? "both" : "all"}.</p>}</div>
          <Button variant="outline" onClick={() => setDetails(true)}><Pencil /> Edit terms</Button></CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">{agreements.map((f) => <FileRow key={f.id} f={f} onDone={onDone} />)}{!agreements.length && <p className="text-sm text-muted-foreground">No contract file yet.</p>}
            <AddFiles contracts={v.contracts} home={c.id} title="Drop files for this account here" onDone={onDone} /></div>
          <div className="rounded-lg border border-primary/50 bg-[#262013] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-60"><p className="text-sm font-semibold text-primary">The deal</p>{deals.map((x) => <p key={x.text} className="mt-0.5 font-heading text-2xl font-bold leading-tight">{deals.length > 1 && `${x.machines.join(", ")}: `}{x.text}</p>)}</div>
              <Button size="sm" variant="outline" onClick={() => setDeal(true)}>Change commission</Button>
            </div>
            {c.deal_note && <p className="mt-2 max-w-prose whitespace-pre-line text-sm text-[#d8d1bf]">{c.deal_note}</p>}
            {history.length > 0 && <ul className="mt-3 space-y-1.5 border-t border-primary/30 pt-3 text-sm">{history.map((h) => (
              <li key={h.ids.join()} className="flex items-start justify-between gap-3"><span><b>From {monthLabel(h.starts_on)}{h.machines.length < c.machines.length && `, ${h.machines.join(", ")}`}:</b> {h.text}{h.note && <span className="text-muted-foreground"> · {h.note}</span>}</span>
                {h.starts_on >= first && <button type="button" className="shrink-0 text-xs font-semibold text-primary underline underline-offset-[3px]" onClick={() => drop(h.ids)}>Remove</button>}</li>))}</ul>}
          </div>
          {c.flags.length > 0 && <div><h3 className="text-lg">Needs your eye</h3><ul className="mt-1 divide-y">{c.flags.map((f, i) => (
            <li key={f.t} className="flex gap-3 py-3 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" /><p className="min-w-0 max-w-prose flex-1"><b>{f.t}</b> <span className="text-[#cfc7b3]">{f.b}</span></p><Button variant="ghost" size="icon-sm" aria-label={`Dismiss: ${f.t}`} onClick={() => dismiss(i)}><X /></Button></li>))}</ul></div>}
          {c.key_terms.length > 0 && <div><h3 className="text-lg">Key terms</h3><dl className="mt-1 grid gap-x-8 sm:grid-cols-2">{c.key_terms.map((x) => <div key={x.k} className="border-t py-2.5 text-sm"><dt className="text-muted-foreground">{x.k}</dt><dd className="font-medium">{x.v}</dd></div>)}</dl></div>}
        </CardContent>
      </Card>
      {(drafts.length > 0 || locked.length > 0 || sent.length > 0) && <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3"><CardTitle>Statements</CardTitle><TextLink to="/accounts/statements">All statements</TextLink></CardHeader>
        <CardContent className="space-y-5">
          {(drafts.length > 0 || locked.length > 0) && <div className="divide-y">
            {[...drafts].reverse().map((m) => <div key={m} className="flex items-center gap-3 py-2.5 text-sm first:pt-0"><div className="flex-1"><p className="font-semibold">{monthLabel(m)}</p><p className="text-xs text-warning">{isOpenMonth(m) ? `Month ends ${shortDate(monthEnd(m))}` : "Ready to check and lock"}</p></div><Button asChild size="sm" variant={isOpenMonth(m) ? "outline" : "default"}><Link to={p(`/accounts/statements/${c.id}/${m.slice(0, 7)}`)}>{isOpenMonth(m) ? "Preview" : "Check"}</Link></Button></div>)}
            {locked.map((s) => { const k = paidBy(s, v.checks); return <div key={s.id} className="flex items-center gap-3 py-2.5 text-sm first:pt-0"><div className="min-w-0 flex-1"><p className="font-semibold">{dayRange(s.period_start, s.period_end)}, {s.period_end.slice(0, 4)}</p><p className={cn("text-xs", k ? "text-success" : "text-warning")}>{k ? `${k.number ? `Check ${k.number}` : "Check"} cleared ${shortDate(k.posted_on)}` : "Check not cleared"}</p></div><b>{usd(s.amount ?? 0)}</b>{s.source === "ops" && <Button asChild size="sm" variant="outline"><Link to={p(`/accounts/statements/${c.id}/${s.period_end.slice(0, 7)}`)}>Open</Link></Button>}</div> })}
          </div>}
          {sent.length > 0 && <div className="space-y-2"><p className="text-sm text-muted-foreground">Files you've sent them</p>{sent.map((f) => <FileRow key={f.id} f={f} onDone={onDone} />)}</div>}
        </CardContent>
      </Card>}
      {deal && <DealDialog c={c} onClose={() => setDeal(false)} onSaved={onDone} />}
      {details && <DetailsDialog c={c} onClose={() => setDetails(false)} onSaved={onDone} />}
    </>
  )
}

/** The contract, its terms and its statements, on an account's page. */
export function ContractSection({ accountId, accountName, onChange }: { accountId: string; accountName: string; onChange: () => void }) {
  const v = useData(loadVenue)
  const [busy, setBusy] = useState(false)
  const c = v.data?.contracts.find((x) => x.account_ids.includes(accountId))
  const done = () => { void v.reload(); onChange() }
  if (v.error) return <LoadError message={v.error} retry={v.reload} />
  if (!v.data) return <Skeleton className="shimmer h-64 rounded-xl" />
  if (v.data.missingSql) return null
  if (c) return <Body c={c} accountId={accountId} v={v.data} onDone={done} />
  const make = async () => { setBusy(true); try { await addContract(accountId, accountName); done() } catch (e) { toast.error("Couldn't add it", { description: errText(e) }) } finally { setBusy(false) } }
  return <Card><CardHeader><CardTitle>Contract</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-muted-foreground">Nothing on file for this account.</p><Button variant="outline" disabled={busy} onClick={make}>{busy ? <Spinner /> : <Plus />} Set up a contract</Button></CardContent></Card>
}
