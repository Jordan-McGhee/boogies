import { useState } from "react"
import { Search } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import type { Category, Product } from "@/ops/lib/api"
import { supabase } from "@/ops/lib/supabase"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Input } from "@/ops/ui/input"
import { Skeleton } from "@/ops/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/ops/ui/tabs"

/** Every product we know about (pulled from HaHa, plus anything added from receipts). Owner can re-sort drink/snack. */
export function ProductList({ products, onChanged }: { products: Product[] | null; onChanged: (p: Product[]) => void }) {
  const [q, setQ] = useState("")
  const [tab, setTab] = useState("all")
  const list = (products ?? [])
    .filter((p) => tab === "all" || (tab === "none" ? !p.category : p.category === tab))
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  const count = (c: string) => (products ?? []).filter((p) => (c === "none" ? !p.category : p.category === c)).length

  const setCategory = async (p: Product, c: Category) => {
    if (p.category === c) return
    const { error } = await supabase.from("ops_products").update({ category: c }).eq("id", p.id)
    if (error) { toast.error("Couldn't save", { description: error.message }); return }
    onChanged((products ?? []).map((x) => (x.id === p.id ? { ...x, category: c } : x)))
  }

  return (
    <Card className="mt-8">
      <CardHeader>
        <CardTitle>Products</CardTitle>
        <CardDescription>{products ? `${products.length} products` : "Loading"} from HaHa and your receipts. Drinks and snacks decide where items show on the pack list.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className="h-10 pl-9" /></div>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="all" className="text-[11px] font-bold">All</TabsTrigger>
              <TabsTrigger value="drink" className="text-[11px] font-bold">Drinks {count("drink")}</TabsTrigger>
              <TabsTrigger value="snack" className="text-[11px] font-bold">Snacks {count("snack")}</TabsTrigger>
              {count("none") > 0 && <TabsTrigger value="none" className="text-[11px] font-bold">Unsorted {count("none")}</TabsTrigger>}
            </TabsList>
          </Tabs>
        </div>
        {!products && <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-10" />)}</div>}
        <div className="max-h-[28rem] divide-y overflow-y-auto rounded-xl border">
          {list.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="flex-1">{p.name}</span>
              <div className="flex shrink-0 overflow-hidden rounded-full border" role="group" aria-label={`Category for ${p.name}`}>
                {(["drink", "snack"] as const).map((c) => (
                  <button key={c} type="button" aria-pressed={p.category === c} onClick={() => setCategory(p, c)}
                    className={cn("px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider", p.category === c ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{c}</button>
                ))}
              </div>
            </div>
          ))}
          {products && !list.length && <p className="p-6 text-center text-sm text-muted-foreground">No products match.</p>}
        </div>
      </CardContent>
    </Card>
  )
}
