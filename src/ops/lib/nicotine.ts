// Nicotine by category (Jordan 2026-12-27): cigarettes and pouches by brand, but vapes as one pool,
// because wholesalers' vape flavors change and he buys whatever top sellers are in stock.
export type NicKind = "cig" | "pouch" | "vape"
export const VAPE_POOL = "pool:vapes"
export function nicKind(name: string): NicKind {
  if (name === VAPE_POOL) return "vape"
  if (/zyn|lucy|\balp\b|velo|on!|rogue|pouch/i.test(name)) return "pouch"
  if (/marlboro|camel|american spirit|newport|parliament|pall mall|winston|kool|l&m/i.test(name)) return "cig"
  return "vape"
}
