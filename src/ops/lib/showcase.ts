// Showcase mode: the owner can show the app to people without showing the business.
// While it's on, no page asks Supabase for anything: every read, save, file and AI call is answered
// from made-up rows in showcaseData.ts (loaded only then). There is no list of fields to hide, so a
// new page or column can't leak. Only sign-in calls still reach Supabase. Saves live until a reload.
const KEY = "boogies-ops-showcase"

/** Read once per load. Switching reloads the page, so nothing already fetched stays in memory. */
export const showcase = { on: localStorage.getItem(KEY) === "on" }

export function setShowcase(on: boolean) {
  if (on) localStorage.setItem(KEY, "on"); else localStorage.removeItem(KEY)
  // "View as" remembers a teammate's name, which must not cross over.
  sessionStorage.removeItem("boogies-ops-view-as")
  window.location.reload()
}
/** Signing out ends it. */
export const clearShowcase = () => localStorage.removeItem(KEY)

export async function showcaseFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const { answer } = await import("@/ops/lib/showcaseData")
  return answer(input instanceof Request ? input : new Request(input, init))
}
