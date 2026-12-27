import { cn } from "@/lib/utils";
import { motion } from "framer-motion";

import { CheckCircle, Wifi, Handshake, Clock, ShoppingBasket } from "lucide-react";
import { PickleballIcon, SmokingIcon } from "@/icons/icons";

import goldBoogie from "@/assets/boogies/gold-boogie-sm.webp";

// component imports
import ValueCard from "@/components/ValueCard";

// type imports
import type { SectionProps, IndustryButtonProps } from "@/types";

function IndustryButton({ industry, currentIndustry, setIndustry, icon, label, disabled }: IndustryButtonProps & { disabled?: boolean }) {
    const active = currentIndustry === industry;
    return (
        <button
            type="button"
            onClick={() => !disabled && setIndustry(industry)}
            aria-pressed={active}
            className={cn(
                "flex min-h-24 cursor-pointer select-none flex-col items-center justify-center gap-2 rounded-xl border p-4 transition-all",
                active ? "border-[#fad458] bg-[#241f14] shadow-[0_0_0_3px_rgba(250,212,88,0.12)]" : "border-[#2f2a20] bg-[#1c1c1c] hover:border-[#5c4a1e]",
                disabled && "cursor-not-allowed opacity-50",
            )}
            disabled={disabled}
        >
            {icon}
            <p className="font-display text-base font-semibold tracking-wide text-[#fefdd3]">{label}</p>
        </button>
    );
}

export default function Hero({ currentIndustry, setIndustry }: SectionProps) {
    return (
        <div className="flex w-full flex-col items-center">
            {/* Main Hero Area */}
            <div className="w-full overflow-hidden">
            <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-10 px-6 py-16 lg:flex-row lg:py-20">
                <motion.div
                    initial={{ opacity: 0, x: -50 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 1 }}
                    className="text-center lg:text-left"
                >
                    <h1 className="flex flex-col items-center font-display font-extrabold leading-[0.88] lg:items-start">
                        <span className="text-gold text-7xl md:text-8xl lg:text-[148px]">Boogie’s</span>
                        <span className="text-gold text-4xl font-bold md:text-6xl lg:text-[78px]">Mini Markets</span>
                    </h1>

                    <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#d8d1bf] md:text-xl">
                        Modern vending solutions across a growing range of industries. All machines are installed, stocked, and fully managed for you and your space.
                    </p>

                    <div className="flex flex-col gap-3 lg:justify-start">
                        <p className="mt-9 font-display text-xl font-semibold tracking-wide text-[#fad458]">The industries we serve</p>
                        <div className="grid max-w-xl grid-cols-3 gap-2 md:gap-3">
                            <IndustryButton
                                industry="mini-market"
                                currentIndustry={currentIndustry}
                                setIndustry={() => setIndustry("mini-market")}
                                icon={<ShoppingBasket className="size-7 text-[#fad458]" strokeWidth={1.3} />}
                                label="AI Mini Markets"
                            />
                            <IndustryButton
                                industry="pickleball"
                                currentIndustry={currentIndustry}
                                setIndustry={() => setIndustry("pickleball")}
                                icon={<PickleballIcon className="size-7 text-[#fad458]" strokeWidth={0.5} />}
                                label="Pickleball Vending"
                            />
                            <IndustryButton
                                industry="nicotine"
                                currentIndustry={currentIndustry}
                                setIndustry={() => setIndustry("nicotine")}
                                icon={<SmokingIcon className="size-7 text-[#fad458]" />}
                                label="Nicotine & Tobacco"
                            />
                        </div>
                    </div>
                </motion.div>

                {/* mascot */}
                <motion.div
                    initial={{ opacity: 0, x: 50 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.6 }}
                    className="relative flex justify-center"
                >
                    <div className="relative">
                        {/* Starburst centred on Boogie's disco ball (brand rule), turning slowly. */}
                        <div aria-hidden className="pointer-events-none absolute left-[41%] top-[45.5%] aspect-square w-[260%] -translate-x-1/2 -translate-y-1/2">
                            <div className="hero-rays size-full rounded-full" />
                        </div>
                        <div aria-hidden className="absolute left-[41%] top-[45.5%] aspect-square w-[110%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(250,212,88,0.22),rgba(250,212,88,0)_68%)]" />
                        <img src={goldBoogie} alt="Boogie, the gold disco-ball mascot" className="relative h-full w-64 object-contain lg:w-96" />
                    </div>
                </motion.div>
            </div>
            </div>
            <div className="bg-gold-gradient h-1.5 w-full" />

            {/* Value Icons Section */}
            <div className="w-full bg-[#191919]">
                <motion.div
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.6, delay: 0.2 }}
                    className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-7 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4"
                >
                    <ValueCard icon={<Clock className="size-8" strokeWidth={1.4} />} title="24/7 Remote Monitoring" desc="Smart inventory tracking ensures machines stay full." />
                    <ValueCard icon={<Wifi className="size-8" strokeWidth={1.4} />} title="Tap to Pay" desc="Fast, seamless checkout with modern cashless payments." />
                    <ValueCard icon={<Handshake className="size-8" strokeWidth={1.4} />} title="End-to-End Service" desc="Installation, restocking, and maintenance included." />
                    <ValueCard icon={<CheckCircle className="size-8" strokeWidth={1.4} />} title="Fully Licensed & Insured" desc="All the convenience with none of the liability." />
                </motion.div>
            </div>
        </div>
    );
}
