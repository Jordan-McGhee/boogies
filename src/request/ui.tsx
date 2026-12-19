import { forwardRef } from "react";
import type { ReactNode, ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Alert as UiAlert, AlertDescription } from "@/components/ui/alert";

import goldBoogie from "@/assets/boogies/gold-boogie-sm.webp";

export const PINK = "#fad458";
export const PURPLE = "#1c1c1c";
export const DEEP = "#161616";
export const INK = "#121212";
export const MUTED = "#bdb5a2";

const display = { fontFamily: "var(--font-display)", fontWeight: 800, textTransform: "uppercase" } as const;

/** Full-height page on the black-and-gold starburst. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div
            className="min-h-dvh w-full text-white font-body bg-rays"
        >
            <div className={cn("mx-auto flex min-h-dvh w-full max-w-[440px] flex-col gap-5 px-6 pt-7 pb-8", className)}>
                {children}
            </div>
        </div>
    );
}

export function Wordmark() {
    return (
        <div className="flex items-center justify-center gap-2.5" aria-label="Boogie's Mini Markets" role="img">
            <img src={goldBoogie} alt="" className="h-12 w-auto" />
            <span className="flex flex-col font-display font-extrabold uppercase leading-[0.9]">
                <span className="text-gold text-[30px]">Boogie’s</span>
                <span className="text-gold text-[15px] tracking-[0.02em]">Mini Markets</span>
            </span>
        </div>
    );
}

export function DisplayHeading({ children, className, as = "h1" }: { children: ReactNode; className?: string; as?: "h1" | "h2" }) {
    const Tag = as;
    return (
        <Tag className={cn("m-0 font-normal leading-[1.1]", className)} style={display}>
            {children}
        </Tag>
    );
}

export function LocationChip({ venue, code }: { venue: string; code: string }) {
    return (
        <div
            className="flex items-center gap-2 rounded-full border-2 px-[18px] py-2 text-[15px] font-extrabold text-white shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
            style={{ background: PURPLE, borderColor: PINK }}
        >
            <PinIcon />
            <span>
                {venue} · {code}
            </span>
        </div>
    );
}

type ButtonProps = ComponentProps<typeof Button>;

/** Gold pill button in the display face. */
export const PrimaryButton = forwardRef<HTMLButtonElement, ButtonProps>(({ className, children, ...props }, ref) => (
    <Button
        ref={ref}
        {...props}
        className={cn(
            "h-14 w-full shrink-0 rounded-full bg-gold-gradient text-[22px] font-normal tracking-[0.5px] text-[#121212] shadow-none",
            "hover:bg-gold-gradient hover:text-[#121212] hover:brightness-105 disabled:opacity-60",
            "focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#161616]",
            className,
        )}
        style={display}
    >
        {children}
    </Button>
));
PrimaryButton.displayName = "PrimaryButton";

export function SecondaryButton({ className, children, ...props }: ButtonProps) {
    return (
        <Button
            variant="outline"
            {...props}
            className={cn(
                "h-[52px] w-full rounded-full border-2 border-white/35 text-[15px] font-bold text-white",
                "hover:border-white/60 hover:border-solid hover:bg-white/5",
                className,
            )}
        >
            {children}
        </Button>
    );
}

export function BackButton({ onClick }: { onClick: () => void }) {
    return (
        <Button
            type="button"
            size="icon"
            onClick={onClick}
            aria-label="Back"
            className="size-11 shrink-0 rounded-full bg-[#1c1c1c] text-white shadow-none hover:bg-[#262626] hover:text-white [&_svg]:size-5"
        >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 6l-6 6 6 6" />
            </svg>
        </Button>
    );
}

/** Back button on the left, location chip centred. */
export function FormHeader({ venue, code, onBack }: { venue: string; code: string; onBack: () => void }) {
    return (
        <div className="flex items-center justify-between gap-2">
            <BackButton onClick={onBack} />
            <LocationChip venue={venue} code={code} />
            <div className="w-11 shrink-0" />
        </div>
    );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div className={cn("flex flex-col gap-[22px] rounded-[20px] border border-white/10 px-5 py-[22px]", className)} style={{ background: PURPLE }}>
            {children}
        </div>
    );
}

