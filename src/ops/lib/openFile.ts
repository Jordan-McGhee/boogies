import { toast } from "sonner"
import { receiptUrl } from "@/ops/lib/money"

/** Opens a private file in a new tab. The tab opens first, so the browser doesn't block it as a pop-up. */
export async function openFile(path: string) {
  const w = window.open("", "_blank")
  const url = await receiptUrl(path)
  if (url && w) w.location.href = url
  else { w?.close(); toast.error("Couldn't open the file") }
}
