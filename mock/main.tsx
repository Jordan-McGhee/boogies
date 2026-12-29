import "./setup"
import "@/index.css"
import { createRoot } from "react-dom/client"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import OpsApp from "@/ops/OpsApp"
import { setLook, useLook, type Look } from "@/ops/components/PageMenu"

const OPTIONS: [Look, string][] = [[1, "Underlined tabs"], [2, "One dropdown"], [3, "Small buttons"]]
function Bar() {
  const look = useLook()
  return (
    <div className="fixed inset-x-0 top-0 z-[60] flex h-[44px] items-center gap-[8px] overflow-x-auto bg-[#f4ecd4] px-[12px] text-[13px] text-[#121212]" style={{ fontFamily: "Barlow, sans-serif" }}>
      <b className="shrink-0 max-sm:hidden">Mockup, made-up numbers.</b>
      {OPTIONS.map(([v, l]) => <button key={v} type="button" aria-pressed={look === v} onClick={() => setLook(v)} style={{ textTransform: "none", letterSpacing: 0 }} className={`h-[32px] shrink-0 rounded-[6px] px-[10px] font-semibold ${look === v ? "bg-[#121212] text-[#fad458]" : "border border-[#12121255]"}`}>{v}. {l}</button>)}
    </div>
  )
}
const h = location.hash.slice(1)
if (/^[123]/.test(h)) setLook(Number(h[0]) as Look)
createRoot(document.getElementById("root")!).render(
  <MemoryRouter initialEntries={["/ops/" + (h.slice(2).replace(/-/g, "/") || "money/pnl")]}>
    <Bar /><div className="pt-[44px] [&_aside]:!top-[44px] [&_aside]:!h-[calc(100svh-44px)] [&_header]:!top-[44px]"><Routes><Route path="/ops/*" element={<OpsApp />} /></Routes></div>
  </MemoryRouter>)
