// Every dropdown lists its choices A to Z (Jordan, 2027-01-01). Dates and weekdays keep calendar order.
const A_Z = new Intl.Collator("en", { numeric: true, sensitivity: "base" })
export const byName = (a: string, b: string) => A_Z.compare(a, b)

const FIRST = new Set(["", "all", "both", "everyone", "me"])
/** A to Z, with the "All" or "Pick one" choice still on top. */
export const aToZ = <T,>(list: readonly T[], value: (x: T) => string, name: (x: T) => string): T[] =>
  [...list.filter((x) => FIRST.has(value(x))), ...list.filter((x) => !FIRST.has(value(x))).sort((a, b) => byName(name(a), name(b)))]
