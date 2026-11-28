export type Attachment = { media_type: string; data: string }

const toBase64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(String(r.result).split(",")[1] ?? "")
  r.onerror = () => rej(r.error)
  r.readAsDataURL(blob)
})

/** Shrinks phone photos to at most 1800px on the long side so uploads stay quick. PDFs pass through. */
export async function toAttachment(file: File): Promise<Attachment> {
  if (file.type === "application/pdf") return { media_type: "application/pdf", data: await toBase64(file) }
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale)
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85))
    if (blob) return { media_type: "image/jpeg", data: await toBase64(blob) }
  } catch { /* fall through and send the original */ }
  return { media_type: file.type || "image/jpeg", data: await toBase64(file) }
}
