import { DISPLAY } from "@/lib/brand";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { m } from "framer-motion";
import { REGEXP_ONLY_DIGITS } from "input-otp";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

import Motion from "@/components/Motion";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import boogie from "@/assets/boogies/gold-boogie-sm.webp";

import { lookupMachine, submitRequest } from "./api";
import type { MachineInfo, RequestKind, RequestPayload } from "./api";
import {
    Alert,
    Card,
    ChoiceChips,
    DisplayHeading,
    Field,
    FormHeader,
    Honeypot,
    INK,
    INSTAGRAM_URL,
    InstagramIcon,
    LocationChip,
    MUTED,
    PINK,
    PURPLE,
    Page,
    PrimaryButton,
    SecondaryButton,
    SocialLinks,
    TextArea,
    TextInput,
    Wordmark,
} from "./ui";

type Step = "code" | "menu" | "product" | "issue" | "refundCheck" | "refund" | "done";

const STORAGE_KEY = "boogies.request.machine";

function loadSavedMachine(): MachineInfo | null {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        return raw ? (JSON.parse(raw) as MachineInfo) : null;
    } catch {
        return null;
    }
}

function saveMachine(m: MachineInfo | null) {
    try {
        if (m) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(m));
        else sessionStorage.removeItem(STORAGE_KEY);
    } catch {
        // storage can be unavailable (private mode); the flow still works without it
    }
}

export default function RequestPage() {
    return <Motion><RequestFlow /></Motion>;
}

function RequestFlow() {
    const [machine, setMachine] = useState<MachineInfo | null>(() => loadSavedMachine());
    const [step, setStep] = useState<Step>(() => (loadSavedMachine() ? "menu" : "code"));
    const [doneKind, setDoneKind] = useState<RequestKind>("product");
    const [doneEmail, setDoneEmail] = useState<string>("");

    useEffect(() => {
        document.title = "Boogie's | How can we help?";
    }, []);

    useEffect(() => {
        window.scrollTo({ top: 0 });
    }, [step]);

    const go = (s: Step) => setStep(s);

    const handleMachine = (m: MachineInfo) => {
        setMachine(m);
        saveMachine(m);
        trackEvent("request_machine_ok", { vertical: m.vertical });
        go("menu");
    };

    const changeMachine = () => {
        setMachine(null);
        saveMachine(null);
        go("code");
    };

    const handleDone = (kind: RequestKind, email?: string) => {
        setDoneKind(kind);
        setDoneEmail(email ?? "");
        trackEvent("request_submit", { kind, vertical: machine?.vertical ?? "" });
        go("done");
    };

    if (!machine || step === "code") {
        return <CodeStep onFound={handleMachine} />;
    }

    const isMarket = machine.vertical === "mini_market";

    switch (step) {
        case "menu":
            return <MenuStep machine={machine} onPick={go} onChangeMachine={changeMachine} />;
        case "product":
            return <ProductStep machine={machine} onBack={() => go("menu")} onDone={handleDone} />;
        case "issue":
            return <IssueStep machine={machine} onBack={() => go("menu")} onDone={handleDone} />;
        case "refundCheck":
            return (
                <>
                    <MenuStep machine={machine} onPick={go} onChangeMachine={changeMachine} />
                    {isMarket ? (
                        <CheckPopup
                            icon="receipt"
                            title="Think you were overcharged?"
                            body="Mini market orders don't come with an itemized receipt. If your charge looks wrong, send us a ticket and we'll review your order."
                            emphasis="Tickets must be submitted within 14 days of your order."
                            primary="Submit a review ticket"
                            secondary="Go back"
                            onPrimary={() => go("refund")}
                            onSecondary={() => go("menu")}
                        />
                    ) : (
                        <CheckPopup
                            icon="shield"
                            title="Already refunded?"
                            body="This machine has a product sensor. If your item didn't come out, it usually refunds your card automatically."
                            emphasis="Please check your bank or wallet app first. A refund can take a few days to show up."
                            primary="NOPE, GIVE ME MY MONEY"
                            secondary="You're right, thanks Boogie"
                            onPrimary={() => go("refund")}
                            onSecondary={() => go("menu")}
                        />
                    )}
                </>
            );
        case "refund":
            return <RefundStep machine={machine} market={isMarket} onBack={() => go("menu")} onDone={handleDone} />;
        case "done":
            return <DoneStep kind={doneKind} email={doneEmail} onAgain={() => go("menu")} />;
        default:
            return null;
    }
}

