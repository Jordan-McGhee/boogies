// Turning phone alerts on, for the signed-in owner only.
//   { "mode": "key" }                     the public key a phone needs to turn alerts on
//   { "mode": "test", "endpoint": "…" }   sends one test alert to that device of the caller
// The alerts themselves are sent by ops-alerts, request-alerts and money-sync through _shared/push.ts.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { push, pushKeys } from "../_shared/push.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: role } = await asUser.rpc("ops_role");
  if (role !== "owner") return json({ error: "Only the owner can use phone alerts." }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.mode === "key") return json({ key: (await pushKeys(db)).public_key });
    if (body.mode === "test") {
      // Read as the caller, so only their own device can be named.
      const { data } = await asUser.from("ops_push_devices").select("endpoint").eq("endpoint", String(body.endpoint ?? "")).maybeSingle();
      if (!data) return json({ error: "Alerts aren't on for this device." }, 404);
      const sent = await push(db, () => ({ title: "Phone alerts are working", body: "This is a test from Boogie's Ops.", link: "/alerts", tag: "test" }), data.endpoint);
      return sent ? json({ ok: true }) : json({ error: "The alert couldn't be sent. Turn alerts off and on again." }, 502);
    }
    return json({ error: "Unknown mode" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Phone alerts aren't set up yet." }, 500);
  }
});
