// The log form's link to Accounts (owner only): "Anything else at Park Tavern?" saves key dates and
// notes to the account with the trip attached.
import { Link } from "react-router-dom"
import { Plus, X } from "lucide-react"
import { useData } from "@/ops/lib/api"
import { listAccountNames, listEntries, type Extra } from "@/ops/lib/accounts"
import { useRole } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Input } from "@/ops/ui/input"
import { Switch } from "@/ops/ui/switch"

export function AccountExtras({ machineIds, value, onChange }: { machineIds: string[]; value: Extra[]; onChange: (v: Extra[]) => void }) {
  const owner = useRole() === "owner"
  const names = useData(async () => { if (!owner) return []; try { return await listAccountNames() } catch { return [] } }, [owner])
  const accounts = (names.data ?? []).filter((a) => a.machine_ids.some((m) => machineIds.includes(m)))
  if (!owner || !accounts.length) return null
  return (
    <>
      {accounts.map((a) => {
        const mine = value.map((x, i) => ({ x, i })).filter(({ x }) => x.account_id === a.id)
        const set = (i: number, patch: Partial<Extra>) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x)))
        return (
          <Card key={a.id} className="gap-4">
            <CardHeader><CardTitle className="text-sm">Anything else at {a.name}?</CardTitle><CardDescription>Optional. Saves to the account with this trip attached. Only you see it.</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              {mine.map(({ x, i }) => (
                <div key={i} className="rounded-lg border p-3">
                  <div className="flex items-center gap-2">
                    <Input value={x.body} maxLength={500} placeholder="Posters delivered" aria-label={`Entry for ${a.name}`} onChange={(e) => set(i, { body: e.target.value })} className="h-11 text-base" />
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}><X /></Button>
                  </div>
                  <label className="mt-2.5 flex cursor-pointer items-center gap-3">
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Mark as a key date</span><span className="block text-xs text-muted-foreground">Goes on the sales chart and reminds you to check in 4 weeks</span></span>
                    <Switch checked={x.key} onCheckedChange={(key) => set(i, { key })} aria-label="Mark as a key date" />
                  </label>
                </div>
              ))}
              <Button type="button" variant="outline" className="w-full border-dashed" onClick={() => onChange([...value, { account_id: a.id, body: "", key: false }])}><Plus /> {mine.length ? "Add another" : "Add something"}</Button>
            </CardContent>
          </Card>
        )
      })}
    </>
  )
}

/** On a trip: the account entries tied to it. */
export function TripEntries({ tripId }: { tripId: string }) {
  const owner = useRole() === "owner"
  const data = useData(async () => {
    if (!owner) return null
    try { const [e, n] = await Promise.all([listEntries(), listAccountNames()]); return { entries: e.filter((x) => x.trip_id === tripId), names: new Map(n.map((a) => [a.id, a.name])) } }
    catch { return null }
  }, [tripId, owner])
  const rows = data.data?.entries ?? []
  if (!rows.length) return null
  return (
    <Card className="gap-3">
      <CardHeader><CardTitle className="text-sm">On the account</CardTitle></CardHeader>
      <CardContent className="divide-y">
        {rows.map((e) => (
          <div key={e.id} className="py-2.5 text-sm">
            <Link to={p(`/accounts/${e.account_id}`)} className="text-[11px] font-bold uppercase tracking-wider text-primary underline underline-offset-[3px]">{data.data!.names.get(e.account_id) ?? "Account"}</Link>
            <p className="mt-0.5 whitespace-pre-line">{e.body}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
