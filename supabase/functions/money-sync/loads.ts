// Works out what was loaded into, or taken out of, a nicotine machine between two VTM reads:
//   net = stock now - stock at the last read + units sold in between
// Above 0 was loaded from storage, below 0 was taken out unsold.
export type LastRow = { machine_no: string; product_key: string; product_name: string; at: string; stock: number };
export type LogRow = LastRow & { prev_at: string; sold: number; net: number };
export const FIRST = "1970-01-01T00:00:00+00:00";
/** VTM names get respelled ("6MG" and "6 MG"): compare letters and digits only. */
export const productKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function stockChanges(machine_no: string, now: Map<string, { name: string; stock: number }>, last: LastRow[], sold: Map<string, number>, at: string): LogRow[] {
  const before = new Map(last.map((r) => [r.product_key, r]));
  const out: LogRow[] = [];
  for (const key of new Set([...now.keys(), ...before.keys()])) {
    const b = before.get(key), n = now.get(key);
    const stock = n?.stock ?? 0, s = sold.get(key) ?? 0;
    // A machine's very first read is only a starting point: nothing was loaded.
    const net = last.length ? stock - (b?.stock ?? 0) + s : 0;
    if (b && stock === b.stock && net === 0) continue;
    if (!n && !b) continue;
    out.push({ machine_no, product_key: key, product_name: n?.name ?? b!.product_name, prev_at: b?.at ?? FIRST, at, stock, sold: last.length ? s : 0, net });
  }
  return out;
}
