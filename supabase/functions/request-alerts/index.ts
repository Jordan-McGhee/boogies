// Emails Jordan about new customer requests.
//
//   { "mode": "urgent" }  refunds, overcharges and broken machines, sent one by one.
//                         Called by a database trigger right after each insert.
//   { "mode": "digest" }  every unsent product request in one email, plus any
//                         urgent request a failed trigger call left behind.
//                         Called by pg_cron each evening.
//
// The function only ever sends rows whose notified_at is still empty and stamps
// them afterwards, so calling it again never sends twice. That makes it safe to
// leave callable without a key: an outside call can only send an alert that was
// due anyway, and the digest only goes out in its evening window.
//
// Secrets: RESEND_API_KEY (sending-only key). Optional: ALERT_TO, ALERT_FROM.

import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { push } from "../_shared/push.ts";

type Kind = "product" | "issue" | "refund" | "overcharge";

interface RequestRow {
    id: string;
    created_at: string;
    kind: Kind;
    category: string | null;
    product: string | null;
    issue: string | null;
    reason: string | null;
    details: string | null;
    order_date: string | null;
    order_time: string | null;
    amount_cents: number | null;
    card_last4: string | null;
    email: string | null;
    machines: { venue: string; code: string } | null;
}

const ALERT_TO = Deno.env.get("ALERT_TO") ?? "jordan@boogies-atl.com";
const ALERT_FROM = Deno.env.get("ALERT_FROM") ?? "Boogie's Requests <requests@mail.boogies-atl.com>";
const TZ = "America/New_York";
// pg_cron fires at 02:00 UTC: 9 PM Eastern, or 10 PM during daylight saving time.
const DIGEST_HOURS = new Set([21, 22]);

function easternHour(): number {
    return Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }));
}

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
});

const SELECT =
    "id, created_at, kind, category, product, issue, reason, details, order_date, order_time, amount_cents, card_last4, email, machines(venue, code)";

const LABEL: Record<Kind, string> = {
    product: "Product request",
    issue: "Machine problem",
    refund: "REFUND",
    overcharge: "OVERCHARGE REVIEW",
};

function esc(s: unknown): string {
    return String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function when(iso: string): string {
    return new Date(iso).toLocaleString("en-US", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" });
}

function where(r: RequestRow): string {
    return r.machines ? `${r.machines.venue} (${r.machines.code})` : "Unknown machine";
}

function rows(pairs: [string, unknown][]): string {
    return pairs
        .filter(([, v]) => v !== null && v !== undefined && v !== "")
        .map(
            ([k, v]) =>
                `<tr><td style="padding:4px 12px 4px 0;color:#6b5a85;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:4px 0;color:#1f0b36">${esc(v)}</td></tr>`,
        )
        .join("");
}

function urgentEmail(r: RequestRow) {
    const money = r.amount_cents != null ? `$${(r.amount_cents / 100).toFixed(2)}` : null;
    const subject =
        r.kind === "issue"
            ? `Machine problem: ${r.issue} at ${where(r)}`
            : `${LABEL[r.kind]}: ${money ?? ""} at ${where(r)}`.replace("  ", " ");
    const table = rows([
        ["Machine", where(r)],
        ["Submitted", when(r.created_at)],
        ["Problem", r.issue],
        ["What happened", r.reason],
        ["Order date", r.order_date],
        ["Order time", r.order_time?.slice(0, 5)],
        ["Amount", money],
        ["Card last 4", r.card_last4],
        ["Customer email", r.email],
        ["Details", r.details],
    ]);
    const html = `<div style="font-family:system-ui,sans-serif;font-size:15px">
<h2 style="margin:0 0 12px;color:#3e1e65">${esc(LABEL[r.kind])}</h2>
<table style="border-collapse:collapse">${table}</table>
${r.email ? `<p style="margin-top:16px;color:#6b5a85">Reply to this email to answer the customer.</p>` : ""}
</div>`;
    return { subject, html, replyTo: r.email ?? undefined };
}

function digestEmail(list: RequestRow[]) {
    const byMachine = new Map<string, RequestRow[]>();
    for (const r of list) {
        const k = where(r);
        byMachine.set(k, [...(byMachine.get(k) ?? []), r]);
    }
    const sections = [...byMachine.entries()]
        .map(
            ([machine, items]) => `<h3 style="margin:18px 0 6px;color:#3e1e65">${esc(machine)}</h3><ul style="margin:0;padding-left:18px">${items
                .map(
                    (r) =>
                        `<li style="margin:4px 0"><b>${esc(r.product)}</b> <span style="color:#6b5a85">(${esc(r.category)}, ${esc(when(r.created_at))})</span>${r.details ? `<br><span style="color:#6b5a85">${esc(r.details)}</span>` : ""}</li>`,
                )
                .join("")}</ul>`,
        )
        .join("");
    const day = new Date().toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
    return {
        subject: `Product requests for ${day}: ${list.length} new`,
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px"><h2 style="margin:0;color:#3e1e65">${list.length} product request${list.length === 1 ? "" : "s"} today</h2>${sections}</div>`,
    };
}

async function send(
    mail: { subject: string; html: string; replyTo?: string },
    idempotencyKey: string,
): Promise<boolean> {
    const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
            from: ALERT_FROM,
            to: [ALERT_TO],
            subject: mail.subject,
            html: mail.html,
            ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
        }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        console.error("resend failed", res.status, JSON.stringify(body));
        return false;
    }
    console.log("sent", idempotencyKey, body.id);
    return true;
}