export function ChoiceChips<T extends string>({
    legend,
    required,
    options,
    value,
    onChange,
    error,
}: {
    legend: string;
    required?: boolean;
    options: readonly T[];
    value: T | null;
    onChange: (v: T) => void;
    error?: string;
}) {
    return (
        <fieldset className="m-0 border-0 p-0">
            <legend className="mb-3 p-0 text-[15px] font-bold">
                {legend} {required && <span style={{ color: PINK }}>*</span>}
            </legend>
            <ToggleGroup
                type="single"
                value={value ?? ""}
                onValueChange={(v) => {
                    if (v) onChange(v as T);
                }}
                className="flex-wrap justify-start gap-2"
            >
                {options.map((opt) => (
                    <ToggleGroupItem
                        key={opt}
                        value={opt}
                        className={cn(
                            "h-auto min-h-11 rounded-full border-2 border-white/30 bg-transparent px-4 text-[14px] font-semibold whitespace-normal text-white",
                            "hover:bg-white/10 hover:text-white",
                            "data-[state=on]:border-[#fad458] data-[state=on]:bg-[#fad458] data-[state=on]:font-bold data-[state=on]:text-[#121212]",
                        )}
                    >
                        {opt}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
            {error && <ErrorText>{error}</ErrorText>}
        </fieldset>
    );
}

export function Field({
    id,
    label,
    required,
    optional,
    hint,
    error,
    children,
}: {
    id: string;
    label: string;
    required?: boolean;
    optional?: boolean;
    hint?: ReactNode;
    error?: string;
    children: ReactNode;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor={id} className="text-[15px] leading-normal font-bold">
                {label} {required && <span style={{ color: PINK }}>*</span>}
                {optional && <span className="font-medium" style={{ color: MUTED }}> (optional)</span>}
            </Label>
            {children}
            {error ? <ErrorText>{error}</ErrorText> : hint ? <span className="text-[13px]" style={{ color: MUTED }}>{hint}</span> : null}
        </div>
    );
}

const inputBase =
    "w-full rounded-xl border bg-[#161616] px-3.5 text-base md:text-base text-white shadow-none placeholder:text-white/40 focus-visible:ring-2 focus-visible:ring-[#fad458]/50 focus-visible:border-[#fad458] [color-scheme:dark]";

export function TextInput({ invalid, className, ...props }: ComponentProps<typeof Input> & { invalid?: boolean }) {
    return (
        <Input
            {...props}
            aria-invalid={invalid || undefined}
            className={cn(inputBase, "h-[52px]", invalid ? "border-[#ff5a6e]" : "border-white/25", className)}
        />
    );
}

export function TextArea({ invalid, className, ...props }: ComponentProps<typeof Textarea> & { invalid?: boolean }) {
    return (
        <Textarea
            {...props}
            aria-invalid={invalid || undefined}
            className={cn(inputBase, "resize-none py-3", invalid ? "border-[#ff5a6e]" : "border-white/25", className)}
        />
    );
}

export function ErrorText({ children }: { children: ReactNode }) {
    return (
        <p role="alert" className="m-0 mt-1 text-[13px] font-semibold text-[#ff8a98]">
            {children}
        </p>
    );
}

export function Alert({ children, id }: { children: ReactNode; id?: string }) {
    return (
        <UiAlert id={id} className="flex items-start gap-2.5 rounded-xl border-[#ff5a6e] bg-[#ff5a6e]/15 px-3.5 py-3 text-white [&>svg]:static [&>svg~*]:pl-0">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ff8a98" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="mt-px shrink-0">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 7v6M12 17h.01" />
            </svg>
            <AlertDescription className="text-sm leading-[1.45] text-white">{children}</AlertDescription>
        </UiAlert>
    );
}

/** Honeypot field: hidden from people, often filled in by bots. */
export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    return (
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label htmlFor="hp-website">Website</label>
            <input id="hp-website" name="website" tabIndex={-1} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
        </div>
    );
}

export function PinIcon({ color = PINK }: { color?: string }) {
    return (
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" />
            <circle cx="12" cy="10" r="2.5" />
        </svg>
    );
}

export function GlobeIcon() {
    return (
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={PINK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <path d="M2 12h20" />
            <path d="M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20z" />
        </svg>
    );
}

export function InstagramIcon() {
    return (
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={PINK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="2" width="20" height="20" rx="5" />
            <circle cx="12" cy="12" r="4" />
            <circle cx="17.5" cy="6.5" r="0.8" fill={PINK} />
        </svg>
    );
}

const linkPill =
    "flex h-[52px] items-center justify-center gap-2.5 rounded-full border border-white/20 text-[15px] font-bold text-white no-underline hover:text-[#fad458]";

export const INSTAGRAM_URL = "https://instagram.com/boogies_atl";

export function SocialLinks() {
    return (
        <nav aria-label="Boogie's links" className="grid grid-cols-2 gap-3">
            <a href="/" className={linkPill} style={{ background: PURPLE }}>
                <GlobeIcon />
                Website
            </a>
            <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className={linkPill} style={{ background: PURPLE }}>
                <InstagramIcon />
                Instagram
            </a>
        </nav>
    );
}