/* ------------------------------------------------------------------ */
/* 1. Machine code                                                     */
/* ------------------------------------------------------------------ */

function CodeStep({ onFound }: { onFound: (m: MachineInfo) => void }) {
    const [code, setCode] = useState("");
    const [status, setStatus] = useState<"idle" | "checking" | "not_found" | "rate_limited" | "network">("idle");
    const [badCode, setBadCode] = useState("");
    const [shake, setShake] = useState(0);
    const checking = useRef(false);

    const invalid = status === "not_found";

    const check = async (value: string) => {
        if (!/^\d{4}$/.test(value) || checking.current) return;
        checking.current = true;
        setStatus("checking");
        const res = await lookupMachine(value);
        checking.current = false;
        if (res.ok) {
            onFound(res.machine);
            return;
        }
        setStatus(res.reason);
        setBadCode(value);
        setShake((n) => n + 1);
        trackEvent("request_machine_error", { reason: res.reason });
    };

    // Prefill from ?m=1234 (lets future stickers carry the code) and check right away.
    useEffect(() => {
        const m = new URLSearchParams(window.location.search).get("m");
        if (m && /^\d{4}$/.test(m)) {
            setCode(m);
            void check(m);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const onSubmit = (e: FormEvent) => {
        e.preventDefault();
        void check(code);
    };

    const slotClass = cn(
        "h-16 w-full flex-1 rounded-[14px] border-2 pt-[5px] text-[32px] text-white shadow-none",
        "first:rounded-l-[14px] first:border-l-2 last:rounded-r-[14px]",
    );

    return (
        <Page className="gap-6">
            <Wordmark />
            <div className="mt-3 flex flex-col items-center gap-1 text-center">
                <img src={boogie} alt="" className="h-[176px] w-[150px] object-contain" />
                <DisplayHeading className="mt-3 text-[34px] tracking-[0.5px]">Hey! Which machine are you at?</DisplayHeading>
                <p className="mt-2 text-[15px] leading-normal" style={{ color: MUTED }}>
                    Type the 4 digits printed under the QR code.
                </p>
            </div>

            <form onSubmit={onSubmit} className="flex flex-col gap-5 rounded-[20px] border border-white/10 px-5 py-6" style={{ background: PURPLE }}>
                <Label htmlFor="machine-code" className="text-sm font-bold uppercase tracking-[1px]" style={{ color: PINK }}>
                    Machine code
                </Label>
                <m.div key={shake} animate={shake ? { x: [0, -10, 10, -8, 8, -4, 4, 0] } : undefined} transition={{ duration: 0.45 }}>
                    <InputOTP
                        id="machine-code"
                        autoFocus
                        maxLength={4}
                        pattern={REGEXP_ONLY_DIGITS}
                        inputMode="numeric"
                        value={code}
                        onChange={(v) => {
                            setCode(v);
                            if (!checking.current) setStatus("idle");
                        }}
                        onComplete={(v: string) => void check(v)}
                        aria-invalid={invalid || undefined}
                        aria-describedby={status !== "idle" && status !== "checking" ? "code-error" : undefined}
                        containerClassName="w-full"
                    >
                        <InputOTPGroup className="grid w-full grid-cols-4 gap-2.5">
                            {[0, 1, 2, 3].map((i) => (
                                <InputOTPSlot
                                    key={i}
                                    index={i}
                                    className={cn(
                                        slotClass,
                                        invalid
                                            ? "border-[#ff5a6e] bg-[#3a0f2a]"
                                            : code[i]
                                              ? "border-[#fad458] bg-[#161616]"
                                              : "border-white/25 bg-[#161616]",
                                        "data-[active=true]:ring-2 data-[active=true]:ring-white/60",
                                    )}
                                    style={DISPLAY}
                                />
                            ))}
                        </InputOTPGroup>
                    </InputOTP>
                </m.div>

                {status === "not_found" && (
                    <Alert id="code-error">
                        <strong>Hmm, {badCode} isn't one of our machines.</strong> Double-check the 4 digits under the QR code.
                    </Alert>
                )}
                {status === "rate_limited" && (
                    <Alert id="code-error">
                        <strong>Too many tries.</strong> Give it a few minutes, then try again.
                    </Alert>
                )}
                {status === "network" && (
                    <Alert id="code-error">
                        <strong>We couldn't reach Boogie's.</strong> Check your signal and try again.
                    </Alert>
                )}

                <PrimaryButton type="submit" disabled={code.length !== 4 || status === "checking"}>
                    {status === "checking" ? "Checking..." : "Let's go"}
                </PrimaryButton>
            </form>

            <div className="grow" />
            <SocialLinks />
        </Page>
    );
}

/* ------------------------------------------------------------------ */
/* 2. Menu                                                             */
/* ------------------------------------------------------------------ */

function MenuStep({
    machine,
    onPick,
    onChangeMachine,
}: {
    machine: MachineInfo;
    onPick: (s: Step) => void;
    onChangeMachine: () => void;
}) {
    const refundSub = machine.vertical === "mini_market" ? "Think you were charged wrong?" : "Charged, but didn't get your item?";
    return (
        <Page>
            <Wordmark />
            <div className="flex flex-col items-center gap-2.5">
                <LocationChip venue={machine.venue} code={machine.code} />
                <Button
                    type="button"
                    variant="link"
                    onClick={onChangeMachine}
                    className="h-auto px-2 py-1.5 text-sm font-semibold text-white no-underline hover:text-[#fad458] hover:no-underline"
                >
                    Wrong machine? <span className="underline">Change code</span>
                </Button>
            </div>
            <DisplayHeading className="mt-2 text-center text-[36px]">
                What can we
                <br />
                help with?
            </DisplayHeading>
            <div className="mt-1 flex flex-col gap-3.5">
                <MenuCard title="Request product" sub="Tell us what to stock next" swatch={PINK} onClick={() => onPick("product")} icon={<path d="M12 5v14M5 12h14" />} />
                <MenuCard
                    title="Empty or broken"
                    sub="Sold out item, card reader error, door, etc."
                    swatch="#ffd166"
                    onClick={() => onPick("issue")}
                    icon={
                        <>
                            <path d="M12 9v4M12 17h.01" />
                            <path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                        </>
                    }
                />
                <MenuCard
                    title="Get a refund"
                    sub={refundSub}
                    swatch="#7ee0c3"
                    onClick={() => onPick("refundCheck")}
                    icon={
                        <>
                            <rect x="2" y="5" width="20" height="14" rx="2" />
                            <path d="M2 10h20M6 15h4" />
                        </>
                    }
                />
            </div>
            <div className="grow" />
            <SocialLinks />
        </Page>
    );
}

function MenuCard({ title, sub, swatch, icon, onClick }: { title: string; sub: string; swatch: string; icon: ReactNode; onClick: () => void }) {
    return (
        <Button
            type="button"
            onClick={onClick}
            className="h-auto min-h-[88px] w-full items-center justify-start gap-4 rounded-[20px] border border-white/12 bg-[#1c1c1c] p-5 text-left font-normal whitespace-normal text-white shadow-none transition-transform hover:bg-[#262626] hover:text-white active:scale-[0.98] [&_svg]:size-auto"
        >
            <span className="flex size-[52px] shrink-0 items-center justify-center rounded-2xl" style={{ background: swatch }}>
                <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    {icon}
                </svg>
            </span>
            <span className="flex grow flex-col gap-1">
                <span className="text-[21px] tracking-[0.3px]" style={DISPLAY}>
                    {title}
                </span>
                <span className="text-sm" style={{ color: MUTED }}>
                    {sub}
                </span>
            </span>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={PINK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 6l6 6-6 6" />
            </svg>
        </Button>
    );
}

/* ------------------------------------------------------------------ */
/* Shared submit plumbing                                              */
/* ------------------------------------------------------------------ */

function useSubmit(machine: MachineInfo, kind: RequestKind, onDone: (k: RequestKind, email?: string) => void) {
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");
    const [honeypot, setHoneypot] = useState("");

    const send = async (payload: RequestPayload) => {
        setSending(true);
        setError("");
        const res = await submitRequest(machine.code, kind, payload, honeypot);
        setSending(false);
        if (res.ok) {
            onDone(kind, payload.email);
            return;
        }
        if (res.reason === "rate_limited") setError("You've sent a lot of requests. Give it a few minutes and try again.");
        else if (res.reason === "network") setError("We couldn't reach Boogie's. Check your signal and try again.");
        else setError(res.message || "Something didn't look right. Check the form and try again.");
    };

    return { sending, error, honeypot, setHoneypot, send };
}

/* ------------------------------------------------------------------ */
/* 3a. Product request                                                 */
/* ------------------------------------------------------------------ */

const PRODUCT_CATEGORIES = {
    nicotine_tobacco: ["Cigarettes", "Pouches", "Other"],
    mini_market: ["Drinks", "Snacks", "Food", "Health & beauty", "Other"],
    pickleball: ["Balls", "Paddles", "Gear", "Drinks", "Other"],
} as const;

function ProductStep({ machine, onBack, onDone }: { machine: MachineInfo; onBack: () => void; onDone: (k: RequestKind, email?: string) => void }) {
    const categories = PRODUCT_CATEGORIES[machine.vertical] as readonly string[];
    const [category, setCategory] = useState<string | null>(null);
    const [product, setProduct] = useState("");
    const [details, setDetails] = useState("");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const { sending, error, honeypot, setHoneypot, send } = useSubmit(machine, "product", onDone);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const next: Record<string, string> = {};
        if (!category) next.category = "Pick a category.";
        if (product.trim().length < 2) next.product = "Tell us the brand and product.";
        setErrors(next);
        if (Object.keys(next).length) return;
        void send({ category: category!, product: product.trim(), details: details.trim() || undefined });
    };

    return (
        <Page>
            <Wordmark />
            <FormHeader venue={machine.venue} code={machine.code} onBack={onBack} />
            <DisplayHeading className="text-[34px]">What should we stock?</DisplayHeading>
            <form onSubmit={submit} noValidate className="relative flex grow flex-col gap-5">
                <Honeypot value={honeypot} onChange={setHoneypot} />
                <Card>
                    <ChoiceChips legend="Category" required options={categories} value={category} onChange={setCategory} error={errors.category} />
                    <Field id="product" label="Brand and product" required hint="Be specific: brand, flavor, size." error={errors.product}>
                        <TextInput id="product" value={product} onChange={(e) => setProduct(e.target.value)} maxLength={120} invalid={!!errors.product} />
                    </Field>
                    <Field id="notes" label="Anything else?" optional>
                        <TextArea id="notes" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} />
                    </Field>
                </Card>
                {error && <Alert>{error}</Alert>}
                <div className="grow" />
                <PrimaryButton type="submit" disabled={sending}>
                    {sending ? "Sending..." : "Send request"}
                </PrimaryButton>
            </form>
        </Page>
    );
}

/* ------------------------------------------------------------------ */
/* 3b. Empty or broken                                                 */
/* ------------------------------------------------------------------ */

const ISSUES = ["Item sold out", "Card reader", "Door or lock", "Screen", "Something else"] as const;

function IssueStep({ machine, onBack, onDone }: { machine: MachineInfo; onBack: () => void; onDone: (k: RequestKind, email?: string) => void }) {
    const [issue, setIssue] = useState<string | null>(null);
    const [details, setDetails] = useState("");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const { sending, error, honeypot, setHoneypot, send } = useSubmit(machine, "issue", onDone);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const next: Record<string, string> = {};
        if (!issue) next.issue = "Pick what's going on.";
        if (details.trim().length < 3) next.details = issue === "Item sold out" ? "Which item is sold out?" : "Tell us a little more.";
        setErrors(next);
        if (Object.keys(next).length) return;
        void send({ issue: issue!, details: details.trim() });
    };

    return (
        <Page>
            <Wordmark />
            <FormHeader venue={machine.venue} code={machine.code} onBack={onBack} />
            <DisplayHeading className="text-[34px]">What's wrong?</DisplayHeading>
            <form onSubmit={submit} noValidate className="relative flex grow flex-col gap-5">
                <Honeypot value={honeypot} onChange={setHoneypot} />
                <Card>
                    <ChoiceChips legend="What's going on?" required options={ISSUES} value={issue} onChange={setIssue} error={errors.issue} />
                    <Field
                        id="issue-details"
                        label={issue === "Item sold out" ? "Which item?" : "Tell us more"}
                        required
                        hint={issue === "Item sold out" ? "Brand and flavor if you can." : "What happened, and what did the screen say?"}
                        error={errors.details}
                    >
                        <TextArea id="issue-details" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} invalid={!!errors.details} />
                    </Field>
                </Card>
                {error && <Alert>{error}</Alert>}
                <div className="grow" />
                <PrimaryButton type="submit" disabled={sending}>
                    {sending ? "Sending..." : "Send report"}
                </PrimaryButton>
            </form>
        </Page>
    );
}

