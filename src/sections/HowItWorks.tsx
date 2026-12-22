import { motion } from "framer-motion";
import { Smartphone, Sandwich, ShoppingBag, IdCard, MonitorSmartphone, Nfc } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { SectionProps } from "@/types";

type Step = { icon: LucideIcon; title: string; /** One entry per sentence; each starts on its own line. */ desc: string[] };

const STEPS: Record<string, { sub: string; steps: Step[] }> = {
    "mini-market": {
        sub: "Tap in, grab, roll out. Checkout takes care of itself.",
        steps: [
            { icon: Smartphone, title: "Tap to unlock", desc: ["Tap your card or phone on the reader and the door unlocks."] },
            { icon: Sandwich, title: "Grab what you want", desc: ["Curated snacks, drinks and more.", "AI cameras track what you take."] },
            { icon: ShoppingBag, title: "Close and go", desc: ["Shut the door and you’re charged automatically.", "No lines."] },
        ],
    },
    nicotine: {
        sub: "Age-verified and cashless, in three steps.",
        steps: [
            { icon: MonitorSmartphone, title: "Shop the screen", desc: ["Browse cigarettes and nicotine pouches on the touchscreen."] },
            { icon: IdCard, title: "Scan your ID", desc: ["Every sale needs an ID scan.", "21 and up only."] },
            { icon: Nfc, title: "Tap and enjoy", desc: ["Pay with card, Apple Pay or Google Pay and grab your pick."] },
        ],
    },
};

const container = { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.2 } } };
const item = { hidden: { opacity: 0, y: 40 }, visible: { opacity: 1, y: 0 } };

export default function HowItWorks({ currentIndustry }: SectionProps) {
    const content = STEPS[currentIndustry];
    if (!content) return null;

    return (
        <section id="how" className="mx-auto max-w-7xl">
            <h2 className="text-gold font-display text-5xl font-extrabold leading-none">How it works</h2>
            <p className="mb-12 mt-2 text-lg text-[#bdb5a2]">{content.sub}</p>
            <motion.div key={currentIndustry} className="grid gap-6 md:grid-cols-3" variants={container} initial="hidden" animate="visible">
                {content.steps.map(({ icon: Icon, title, desc }) => (
                    <motion.div
                        key={title}
                        variants={item}
                        className="flex flex-col items-center gap-5 rounded-2xl border border-[#2a2418] bg-[#1c1c1c] px-7 py-10 text-center"
                    >
                        <Icon className="size-16 text-[#e8b94a]" strokeWidth={1} />
                        <div className="gold-rule w-3/5" />
                        <p className="font-display text-3xl font-semibold text-[#e8c46a]">{title}</p>
                        <p className="max-w-xs leading-relaxed text-[#bdb5a2]">
                            {desc.map((sentence) => (
                                <span key={sentence} className="block">{sentence}</span>
                            ))}
                        </p>
                    </motion.div>
                ))}
            </motion.div>
        </section>
    );
}
