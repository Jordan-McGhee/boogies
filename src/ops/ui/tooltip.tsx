import * as React from "react"
import { cn } from "@/lib/utils"
import { Tooltip as TooltipPrimitive } from "radix-ui"

function TooltipProvider({ delayDuration = 0, ...props }: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider data-slot="tooltip-provider" delayDuration={delayDuration} {...props} />
}

function Tooltip(props: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger(props: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({ className, sideOffset = 8, children, ...props }: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn("bg-gold z-50 max-w-72 rounded-md px-2.5 py-1.5 font-heading text-[0.8125rem] font-semibold uppercase tracking-wider text-[#121212] shadow-md", className)}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }

/** A small (i) in a circle that shows a note on hover, or on tap on a phone. Wrap the page in TooltipProvider. */
function InfoTip({ children, label = "More info" }: { children: React.ReactNode; label?: string }) {
  const [open, setOpen] = React.useState(false)
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} onClick={() => setOpen((v) => !v)} className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-current text-3xs font-bold normal-case leading-none text-muted-foreground hover:text-primary">i</button>
      </TooltipTrigger>
      <TooltipContent className="font-body text-xs font-medium normal-case tracking-normal">{children}</TooltipContent>
    </Tooltip>
  )
}

export { InfoTip }
