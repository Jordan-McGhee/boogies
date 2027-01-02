// What to do with a card file once it has been read: which lines are new, which are already in the
// ledger, which pending charge has now posted, and which balance and bill it changes.
// Plain math with no database or AI in it, so it can be tested on its own. The app uses cardBillFor too.

export type Line = { date: string; description: string; amount: number; category_id: string | null; pending?: boolean; already?: boolean };
export type Read = {
  /** "screen" is a screenshot taken any day, "statement" is the issuer's monthly document. */
  kind: "screen" | "statement"; file_name: string | null; added_on: string
  as_of: string | null; period_end: string | null; balance: number | null; statement_balance: number | null
  payment_due: string | null; minimum_due: number | null; lines: Line[]
};
export type Have = { id: string; posted_on: string; description: string; amount: number; pending: boolean; category_id: string | null };
export type Acct = { id: string; name: string; kind: string; ends_on: string | null };
export type BillRow = { id: string; name: string; kind: string; amount: number | null; next_due: string; repeat: string; active: boolean };
export type Rcpt = { id: string; total: number | null; receipt_date: string | null; category_id: string | null; status: string };
export type Update = {
  kind: "line" | "balance" | "bill" | "ask"; title: string; note: string; before: string | null; after: string | null; amount: number | null
  /** Ops isn't sure, so it goes on top of the list. */
  needs: boolean; bill_id?: string | null; line?: number; txn_id?: string
};
export type Insert = { posted_on: string; description: string; amount: number; category_id: string | null; personal: boolean; pending: boolean; receipt_id: string | null; line: number };
export type Plan = {
  as_of: string; lines: Line[]; inserts: Insert[]; posted: { id: string; patch: { posted_on: string; description: string; amount: number; pending: false; category_id?: string } }[]
  balance: { as_of: string; balance: number } | null; bill: { id: string; next_due: string; amount: number } | null
  updates: Update[]; skipped: number; gap: number | null
};

