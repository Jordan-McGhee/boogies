import { useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { p } from "@/ops/lib/paths"

/** Opens the page an alert is about when it's tapped while the app is already running. */
export function useAlertLinks() {
  const navigate = useNavigate()
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const onMessage = (e: MessageEvent) => {
      const link = e.data?.openLink
      if (typeof link === "string" && /^\/(?!\/)/.test(link)) navigate(p(link))
    }
    sw.addEventListener("message", onMessage)
    return () => sw.removeEventListener("message", onMessage)
  }, [navigate])
}
