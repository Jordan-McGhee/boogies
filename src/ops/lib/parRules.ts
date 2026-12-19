// Default par = a full slot, from Jordan's slot counts (2026-12-19). Changing a number in the
// app saves an override in ops_par_levels; these rules are the starting point for everything else.

/** Per-lane capacity by product name. First match wins. */
const RULES: [RegExp, number][] = [
  [/chomps/i, 8],
  [/famous amos|honey bun|trail mix|welch|lunchable|sargent/i, 12],
  [/big texas/i, 10],
  [/lays|doritos|cheetos|vickie|cheez-?it|funyuns|otis|muffin|chow mein|oh snap|pickle/i, 8],
  [/8\.4|japanese redbull|red bull energy drink/i, 7],
  [/takis/i, 7],
  [/gatorade|20 ?oz|20 ?fl/i, 5],
  [/coca cola|coke|sprite|dr pepper|mountain dew|topo chico|ramen|hot & spicy|celsius|monster|red bull|deer park|smartwater|pellegrino|starbucks|duchess|donut|little bites|gold peak|tropicana/i, 6],
]
const CANDY = /m&m|kit kat|snickers|twix|reese|hershey|crunch|skittles|sour patch/i

/** Products that fill more than one lane, by machine name. */
const LANES: { machine: RegExp; product: RegExp; lanes: number }[] = [
  { machine: /^MTI B[35]$/i, product: /^coca cola/i, lanes: 6 },
  { machine: /suite 210|mini/i, product: /^coca cola/i, lanes: 5 },
  { machine: /facet/i, product: /^coca cola/i, lanes: 2 },
  { machine: /facet/i, product: /^sprite/i, lanes: 2 },
  { machine: /facet/i, product: /^diet coke/i, lanes: 2 },
]

const isFacet = (machine: string) => /facet/i.test(machine)

export type DefaultPar = { par: number; lanes: number; guess: boolean }

export function defaultPar(machine: string, product: string): DefaultPar {
  const lanes = LANES.find((l) => l.machine.test(machine) && l.product.test(product))?.lanes ?? 1
  if (/oreo/i.test(product)) return { par: isFacet(machine) ? 10 : 6, lanes, guess: false }
  const rule = RULES.find(([re]) => re.test(product))
  if (rule) return { par: rule[1] * lanes, lanes, guess: false }
  // Candy is 6-8 at MTI and 10-12 at FACET; anything unknown gets the candy number, marked as a guess.
  return { par: (isFacet(machine) ? 10 : 7) * lanes, lanes, guess: !CANDY.test(product) }
}
