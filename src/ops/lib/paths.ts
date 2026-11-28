// The tracker runs at ops.boogies-atl.com (routes at the root). Anywhere else, such as
// local dev or a Firebase preview, it lives under /ops on the main site.
export const OPS_HOST = window.location.hostname.startsWith("ops.")
export const BASE = OPS_HOST ? "" : "/ops"
export const p = (path: string) => BASE + path

/** Links stored in the database are written as /ops/...; map them to this host. */
export const appPath = (link: string | null) => (link ?? "/home").replace(/^\/ops(?=\/|$)/, "") || "/home"
export const dbLink = (link: string | null) => p(appPath(link))