/* ------------------------------------------------------------------ */
/* 3c. Refund check popup                                              */
/* ------------------------------------------------------------------ */

function CheckPopup({
    icon,
    title,
    body,
    emphasis,
    primary,
    secondary,
    onPrimary,
    onSecondary,
}: {
    icon: "shield" | "receipt";
    title: string;
    body: string;
    emphasis: string;
    primary: string;
    secondary: string;
    onPrimary: () => void;
    onSecondary: () => void;
}) {
    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) onSecondary();
            }}
        >
            <DialogContent
                className={cn(
                    "w-[calc(100%-48px)] max-w-[390px] items-center gap-3.5 rounded-3xl border-white/15 bg-[#1c1c1c] px-[22px] pt-7 pb-[22px] text-center text-white shadow-[0_24px_60px_rgba(0,0,0,0.45)]",
                    "[&>button:last-child]:hidden",
                )}
                onOpenAutoFocus={(e) => {
                    e.preventDefault();
                    (e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>("[data-primary]")?.focus();
                }}
            >
                <div className="mx-auto flex size-16 items-center justify-center rounded-[20px] bg-[#7ee0c3]">
                    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        {icon === "shield" ? (
                            <>
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                <path d="M9 12l2 2 4-4" />
                            </>
                        ) : (
                            <>
                                <path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-1 .7-3-2-3 2-3-2-3 2-3-2z" />
                                <path d="M8 8h8M8 12h8M8 16h5" />
                            </>
                        )}
                    </svg>
                </div>
                <DialogTitle className="mt-1 text-[30px] font-normal leading-[1.1] tracking-normal" style={DISPLAY}>
                    {title}
                </DialogTitle>
                <DialogDescription className="m-0 text-[15px] leading-[1.55]" style={{ color: MUTED }}>
                    {body}
                </DialogDescription>
                <p className="m-0 text-[15px] font-semibold leading-[1.55] text-white">{emphasis}</p>
                <div className="mt-2 flex w-full flex-col gap-2.5">
                    <PrimaryButton data-primary type="button" onClick={onPrimary} className="pt-1 text-[19px] tracking-[0.3px]">
                        {primary}
                    </PrimaryButton>
                    <SecondaryButton type="button" onClick={onSecondary}>
                        {secondary}
                    </SecondaryButton>
                </div>
            </DialogContent>
        </Dialog>
    );
}

