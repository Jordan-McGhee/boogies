import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border font-heading text-[length:var(--type-ctl)] font-semibold uppercase tracking-wider whitespace-nowrap transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "border-primary/60 bg-card text-foreground hover:border-primary hover:bg-secondary [&_svg]:text-primary",
        destructive: "border-destructive/60 bg-card text-foreground hover:border-destructive hover:bg-destructive/10 [&_svg]:text-destructive",
        outline: "border-border bg-card text-foreground hover:border-primary/60 hover:bg-secondary [&_svg]:text-primary",
        secondary: "border-border bg-secondary text-foreground hover:border-primary/60 [&_svg]:text-primary",
        ghost: "border-transparent text-foreground hover:bg-secondary",
        link: "border-transparent text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-[var(--ctl-h)] px-3",
        xs: "h-6 gap-1 px-2 text-2xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-[calc(var(--ctl-h)-0.25rem)] px-2.5",
        lg: "h-[calc(var(--ctl-h)+0.25rem)] px-3",
        icon: "size-9",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
