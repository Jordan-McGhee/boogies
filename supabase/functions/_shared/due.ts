// When a bill is due next. Shared by the app and Ask Boogie, so they always move a bill to the same day.

/** Georgia sales tax is due the 20th. A due date that slid past a weekend goes back to the 20th. */
export const TAX_DAY = 20;

const two = (n: number) => String(n).padStart(2, "0");
/** Same day `months` later, or that month's last day when it's shorter (Jan 31 to Feb 28). */
function addMonthsTo(iso: string, months: number, day = Number(iso.slice(8, 10))) {
  const at = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 + months;
  const y = Math.floor(at / 12), m = at - y * 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${two(m)}-${two(Math.min(day, last))}`;
}

export function nextDue(due: string, repeat: string, kind?: string): string | null {
  if (repeat === "weekly") { const d = new Date(`${due}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); }
  const months = repeat === "monthly" ? 1 : repeat === "quarterly" ? 3 : repeat === "yearly" ? 12 : 0;
  if (!months) return null;
  return addMonthsTo(due, months, kind === "tax" && repeat === "monthly" ? TAX_DAY : undefined);
}
