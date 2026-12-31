// Sign-in for the widget connector: a small OAuth 2.1 server (authorization code + PKCE) that only Claude can use.
//
// Why not Supabase's own OAuth server: its tokens are full sign-ins, so Claude would hold a key to everything
// the owner can read and change. The tokens made here open the two read-only tools in index.ts and nothing else.
// Codes and tokens are random, and only their hashes are stored (ops_widget_access).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";

/** The only places a sign-in may be sent back to: Claude's own callback addresses. */
export const CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
export const CLIENT_ID = "claude";
const MINUTE = 60_000, DAY = 86400_000;
const LIFE = { code: 5 * MINUTE, access: 60 * MINUTE, refresh: 180 * DAY };
/** A refresh whose answer got lost on the way can be tried again this long. */
const RETRY = 2 * MINUTE;

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const sha256 = async (s: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export class OAuthError extends Error { constructor(readonly code: string, message: string) { super(message); } }

type Kind = keyof typeof LIFE;
type Row = { id: string; member_id: string; family: string; kind: Kind; expires_at: string; used_at: string | null; challenge: string | null; redirect_uri: string | null };

export function accessStore(db: SupabaseClient) {
  const table = () => db.from("ops_widget_access");
  const issue = async (kind: Kind, member_id: string, family: string, extra: Partial<Row> = {}) => {
    const secret = random();
    const { error } = await table().insert({ kind, member_id, family, hash: await sha256(secret), expires_at: new Date(Date.now() + LIFE[kind]).toISOString(), ...extra });
    if (error) throw error;
    return secret;
  };
  const find = async (kind: Kind, secret: string) => {
    const { data, error } = await table().select("id, member_id, family, kind, expires_at, used_at, challenge, redirect_uri").eq("kind", kind).eq("hash", await sha256(secret)).maybeSingle();
    if (error) throw error;
    return data as Row | null;
  };
  const isOwner = async (member_id: string) => {
    const { data, error } = await db.from("ops_members").select("id").eq("id", member_id).eq("active", true).eq("role", "owner").maybeSingle();
    if (error) throw error;
    return !!data;
  };
  const endFamily = async (family: string) => { const { error } = await table().delete().eq("family", family); if (error) throw error; };
  const tidy = async () => { const { error } = await table().delete().lt("expires_at", new Date().toISOString()); if (error) throw error; };
  const tokens = async (member_id: string, family: string) => ({
    access_token: await issue("access", member_id, family), token_type: "Bearer", expires_in: LIFE.access / 1000,
    refresh_token: await issue("refresh", member_id, family), scope: "widget",
  });

  return {
    /** The owner said yes on ops.boogies-atl.com/connect. */
    async code(member_id: string, challenge: string, redirect_uri: string) {
      await tidy();
      return issue("code", member_id, crypto.randomUUID(), { challenge, redirect_uri });
    },
    async exchange(form: URLSearchParams) {
      const code = form.get("code") ?? "", verifier = form.get("code_verifier") ?? "";
      const row = code ? await find("code", code) : null;
      if (!row || Date.parse(row.expires_at) < Date.now()) throw new OAuthError("invalid_grant", "That sign-in has expired. Connect again.");
      // Marking it used and checking it was unused happen in one step, so two requests can't both win.
      const { data: won, error } = await table().update({ used_at: new Date().toISOString() }).eq("id", row.id).is("used_at", null).select("id");
      if (error) throw error;
      if (!won?.length) { await endFamily(row.family); throw new OAuthError("invalid_grant", "That sign-in was already used."); }
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || (await sha256(verifier)) !== row.challenge) throw new OAuthError("invalid_grant", "The sign-in check failed.");
      if (form.get("redirect_uri") !== row.redirect_uri) throw new OAuthError("invalid_grant", "The return address doesn't match.");
      if (!(await isOwner(row.member_id))) throw new OAuthError("invalid_grant", "Only the owner can connect.");
      return tokens(row.member_id, row.family);
    },
    /** Each refresh token works once. One used again later means it leaked, so that whole connection ends. */
    async refresh(form: URLSearchParams) {
      const row = await find("refresh", form.get("refresh_token") ?? "");
      if (!row || Date.parse(row.expires_at) < Date.now()) throw new OAuthError("invalid_grant", "Connect again.");
      if (row.used_at && Date.now() - Date.parse(row.used_at) > RETRY) { await endFamily(row.family); throw new OAuthError("invalid_grant", "Connect again."); }
      if (!(await isOwner(row.member_id))) { await endFamily(row.family); throw new OAuthError("invalid_grant", "Only the owner can connect."); }
      if (!row.used_at) { const { error } = await table().update({ used_at: new Date().toISOString() }).eq("id", row.id).is("used_at", null); if (error) throw error; }
      await tidy();
      return tokens(row.member_id, row.family);
    },
    /** True while the token is good and its person is still an active owner. */
    async allowed(token: string) {
      const row = token ? await find("access", token) : null;
      return !!row && Date.parse(row.expires_at) > Date.now() && await isOwner(row.member_id);
    },
    async connections(member_id: string) {
      const { count, error } = await table().select("id", { count: "exact", head: true }).eq("member_id", member_id).eq("kind", "refresh").is("used_at", null).gt("expires_at", new Date().toISOString());
      if (error) throw error;
      return count ?? 0;
    },
    async disconnect(member_id: string) { const { error } = await table().delete().eq("member_id", member_id); if (error) throw error; },
  };
}