const venue = (r: RequestRow) => r.machines?.venue ?? "Unknown machine";

// Lock Screen text: no amounts, no card digits, no customer email.
function phoneAlert(r: RequestRow) {
    const link = "/requests";
    if (r.kind === "issue") return { title: "Machine problem", body: `${venue(r)}: ${(r.issue ?? "see the request").slice(0, 100)}`, link };
    if (r.kind === "overcharge") return { title: "Overcharge review", body: `${venue(r)}. Needs a look.`, link };
    return { title: "Refund request", body: `${venue(r)}.${r.email ? " The customer left an email." : ""}`, link };
}

function digestAlert(list: RequestRow[]) {
    const by = new Map<string, number>();
    for (const r of list) by.set(venue(r), (by.get(venue(r)) ?? 0) + 1);
    return {
        title: `${list.length} product request${list.length === 1 ? "" : "s"} today`,
        body: `${[...by].map(([v, n]) => `${n} at ${v}`).join(", ")}.`,
        link: "/requests",
    };
}

async function markSent(ids: string[]) {
    if (!ids.length) return;
    const { error } = await db.from("customer_requests").update({ notified_at: new Date().toISOString() }).in("id", ids);
    if (error) console.error("mark failed", error.message);
}

async function sendUrgent(): Promise<number> {
    const { data, error } = await db
        .from("customer_requests")
        .select(SELECT)
        .is("notified_at", null)
        .neq("kind", "product")
        .neq("status", "spam")
        .order("created_at")
        .limit(25);
    if (error) throw error;
    let sent = 0;
    for (const r of (data ?? []) as unknown as RequestRow[]) {
        if (await send(urgentEmail(r), `request-${r.id}`)) {
            await markSent([r.id]);
            await push(db, (wants) => wants(r.kind === "issue" ? "problem" : "refund") ? phoneAlert(r) : null);
            sent++;
        }
    }
    return sent;
}

async function sendDigest(): Promise<number> {
    const { data, error } = await db
        .from("customer_requests")
        .select(SELECT)
        .is("notified_at", null)
        .eq("kind", "product")
        .neq("status", "spam")
        .order("created_at")
        .limit(200);
    if (error) throw error;
    const list = (data ?? []) as unknown as RequestRow[];
    if (!list.length) return 0; // no requests, no email
    if (!DIGEST_HOURS.has(easternHour())) return 0;
    const ids = list.map((r) => r.id).sort().join(",");
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ids));
    const key = `digest-${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    if (await send(digestEmail(list), key)) {
        await markSent(list.map((r) => r.id));
        await push(db, (wants) => wants("prod") ? digestAlert(list) : null);
        return list.length;
    }
    return 0;
}

Deno.serve(async (req) => {
    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
    const { mode } = await req.json().catch(() => ({ mode: "" }));
    try {
        if (mode === "urgent") return Response.json({ urgent: await sendUrgent() });
        if (mode === "digest") return Response.json({ urgent: await sendUrgent(), products: await sendDigest() });
        return new Response("unknown mode", { status: 400 });
    } catch (e) {
        console.error(e);
        return new Response("error", { status: 500 });
    }
});
