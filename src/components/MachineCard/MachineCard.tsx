import { useState } from "react";
import { m } from "framer-motion";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Zap } from "lucide-react";
import { PickleballIcon, ShieldPersonIcon } from "@/icons/icons";

// types import
import type { MachineCardProps } from "@/types";
import { requestMachine } from "@/lib/requestMachine";

export default function MachineCard({ machine, onOpenDetails }: MachineCardProps) {
    const { name, description, images, perk, extra_info } = machine;
    const hasDetails = !!machine.details && !!onOpenDetails;
    const [index, setIndex] = useState(0);

    let perkIcon = null;
    if (perk === "AI-Integrated") {
        perkIcon = <Zap className="size-5" />;
    } else if (perk === "ID-Verification") {
        perkIcon = <ShieldPersonIcon className=" size-7" />;
    } else if (perk === "Rent & Return") {
        perkIcon = <PickleballIcon className=" size-7" color="white" strokeWidth={0.5}/>;
    }

    return (
        <Card className="p-5 w-[300px] md:w-[320px] bg-[#1c1c1c] rounded-2xl shadow-xl border border-[#2a2418] text-[#e9e4d6]">

            {/* IMAGE CAROUSEL */}
            <div
                className="w-full relative h-56 mb-4 rounded-lg overflow-hidden bg-[#161616] bg-[radial-gradient(ellipse_at_50%_85%,rgba(250,212,88,0.16),rgba(0,0,0,0)_65%)]"
            >
                {/* Image indicators (vertical) — show when there are 2+ images */}
                {images && images.length >= 2 && (
                    <div className="absolute top-1.5 right-1.5 flex flex-col z-20">
                        {[
                            '#121212', // first: Luxury wrap
                            '#773ac1', // second: Signature purple
                            '#e1e1e1', // third
                        ].slice(0, Math.min(3, images.length)).map((color, i) => (
                            <button
                                key={i}
                                type="button"
                                onClick={() => setIndex(i)}
                                aria-label={`Show image ${i + 1} of ${name}`}
                                aria-pressed={index === i}
                                className="flex size-6 cursor-pointer items-center justify-center rounded-full"
                            >
                                {/* The button is a 24px tap target around a smaller dot. */}
                                <span
                                    className={`rounded-full transition-transform border border-white/30 ${index === i ? 'ring-2 ring-[#fad458] scale-105' : ''}`}
                                    style={{
                                        width: index === i ? 14 : 12,
                                        height: index === i ? 14 : 12,
                                        backgroundColor: color,
                                    }}
                                />
                            </button>
                        ))}
                    </div>
                )}

                {hasDetails && (
                    <button
                        type="button"
                        onClick={() => onOpenDetails?.(machine)}
                        aria-label={`See details for ${name}`}
                        className="absolute inset-0 z-10 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    />
                )}

                <m.img
                    key={index}
                    src={images[index] ?? images[0]}
                    alt={name}
                    loading="lazy"
                    className="w-full h-full object-contain p-3 shadow-xl"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.3 }}
                />

                
            </div>
            
            {/* PERK BADGE */}
            <div className="flex items-center space-x-2 mb-2 text-[#fad458]">
                {perkIcon}
                <span className="text-sm">{perk}</span>
            </div>

            {/* MACHINE NAME */}
            <p className="text-3xl my-1 text-left text-[#fefdd3] font-display font-bold">
                <span>{name}</span> <span className="text-sm text-[#bdb5a2] font-sans font-semibold normal-case tracking-normal">{extra_info ? `(${extra_info})` : null}</span>
            </p>


            {/* DESCRIPTION */}
            <p className="text-[#bdb5a2] text-[15px] mb-4 text-left font-sub leading-relaxed">
                {description}
            </p>

            {/*  BUTTON */}
            <Button
                variant="pink"
                className="w-full"
                onClick={() => (hasDetails ? onOpenDetails?.(machine) : requestMachine(machine))}
            >
                Tell Me More
            </Button>
        </Card>
    );
}
