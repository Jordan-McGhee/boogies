// The sums behind the iPhone widget. No database or network here, so they can be tested on their own.
import { defaultPar } from "./parRules.ts";

export const TZ = "America/New_York";
export type Sale = { machine_id: string; at: string; day: string; total: number; items: { key: string; name: string; qty: number }[] };
export type Place = { id: string; name: string; open: string | null };

export const dayIn = (t: Date) => t.toLocaleDateString("en-CA", { timeZone: TZ });
const hm = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Minutes since midnight in Atlanta. */
export const minuteIn = (t: Date) => { const [h, m] = hm.format(t).split(":").map(Number); return h * 60 + m; };
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (list: Sale[]) => cents(list.reduce((a, s) => a + s.total, 0));

/** First day the sums need: the start of last month, or four weeks back, whichever is earlier. */
export function firstDay(today: string) {
  const prev = `${addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`, weeks = addDays(today, -28);
  return prev < weeks ? prev : weeks;
}

/** `asOf` is when sales were last copied in: "usual" stops at the same time of day, so a late sync can't look like a slow day. */
export function salesNumbers(all: Sale[], places: Place[], asOf: Date) {
  const today = dayIn(asOf), minute = minuteIn(asOf), month = `${today.slice(0, 7)}-01`;
  const open = new Map(places.map((p) => [p.id, p.open]));
  const sales = all.filter((s) => { const o = open.get(s.machine_id); return !!o && s.day >= o && s.day <= today; });
  const on = (from: string, to: string) => sales.filter((s) => s.day >= from && s.day <= to);

  // Usual: the last 4 of this weekday, up to this time of day. A new place counts only the weeks it was open.
  let usual = 0, weeks = 0;
  for (const p of places) {
    const days = [7, 14, 21, 28].map((n) => addDays(today, -n)).filter((d) => p.open && d >= p.open);
    weeks = Math.max(weeks, days.length);
    if (days.length) usual += sum(sales.filter((s) => s.machine_id === p.id && days.includes(s.day) && minuteIn(new Date(s.at)) <= minute)) / days.length;
  }

  // Full days only: this month through yesterday against the same days of last month.
  const yesterday = addDays(today, -1), prevEnd = addDays(month, -1), prev = `${prevEnd.slice(0, 7)}-01`;
  const lastDay = `${prev.slice(0, 8)}${yesterday.slice(8)}`, before = yesterday >= month ? sum(on(prev, lastDay > prevEnd ? prevEnd : lastDay)) : 0;
  const week = on(addDays(today, -6), today), best = new Map<string, { name: string; sold: number }>();
  for (const s of week) for (const i of s.items) {
    const b = best.get(i.key) ?? { name: i.name, sold: 0 };
    b.sold += i.qty; best.set(i.key, b);
  }
  return {
    today: sum(on(today, today)),
    usual_by_now: weeks ? cents(usual) : null,
    days: Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({ day, sales: sum(on(day, day)) })),
    month: { sales: sum(on(month, today)), change_pct: before > 0 ? Math.round((sum(on(month, yesterday)) / before - 1) * 100) : null },
    places: places.map((p) => ({ name: p.name, sales: sum(week.filter((s) => s.machine_id === p.id)) })).filter((p) => p.sales > 0).sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name)),
    best: [...best.values()].sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name)).slice(0, 5),
  };
}

export type ToDo = { kind: "task" | "request" | "reminder" | "offline" | "aisles" | "dates"; title: string; note: string; path: string; now: boolean };
/** Same groups as Boogie's To Do on Home: due or overdue is now, no date or within a week is next, the rest waits. */
export function taskItems(tasks: { body: string; due_on: string | null }[], today: string): ToDo[] {
  const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  return tasks.filter((t) => !t.due_on || t.due_on <= addDays(today, 7))
    .sort((a, b) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"))
    .map((t) => ({ kind: "task", title: t.body, note: !t.due_on ? "" : t.due_on < today ? "Overdue" : t.due_on === today ? "Today" : short(t.due_on), path: "/home", now: !!t.due_on && t.due_on <= today }));
}
/** Now before next. Within each, his own tasks come first, as on Home. */
export const orderToDo = (items: ToDo[]) => [...items.filter((i) => i.now), ...items.filter((i) => !i.now)];

export type ParItem = { product_id: string | null; name: string; sold: number };
/** How full a mini market is: a full slot of everything, less what sold since the last restock. Null with nothing to count. */
export function miniPct(machine: { id: string; name: string }, items: ParItem[], overrides: Map<string, number>) {
  let par = 0, left = 0;
  for (const i of items) {
    const p = (i.product_id ? overrides.get(`${machine.id}:${i.product_id}`) : undefined) ?? defaultPar(machine.name, i.name).par;
    if (p > 0) { par += p; left += Math.max(0, Math.round(p - i.sold)); }
  }
  return par ? Math.round((left / par) * 100) : null;
}
