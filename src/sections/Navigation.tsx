import { useState, useEffect } from "react";
import { ShoppingBasket } from "lucide-react";
import { cn } from "@/lib/utils";
import { scrollBehavior } from "@/lib/motion";
import { PickleballIcon, SmokingIcon } from "@/icons/icons";
import FacebookIcon from "@/assets/social-icons/fb-white.webp";
import InstagramIcon from "@/assets/social-icons/ig-white.webp";
import LinkedinIcon from "@/assets/social-icons/linkedin-white.webp";

import goldBoogie from "@/assets/boogies/gold-boogie-sm.webp";

// type
import type { Industry, SectionProps } from "@/types";

const SOCIALS = [
    { href: "https://www.facebook.com/61583851057888/", icon: FacebookIcon, label: "Facebook" },
    { href: "https://www.instagram.com/boogies_atl/", icon: InstagramIcon, label: "Instagram" },
    { href: "https://www.linkedin.com/company/boogie-enterprises-llc", icon: LinkedinIcon, label: "LinkedIn" },
];

const INDUSTRIES: { id: Industry; label: string; icon: React.ReactNode }[] = [
    { id: "mini-market", label: "AI Markets", icon: <ShoppingBasket className="text-[#fad458] size-6" strokeWidth={1.5} /> },
    { id: "pickleball", label: "Pickleball", icon: <PickleballIcon className="size-6 text-[#fad458]" /> },
    { id: "nicotine", label: "Nicotine & Tobacco", icon: <SmokingIcon className="size-6 text-[#fad458]" /> },
];

/** Gold mascot plus the gold wordmark. */
export function BrandMark({ size = "md" }: { size?: "md" | "lg" }) {
    return (
        <span className={cn("flex items-center", size === "lg" ? "gap-5" : "gap-4")}>
            <img src={goldBoogie} alt="" className={size === "lg" ? "h-14 w-auto" : "h-11 w-auto"} />
            <span className={cn("text-gold font-display font-extrabold leading-none", size === "lg" ? "text-5xl" : "text-[38px]")}>Boogie’s</span>
        </span>
    );
}

export default function Navigation({ currentIndustry, setIndustry }: SectionProps) {
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isMobile, setIsMobile] = useState(false);

    // Detect screen size
    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 1024);
        handleResize();
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    // Smooth scroll with offset
    const handleSmoothScroll = (e: React.MouseEvent<HTMLAnchorElement, MouseEvent>, targetId: string) => {
        e.preventDefault();
        setIsMobileMenuOpen(false);
        const targetElement = document.getElementById(targetId);
        if (targetElement) {
            const offset = 72;
            const top = targetElement.getBoundingClientRect().top + window.scrollY - offset;
            window.scrollTo({ top, behavior: scrollBehavior() });
        }
    };

    const links = [
        ...(currentIndustry !== "pickleball" ? [{ id: "how", label: "How it works" }] : []),
        { id: "products", label: "Our machines" },
        { id: "faq", label: "FAQs" },
        { id: "customers", label: "At a machine?" },
    ];

    const home = (
        <a
            href="#"
            aria-label="Boogie’s home"
            onClick={(e) => {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: scrollBehavior() });
            }}
        >
            <BrandMark />
        </a>
    );

    const cta = (
        <a
            href="#contact"
            onClick={(e) => handleSmoothScroll(e, "contact")}
            className="bg-gold-gradient rounded-full px-5 py-2.5 font-display text-lg font-bold tracking-wide text-[#121212] hover:brightness-105"
        >
            Get a machine
        </a>
    );

    /** The link is bigger than its icon, so it is easy to tap; the spacing around it makes up for that. */
    const socials = (size: string, tap: string) =>
        SOCIALS.map((s) => (
            <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label} className={cn("flex items-center justify-center opacity-80 hover:opacity-100", tap)}>
                <img src={s.icon} alt="" className={cn(size, "filter brightness-0 invert")} />
            </a>
        ));

    return (
        <header className="sticky top-0 z-50 w-full border-b border-[#2a2418] bg-[#121212]/92 px-6 py-3 backdrop-blur">
            <div className="mx-auto flex max-w-7xl items-center justify-between">
                {isMobile ? (
                    <>
                        {/* Hamburger Button */}
                        <button
                            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                            aria-label="Toggle navigation menu"
                            aria-expanded={isMobileMenuOpen}
                            aria-controls="mobile-menu"
                            className="relative z-50 flex h-10 w-10 items-center justify-center"
                        >
                            <span className={`absolute h-[2px] w-6 rounded bg-[#fad458] transition-all duration-300 ${isMobileMenuOpen ? "rotate-45" : "-translate-y-2"}`} />
                            <span className={`absolute h-[2px] w-6 rounded bg-[#fad458] transition-all duration-300 ${isMobileMenuOpen ? "opacity-0" : "opacity-100"}`} />
                            <span className={`absolute h-[2px] w-6 rounded bg-[#fad458] transition-all duration-300 ${isMobileMenuOpen ? "-rotate-45" : "translate-y-2"}`} />
                        </button>

                        <div className="absolute left-1/2 -translate-x-1/2">{home}</div>
                        <div className="w-10" />

                        {/* Mobile Menu Dropdown */}
                        {/* inert keeps the links out of the tab order and away from screen readers while it is closed. */}
                        <nav
                            id="mobile-menu"
                            inert={!isMobileMenuOpen}
                            className={cn(
                                "absolute left-0 top-full z-40 flex w-full flex-col items-center gap-8 overflow-hidden border-b border-[#2a2418] bg-[#121212] font-display text-xl font-semibold text-[#e9e4d6] transition-all duration-300 ease-in-out",
                                isMobileMenuOpen ? "visible max-h-[640px] py-6" : "invisible max-h-0 border-b-0 py-0",
                            )}
                        >
                            <div className="w-full px-6">
                                <div className="grid grid-cols-3 gap-3">
                                    {INDUSTRIES.map((ind) => (
                                        <button
                                            key={ind.id}
                                            type="button"
                                            onClick={() => {
                                                setIsMobileMenuOpen(false);
                                                setIndustry(ind.id);
                                            }}
                                            className={cn(
                                                "flex flex-col items-center gap-1 rounded-xl border p-3 text-sm font-semibold text-[#fefdd3] transition",
                                                currentIndustry === ind.id ? "border-[#fad458] bg-[#241f14]" : "border-[#2f2a20] bg-[#1c1c1c]",
                                            )}
                                        >
                                            {ind.icon}
                                            <span>{ind.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex w-full flex-col items-center gap-4">
                                {links.map((l) => (
                                    <a key={l.id} className="hover:text-[#fad458]" href={`#${l.id}`} onClick={(e) => handleSmoothScroll(e, l.id)}>
                                        {l.label}
                                    </a>
                                ))}
                            </div>
                            {cta}
                            <div className="flex items-center gap-x-8">{socials("size-7", "size-11")}</div>
                        </nav>
                    </>
                ) : (
                    // Desktop
                    <div className="flex w-full items-center justify-between gap-8">
                        {home}
                        <nav className="flex items-center gap-7 font-display text-lg font-semibold tracking-wide text-[#e9e4d6]">
                            {links.map((l) => (
                                <a key={l.id} className="hover:text-[#fad458]" href={`#${l.id}`} onClick={(e) => handleSmoothScroll(e, l.id)}>
                                    {l.label}
                                </a>
                            ))}
                            <span className="flex items-center -mx-2">{socials("size-5", "size-9")}</span>
                            {cta}
                        </nav>
                    </div>
                )}
            </div>
        </header>
    );
}