/* ------------------------------------------------------------------ */
/* 3d. Refund / overcharge form                                        */
/* ------------------------------------------------------------------ */

const BAR_REASONS = ["Paid, item didn't come out", "Charged twice", "Wrong amount", "Something else"] as const;
const MARKET_REASONS = ["Charged for something I didn't take", "Wrong price", "Charged twice", "Something else"] as const;
const REVIEW_WINDOW_DAYS = 14;

function isoDate(d: Date) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function RefundStep({
    machine,
    market,
    onBack,
    onDone,
}: {
    machine: MachineInfo;
    market: boolean;
    onBack: () => void;
    onDone: (k: RequestKind, email?: string) => void;
}) {
    const kind: RequestKind = market ? "overcharge" : "refund";
    const [{ today, earliest }] = useState(() => {
        const now = new Date();
        const start = new Date(now);
        start.setDate(start.getDate() - REVIEW_WINDOW_DAYS);
        return { today: isoDate(now), earliest: isoDate(start) };
    });

    const [reason, setReason] = useState<string | null>(null);
    const [date, setDate] = useState(today);
    const [time, setTime] = useState("");
    const [amount, setAmount] = useState("");
    const [last4, setLast4] = useState("");
    const [email, setEmail] = useState("");
    const [details, setDetails] = useState("");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const { sending, error, honeypot, setHoneypot, send } = useSubmit(machine, kind, onDone);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const next: Record<string, string> = {};
        const cents = Math.round(parseFloat(amount.replace(/[^0-9.]/g, "")) * 100);
        if (!reason) next.reason = "Pick what happened.";
        if (!date) next.date = "Pick the date.";
        else if (date > today) next.date = "That date is in the future.";
        else if (market && date < earliest) next.date = `Orders older than ${REVIEW_WINDOW_DAYS} days can't be reviewed.`;
        if (!Number.isFinite(cents) || cents <= 0 || cents > 50000) next.amount = "Enter the amount you were charged.";
        if (!/^\d{4}$/.test(last4)) next.last4 = "Enter the last 4 digits.";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "Enter a valid email.";
        setErrors(next);
        if (Object.keys(next).length) return;
        void send({
            reason: reason!,
            order_date: date,
            order_time: time || undefined,
            amount_cents: cents,
            card_last4: last4,
            email: email.trim(),
            details: details.trim() || undefined,
        });
    };

    return (
        <Page>
            <Wordmark />
            <FormHeader venue={machine.venue} code={machine.code} onBack={onBack} />
            <div className="flex flex-col gap-2">
                <DisplayHeading className="text-[34px]">{market ? "Let's review it" : "Let's fix that"}</DisplayHeading>
                <p className="m-0 text-[15px] leading-normal" style={{ color: MUTED }}>
                    {market ? "We'll match your charge to the fridge's records and check what was taken." : "A few details help us find your charge fast."}
                </p>
            </div>
            <form onSubmit={submit} noValidate className="relative flex flex-col gap-5">
                <Honeypot value={honeypot} onChange={setHoneypot} />
                <Card>
                    <ChoiceChips
                        legend="What happened?"
                        required
                        options={market ? MARKET_REASONS : BAR_REASONS}
                        value={reason}
                        onChange={setReason}
                        error={errors.reason}
                    />
                    <div className="grid grid-cols-2 gap-3">
                        <Field id="date" label={market ? "Order date" : "Date"} required error={errors.date}>
                            <TextInput
                                id="date"
                                type="date"
                                value={date}
                                max={today}
                                min={market ? earliest : undefined}
                                onChange={(e) => setDate(e.target.value)}
                                invalid={!!errors.date}
                            />
                        </Field>
                        <Field id="time" label="About when?">
                            <TextInput id="time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                        </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Field id="amount" label="Amount" required error={errors.amount}>
                            <TextInput
                                id="amount"
                                inputMode="decimal"
                                placeholder="$0.00"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                invalid={!!errors.amount}
                            />
                        </Field>
                        <Field id="last4" label="Card last 4" required error={errors.last4}>
                            <TextInput
                                id="last4"
                                inputMode="numeric"
                                autoComplete="off"
                                maxLength={4}
                                value={last4}
                                onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                                invalid={!!errors.last4}
                            />
                        </Field>
                    </div>
                    <p className="-mt-2.5 mb-0 text-[13px] leading-normal" style={{ color: MUTED }}>
                        {market && `Orders older than ${REVIEW_WINDOW_DAYS} days can't be reviewed. `}
                        Paid with Apple Pay or Google Pay? Use the last 4 shown in your wallet app. We never ask for your full card number.
                    </p>
                    <Field id="email" label="Email" required hint={`Only used to follow up on this ${market ? "review" : "refund"}.`} error={errors.email}>
                        <TextInput id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} invalid={!!errors.email} />
                    </Field>
                    <Field id="details" label="Anything else?" optional>
                        <TextArea id="details" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} />
                    </Field>
                </Card>
                {error && <Alert>{error}</Alert>}
                <PrimaryButton type="submit" disabled={sending}>
                    {sending ? "Sending..." : market ? "Submit for review" : "Request refund"}
                </PrimaryButton>
            </form>
        </Page>
    );
}

