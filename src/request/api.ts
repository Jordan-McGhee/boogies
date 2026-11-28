// Talks to the Supabase RPCs that back the customer request form.
// The browser never sees the machine registry: it sends a code and gets back
// that one machine's venue and vertical, or a "not found".

export type Vertical = "mini_market" | "nicotine_tobacco" | "pickleball";

export interface MachineInfo {
    code: string;
    venue: string;
    vertical: Vertical;
}

export type LookupResult =
    | { ok: true; machine: MachineInfo }
    | { ok: false; reason: "not_found" | "rate_limited" | "network" };

export type RequestKind = "product" | "issue" | "refund" | "overcharge";

export interface RequestPayload {
    category?: string;
    product?: string;
    issue?: string;
    reason?: string;
    details?: string;
    order_date?: string; // YYYY-MM-DD
    order_time?: string; // HH:MM
    amount_cents?: number;
    card_last4?: string;
    email?: string;
}

export type SubmitResult =
    | { ok: true }
    | { ok: false; reason: "not_found" | "rate_limited" | "invalid" | "network"; message?: string };

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
        throw new Error("Supabase is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).");
    }
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_KEY,
        },
        body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${fn} failed with ${res.status}`);
    return (await res.json()) as T;
}

export async function lookupMachine(code: string): Promise<LookupResult> {
    try {
        const data = await rpc<{ ok: boolean; reason?: string; venue?: string; vertical?: Vertical }>(
            "lookup_machine",
            { p_code: code },
        );
        if (data.ok && data.venue && data.vertical) {
            return { ok: true, machine: { code, venue: data.venue, vertical: data.vertical } };
        }
        return { ok: false, reason: data.reason === "rate_limited" ? "rate_limited" : "not_found" };
    } catch {
        return { ok: false, reason: "network" };
    }
}

export async function submitRequest(
    code: string,
    kind: RequestKind,
    payload: RequestPayload,
    honeypot: string,
): Promise<SubmitResult> {
    try {
        const data = await rpc<{ ok: boolean; reason?: string; message?: string }>("submit_customer_request", {
            p_code: code,
            p_kind: kind,
            p_payload: payload,
            p_honeypot: honeypot,
        });
        if (data.ok) return { ok: true };
        const reason =
            data.reason === "rate_limited" || data.reason === "not_found" || data.reason === "invalid"
                ? data.reason
                : "invalid";
        return { ok: false, reason, message: data.message };
    } catch {
        return { ok: false, reason: "network" };
    }
}