const DAY = 864e5;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);
const cents = (v: number) => Math.round(v * 100) / 100;
export const usd = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** "amex | 12.26.png" is Dec 26, in the newest year that isn't ahead of the day it was added. */
export function dayInName(name: string | null, added: string): string | null {
  const m = /(?:^|[^\d])(\d{1,2})[.\-_/](\d{1,2})(?:[.\-_/](\d{4}|\d{2}))?(?!\d)/.exec((name ?? "").replace(/\.[a-z0-9]{2,5}$/i, ""));
  if (!m) return null;
  const mm = Number(m[1]), dd = Number(m[2]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const at = (y: number) => `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  const y0 = Number(added.slice(0, 4));
  const out = m[3] ? at(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : at(y0) <= added ? at(y0) : at(y0 - 1);
  // "1.27" added Jan 15 is January 2027, not Jan 27 last year. A name that old isn't worth trusting.
  return isDay(out) && out <= added && days(out, added) <= 120 ? out : null;
}

/** The day the numbers are from: the date in the image, then the file name, then the day it was added. */
export function asOf(r: Pick<Read, "kind" | "as_of" | "period_end" | "file_name" | "added_on" | "lines">): string {
  const ok = (d: string | null) => (isDay(d) && d <= r.added_on ? d : null);
  const found = (r.kind === "statement" ? ok(r.period_end) : null) ?? ok(r.as_of) ?? ok(dayInName(r.file_name, r.added_on)) ?? r.added_on;
  // It can't be from before the newest line on it.
  const newest = r.lines.map((l) => l.date).filter((d) => isDay(d) && d <= r.added_on).sort().pop();
  return newest && newest > found ? newest : found;
}

const GENERIC = new Set(["card", "personal", "in", "full", "statement", "minimum", "autopay", "pay", "payment", "the"]);
const words = (x: string) => x.toLowerCase().replace(/[():]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !GENERIC.has(w));

/** The card's recurring statement bill (named after the card), if there is one. */
export function cardBillFor<B extends Pick<BillRow, "name" | "kind" | "repeat" | "next_due" | "active">>(a: { id: string; name: string }, bills: B[], accounts: { id: string; name: string }[] = []): B | null {
  const mine = new Set(words(a.name));
  // Words that name a different card (like "shield") count against a bill.
  const others = new Set(accounts.filter((x) => x.id !== a.id).flatMap((x) => words(x.name)).filter((w) => !mine.has(w)));
  const scored = bills.filter((b) => b.active && b.kind === "card" && b.repeat !== "none").map((b) => {
    const bw = words(b.name);
    return { b, score: bw.filter((w) => mine.has(w)).length - bw.filter((w) => others.has(w)).length };
  }).filter((x) => x.score > 0).sort((x, y) => y.score - x.score || x.b.next_due.localeCompare(y.b.next_due));
  return scored[0]?.b ?? null;
}

const key = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !/^\d+$/.test(w)));
const alike = (a: string, b: string) => { const k = key(b); return [...key(a)].some((w) => k.has(w)); };

export function planFiling(x: {
  read: Read; account: Acct; accounts: Acct[]; bills: BillRow[]; paid: { bill_id: string; due_on: string }[]
  have: Have[]; balances: { as_of: string; balance: number; source: string }[]; receipts: Rcpt[]; closed: string[]; labels: Record<string, string>
}): Plan {
  const { read, account } = x;
  const as_of = asOf(read);
  const updates: Update[] = [];
  const inserts: Insert[] = [];
  const posted: Plan["posted"] = [];
  const pool = [...x.have];
  const take = (test: (h: Have) => boolean, l: Line) => {
    const hit = pool.filter(test).sort((a, b) => Math.abs(days(a.posted_on, l.date)) - Math.abs(days(b.posted_on, l.date)))[0];
    if (hit) pool.splice(pool.indexOf(hit), 1);
    return hit ?? null;
  };
  const freeReceipts = x.receipts.filter((r) => r.total && r.receipt_date);
  const receiptFor = (date: string, amount: number) => {
    const hit = freeReceipts.filter((r) => Math.abs(r.total! + amount) <= 0.01 && days(r.receipt_date!, date) >= -2 && days(r.receipt_date!, date) <= 6)
      .sort((a, b) => Math.abs(days(a.receipt_date!, date)) - Math.abs(days(b.receipt_date!, date)))[0];
    if (hit) freeReceipts.splice(freeReceipts.indexOf(hit), 1);
    return hit ?? null;
  };

  const usable = read.lines.map((l) => ({ ...l, amount: cents(Number(l.amount)), description: String(l.description ?? "").replace(/\s+/g, " ").trim() || "Card line" }));
  const ok = (l: Line) => isDay(l.date) && Number.isFinite(l.amount) && l.amount !== 0;
  // Same-day matches are settled first, so two equal charges a day apart can't swap places.
  const match = new Map<number, Have>();
  for (const pass of [0, 2]) usable.forEach((l, i) => {
    if (!ok(l) || match.has(i)) return;
    const hit = take((h) => h.amount === l.amount && Math.abs(days(h.posted_on, l.date)) <= pass && (pass === 0 || alike(h.description, l.description)), l);
    if (hit) match.set(i, hit);
  });

  const label = (c: string | null) => (c ? x.labels[c] ?? c : null);
  const lines: Line[] = usable.map((l, i) => {
    if (!ok(l)) return { ...l, already: true };
    const same = match.get(i);
    if (same && !(same.pending && !l.pending)) return { ...l, already: true };
    // A pending charge that has posted. Tips and fuel holds change the amount a little.
    const was = same ?? (l.pending ? null : take((h) => h.pending && days(h.posted_on, l.date) >= -1 && days(h.posted_on, l.date) <= 10 && Math.sign(h.amount) === Math.sign(l.amount)
      && alike(h.description, l.description) && Math.abs(h.amount - l.amount) <= Math.abs(h.amount) * 0.3, l));
    if (was) {
      posted.push({ id: was.id, patch: { posted_on: l.date, description: l.description.slice(0, 300), amount: l.amount, pending: false, ...(was.category_id || !l.category_id ? {} : { category_id: l.category_id }) } });
      if (was.amount !== l.amount) updates.push({ kind: "line", title: `${l.description}, ${day(l.date)}`, note: "The pending charge posted for a different amount", before: usd(was.amount), after: usd(l.amount), amount: l.amount, needs: false, txn_id: was.id });
      return { ...l, already: true };
    }
    if (x.closed.includes(`${l.date.slice(0, 7)}-01`)) {
      updates.push({ kind: "ask", title: `${l.description}, ${day(l.date)}`, note: "That month is closed, so this line wasn't added. Reopen the month and drop the file again if it belongs there.", before: null, after: null, amount: l.amount, needs: true });
      return { ...l, already: true };
    }
    const r = l.amount < 0 ? receiptFor(l.date, l.amount) : null;
    const category_id = (r && ["done", "personal"].includes(r.status) ? r.category_id : null) ?? l.category_id ?? r?.category_id ?? null;
    // Same amount within a few days under another name: could be the same charge, so ask.
    const twin = pool.find((h) => h.amount === l.amount && Math.abs(days(h.posted_on, l.date)) <= 2);
    inserts.push({ posted_on: l.date, description: l.description.slice(0, 300), amount: l.amount, category_id, personal: category_id === "owner_draw", pending: !!l.pending, receipt_id: r?.id ?? null, line: i });
    updates.push({
      kind: "line", title: `${l.description}, ${day(l.date)}`, before: null, after: null, amount: l.amount, line: i, needs: !category_id || !!twin,
      note: [twin ? `Could be the same as ${twin.description}, ${day(twin.posted_on)}` : category_id ? label(category_id) : "What was this for?", l.pending ? "Still pending" : null, r ? "Receipt matched" : l.amount <= -25 && !["card_payment", "transfer", "owner_draw"].includes(category_id ?? "") ? "No receipt" : null].filter(Boolean).join(". "),
    });
    return { ...l, category_id };
  });

  // Balance: never over a newer one.
  const known = [...x.balances].sort((a, b) => b.as_of.localeCompare(a.as_of));
  const newest = known[0] ?? null;
  const bal = read.balance ?? (read.kind === "statement" ? read.statement_balance : null);
  const older = !!newest && newest.as_of > as_of;
  const balance = bal !== null && !(older && known.some((b) => b.as_of === as_of)) ? { as_of, balance: cents(bal) } : null;
  let gap: number | null = null;
  if (bal !== null && !older) {
    const fresh = inserts.filter((i) => !i.pending).sort((a, b) => b.posted_on.localeCompare(a.posted_on));
    let note = `From ${read.kind === "statement" ? "the statement" : "the screenshot"}, ${day(as_of)}`;
    if (newest && days(newest.as_of, as_of) <= 62) {
      // Last balance plus the newest lines should land on this one. Lines from before the last balance were already in it.
      const since = [...inserts, ...posted.map((q) => q.patch), ...x.have.filter((h) => !posted.some((q) => q.id === h.id))].filter((i) => !i.pending && i.posted_on > newest.as_of && i.posted_on <= as_of);
      const want = cents(newest.balance - since.reduce((s, i) => s + i.amount, 0));
      let run = newest.balance, adds = Math.abs(want - bal) < 0.01 || Math.abs(run - bal) < 0.01;
      for (const l of [...fresh, ...inserts.filter((i) => i.pending)]) { if (adds) break; run = cents(run - l.amount); adds = Math.abs(run - bal) < 0.01; }
      if (adds) note += Math.abs(newest.balance - bal) < 0.01 ? "" : ". Adds up with the lines";
      else {
        gap = cents(bal - want);
        updates.push({ kind: "ask", title: `${account.name} is off by ${usd(Math.abs(gap))}`, needs: true, before: null, after: null, amount: null,
          note: `${usd(newest.balance)} on ${day(newest.as_of)} plus the lines since then makes ${usd(want)}, but the file shows ${usd(bal)}. Drop a screenshot that scrolls back to ${day(newest.as_of)}.` });
      }
    }
    if (!newest || Math.abs(newest.balance - bal) >= 0.01) updates.push({ kind: "balance", title: "Balance", note, before: newest ? usd(newest.balance) : null, after: usd(bal), amount: cents(bal), needs: false });
  }

  // The card's bill: the minimum on a 0% card, the whole statement on one paid in full.
  let bill: Plan["bill"] = null;
  const b = cardBillFor(account, x.bills, x.accounts);
  if (isDay(read.payment_due)) {
    const due = read.payment_due;
    const promo = !!(account.ends_on && account.ends_on > as_of);
    const owed = promo ? read.minimum_due : read.statement_balance ?? (read.kind === "statement" ? read.balance : null);
    if (!b) updates.push({ kind: "ask", title: `${account.name} is due ${day(due)}`, note: "There's no bill for this card yet. Add it on Bills & debt so the plan counts it.", before: null, after: null, amount: owed, needs: true });
    else {
      const done = x.paid.some((p) => p.bill_id === b.id && Math.abs(days(p.due_on, due)) <= 10);
      const stale = older && days(due, b.next_due) > 10;
      if (!done && !stale) {
        const amount = owed === null ? b.amount : Math.max(0, cents(owed));
        const moves = due !== b.next_due, changes = amount !== null && Math.abs(amount - (b.amount ?? -1)) >= 0.01;
        if (moves || changes) {
          if (amount !== null) bill = { id: b.id, next_due: due, amount };
          updates.push({ kind: "bill", title: promo ? "Minimum payment" : "Payment due", bill_id: b.id, amount, needs: amount === null,
            note: moves ? `Due date moves from ${day(b.next_due)} to ${day(due)}` : `Due ${day(due)}`,
            before: changes ? usd(b.amount ?? 0) : day(b.next_due), after: changes ? usd(amount!) : day(due) });
        }
      }
    }
  }
  if (bal === null && !isDay(read.payment_due)) updates.push({ kind: "ask", title: `${account.name} balance and due date`, needs: true, before: null, after: null, amount: null,
    note: `The file shows ${lines.length === 1 ? "one line" : `${lines.length} lines`}, but no balance or due date` });

  return { as_of, lines, inserts, posted, balance, bill, updates, skipped: lines.length - inserts.length, gap };
}