/* ------------------------------------------------------------------ */
/* 4. Done                                                             */
/* ------------------------------------------------------------------ */

const DONE_COPY: Record<RequestKind, string> = {
    product: "Thanks for helping us stock the good stuff. We read every request.",
    issue: "Thanks for the heads up. We'll get it sorted on our next visit.",
    refund: "We'll look into your charge and email you",
    overcharge: "We'll review your order and email you",
};

function DoneStep({ kind, email, onAgain }: { kind: RequestKind; email: string; onAgain: () => void }) {
    const needsEmail = kind === "refund" || kind === "overcharge";
    return (
        <Page className="items-center">
            <Wordmark />
            <div className="grow" />
            <m.img
                src={boogie}
                alt=""
                className="h-[222px] w-[190px] object-contain"
                initial={{ scale: 0.8, rotate: -6, opacity: 0 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 16 }}
            />
            <DisplayHeading className="text-center text-[44px] leading-[1.05]">Got it!</DisplayHeading>
            <p className="m-0 max-w-[300px] text-center text-base leading-[1.55]" style={{ color: MUTED }}>
                {DONE_COPY[kind]}
                {needsEmail && (
                    <>
                        {" "}
                        at <strong className="text-white">{email}</strong>.
                    </>
                )}
            </p>
            <div className="grow" />
            <PrimaryButton type="button" onClick={onAgain}>
                Send another
            </PrimaryButton>
            <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full border-2 text-base font-bold text-white no-underline"
                style={{ background: PURPLE, borderColor: PINK }}
            >
                <InstagramIcon />
                Follow @boogies_atl
            </a>
        </Page>
    );
}
