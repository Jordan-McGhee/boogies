import { useState } from "react";
import { Heart, LifeBuoy, ShoppingCart } from "lucide-react";

const ACTIONS = [
    { label: "Follow", sub: "@boogies_atl", icon: Heart, href: "https://www.instagram.com/boogies_atl/", external: true },
    { label: "Request", sub: "Tell us what to stock", icon: ShoppingCart, href: "/request", external: false },
    { label: "Get help", sub: "A problem or a charge", icon: LifeBuoy, href: "/request", external: false },
];

/** For shoppers standing at a machine: same flow as the QR stickers (/request, code check). */
export default function AtAMachine() {
    const [code, setCode] = useState("");
    const ready = /^\d{4}$/.test(code);

    return (
        <section id="customers" className="mx-auto flex max-w-7xl flex-col items-center gap-12 lg:flex-row">
            <div className="w-full lg:flex-1">
                <h2 className="text-gold font-display text-4xl font-extrabold leading-none md:text-5xl">Shopping at one of our machines?</h2>
                <p className="mt-3 max-w-xl text-lg leading-relaxed text-[#bdb5a2]">
                    Help us make your next visit even better. Enter the 4-digit code on the machine’s sticker to request a product, report a problem or ask about a charge.
                </p>
                <form
                    className="mt-6 flex max-w-md flex-wrap gap-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (ready) window.location.href = `/request?m=${code}`;
                    }}
                >
                    <label htmlFor="machine-code-home" className="sr-only">Machine code</label>
                    <input
                        id="machine-code-home"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={4}
                        value={code}
                        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                        placeholder="4-digit machine code"
                        className="min-w-0 flex-1 basis-48 rounded-lg border border-[#5c4a1e] bg-[#121212] px-4 py-3 text-xl tracking-[0.12em] text-[#fefdd3] placeholder:text-base placeholder:tracking-normal placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-[#fad458]"
                    />
                    <button
                        type="submit"
                        disabled={!ready}
                        className="bg-gold-gradient rounded-lg px-6 py-3 font-display text-xl font-bold text-[#121212] disabled:opacity-50"
                    >
                        Continue
                    </button>
                </form>
            </div>
            <div className="grid w-full grid-cols-3 gap-3 sm:gap-4 lg:flex-1">
                {ACTIONS.map(({ label, sub, icon: Icon, href, external }) => (
                    <a
                        key={label}
                        href={href}
                        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                        className="flex flex-col items-center gap-3 rounded-2xl border border-[#2a2418] bg-[#121212] px-2 py-7 text-center transition hover:border-[#5c4a1e]"
                    >
                        <Icon className="size-10 text-[#fad458]" strokeWidth={1.3} />
                        <span className="font-display text-xl font-bold text-[#fad458] sm:text-2xl">{label}</span>
                        <span className="text-xs text-[#bdb5a2] sm:text-sm">{sub}</span>
                    </a>
                ))}
            </div>
        </section>
    );
}
