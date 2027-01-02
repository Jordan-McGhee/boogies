import { Children, isValidElement, type ComponentProps, type ReactNode } from "react"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuTrigger } from "@/ops/ui/dropdown-menu"
import { DropdownMenu as Menu } from "radix-ui"
import { FilterButton } from "@/ops/components/Filters"
import { aToZ } from "@/ops/lib/sort"

type Opt = { value: string; name: string; disabled?: boolean }
const text = (n: ReactNode): string => Children.toArray(n).map((x) => (typeof x === "string" || typeof x === "number" ? String(x) : "")).join("")
const read = (children: ReactNode): Opt[] => Children.toArray(children).flatMap((c) =>
  isValidElement<ComponentProps<"option">>(c) && c.type === "option" ? [{ value: String(c.props.value ?? ""), name: text(c.props.children), disabled: c.props.disabled }] : [])

/** A form dropdown with the P&L look. Choices go A to Z unless they're "ordered", like dates. Takes the same <option> children as a native select; arrow keys and type-to-find work. */
export function SelectMenu({ value, onChange, children, className, ordered, ...button }: Omit<ComponentProps<typeof FilterButton>, "value" | "onChange"> & {
  value: string; onChange: (e: { target: { value: string } }) => void; ordered?: boolean
}) {
  const all = read(children)
  const opts = ordered ? all : aToZ(all, (o) => o.value, (o) => o.name)
  const label = button["aria-label"]
  const now = opts.find((o) => o.value === value)?.name ?? ""
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FilterButton {...button} aria-label={label && `${label}: ${now}`} className={cn("max-w-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50", className)}>{now}</FilterButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={16} className="max-h-[min(22rem,var(--radix-dropdown-menu-content-available-height))] w-auto min-w-[max(12rem,var(--radix-dropdown-menu-trigger-width))] max-w-[calc(100vw-2rem)] p-1.5">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange({ target: { value: v } })}>
          {opts.map((o) => (
            <Menu.RadioItem key={o.value} value={o.value} disabled={o.disabled} ref={(el) => { if (el && o.value === value) requestAnimationFrame(() => el.scrollIntoView({ block: "nearest" })) }}
              className={cn("flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
                o.value === value ? "bg-primary text-primary-foreground data-[highlighted]:brightness-110" : "data-[highlighted]:bg-secondary")}>
              {o.name}{o.value === value && <Check className="ml-auto size-4 shrink-0" />}
            </Menu.RadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
