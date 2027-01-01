// Sends phone alerts to every device the owner turned them on for.
// An alert problem is logged and never thrown: emails and trips must go through without it.
// No dollar amounts in a title or body: they show on the Lock Screen. The sales total is the one
// exception, because the owner asked for it.
import webpush from "npm:web-push@3.6.7";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";

export type Kind = "refund" | "problem" | "trip" | "low" | "edit" | "exp" | "todo" | "bill" | "prod" | "sales";
/** link is a path in ops, such as /requests. A newer alert with the same tag replaces the older one. */
export type Alert = { title: string; body: string; link: string; tag?: string };

export async function pushKeys(db: SupabaseClient): Promise<{ public_key: string; private_key: string }> {
  const read = () => db.from("ops_push_keys").select("public_key, private_key").maybeSingle();
  const first = await read();
  if (first.error) throw first.error;
  if (first.data) return first.data;
  const k = webpush.generateVAPIDKeys();
  // If two calls race, the first row wins and both use it.
  const { error } = await db.from("ops_push_keys").upsert({ id: true, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw error;
  const again = await read();
  if (again.error || !again.data) throw again.error ?? new Error("no push key");
  return again.data;
}

/**
 * `make` gets a test for which kinds a device wants and returns its alert, or null for none.
 * Returns how many devices accepted it.
 */
export async function push(db: SupabaseClient, make: (wants: (kind: Kind) => boolean) => Alert | null, only?: string): Promise<number> {
  try {
    let q = db.from("ops_push_devices").select("endpoint, p256dh, auth, off_kinds, ops_members!inner(role, active)")
      .eq("ops_members.role", "owner").eq("ops_members.active", true);
    if (only) q = q.eq("endpoint", only);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) return 0;
    const keys = await pushKeys(db);
    const sent = await Promise.all(data.map(async (d) => {
      const alert = make((kind) => !d.off_kinds.includes(kind));
      if (!alert) return 0;
      try {
        const r = webpush.generateRequestDetails(
          { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
          JSON.stringify({ ...alert, title: alert.title.slice(0, 120), body: alert.body.slice(0, 240) }),
          { vapidDetails: { subject: "https://ops.boogies-atl.com", publicKey: keys.public_key, privateKey: keys.private_key }, TTL: 86400, urgency: "high" },
        );
        const res = await fetch(r.endpoint, { method: "POST", headers: r.headers as Record<string, string>, body: r.body as BodyInit, signal: AbortSignal.timeout(5000) });
        // 404 and 410: alerts were turned off or the app was deleted from that phone.
        if (res.status === 404 || res.status === 410) await db.from("ops_push_devices").delete().eq("endpoint", d.endpoint);
        else if (!res.ok) console.error("push failed", res.status, await res.text());
        return res.ok ? 1 : 0;
      } catch (e) { console.error("push failed", e); return 0; }
    }));
    return sent.reduce((a: number, b: number) => a + b, 0);
  } catch (e) {
    console.error("push skipped", e);
    return 0;
  }
}

/** "A", "A and B", "A, B and 2 more" */
export function some(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}
