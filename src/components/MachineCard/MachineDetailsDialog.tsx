import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShieldPersonIcon, PickleballIcon } from "@/icons/icons";
import { requestMachine } from "@/lib/requestMachine";
import starburst from "@/assets/small-bg.png";

import type { Machine } from "@/types";

const INDUSTRY_LABEL: Record<string, string> = {
    "mini-market": "AI Mini Market",
    nicotine: "Nicotine & Tobacco",
    pickleball: "Pickleball",
};

interface MachineDetailsDialogProps {
    machine: Machine | null;
    onOpenChange: (open: boolean) => void;
}

export default function MachineDetailsDialog({ machine, onOpenChange }: MachineDetailsDialogProps) {
    // wrap choice is remembered per machine and starts on the first wrap for a newly opened one
    const [wrapPick, setWrapPick] = useState<{ machine?: string; index: number }>({ index: 0 });
    const wrapIndex = wrapPick.machine === machine?.name ? wrapPick.index : 0;
    const setWrapIndex = (index: number) => setWrapPick({ machine: machine?.name, index });

    const details = machine?.details;
    const wraps = details?.wraps ?? [];
    const image = wraps[wrapIndex]?.image ?? machine?.images[0];

    let perkIcon = null;
    if (machine?.perk === "AI-Integrated") perkIcon = <Zap className="size-5" />;
    else if (machine?.perk === "ID-Verification") perkIcon = <ShieldPersonIcon className="size-6" />;
    else if (machine?.perk === "Rent & Return") perkIcon = <PickleballIcon className="size-6" color="white" strokeWidth={0.5} />;

    return (
        <Dialog.Root open={!!machine} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-[#140824]/70 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
                <Dialog.Content
                    className="fixed z-50 inset-0 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[min(1000px,calc(100vw-48px))] md:max-h-[calc(100vh-48px)] overflow-y-auto bg-[#3e1e65] text-white md:rounded-3xl md:border md:border-white/10 shadow-2xl focus:outline-none"
                >
                    {machine && details && (
                        <div className="sticky top-0 z-10 flex justify-end px-4 pt-4 -mb-16 md:hidden pointer-events-none">
                            <Dialog.Close
                                className="pointer-events-auto size-11 rounded-full bg-[#3e1e65]/90 border border-white/25 flex items-center justify-center cursor-pointer shadow-lg"
                                aria-label="Close"
                            >
                                <X className="size-5" />
                            </Dialog.Close>
                        </div>
                    )}
                    {machine && details && (
                        <div className="flex flex-col md:flex-row">
                            {/* LEFT: photo + wraps */}
                            <div className="md:w-[400px] md:shrink-0 p-5 md:p-7 flex flex-col gap-4">
                                <div
                                    className="relative h-72 md:h-auto md:min-h-[440px] md:flex-1 rounded-2xl bg-[#9d4dff] bg-cover bg-center flex items-center justify-center p-6 overflow-hidden"
                                    style={{ backgroundImage: `url(${starburst})` }}
                                >
                                    <img
                                        key={image}
                                        src={image}
                                        alt={`Boogie's ${machine.name}${wraps[wrapIndex] ? ` in the ${wraps[wrapIndex].name} wrap` : ""}`}
                                        className="max-h-full max-w-full object-contain drop-shadow-xl md:max-h-[420px]"
                                    />
                                </div>

                                {wraps.length > 0 && (
                                    <div className="flex flex-col gap-2.5">
                                        <p className="text-sm font-semibold">Choose a wrap</p>
                                        <div className="grid grid-cols-2 gap-2.5">
                                            {wraps.map((w, i) => (
                                                <button
                                                    key={w.name}
                                                    type="button"
                                                    aria-pressed={wrapIndex === i}
                                                    onClick={() => setWrapIndex(i)}
                                                    className={`min-h-14 px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-left cursor-pointer transition ${wrapIndex === i ? "bg-white/15 ring-2 ring-white" : "bg-white/5 border border-white/20 hover:bg-white/10"}`}
                                                >
                                                    <span
                                                        className="size-7 shrink-0 rounded-full border-[3px]"
                                                        style={{ backgroundColor: w.swatch, borderColor: w.ring }}
                                                        aria-hidden="true"
                                                    />
                                                    <span className="flex flex-col">
                                                        <span className="text-sm font-semibold">{w.name}</span>
                                                        <span className="text-xs text-white/70">{w.sub}</span>
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                        {details.customBranding && (
                                            <p className="text-sm text-white/80 leading-relaxed">
                                                <span className="font-semibold text-[#f67ceb]">Custom branding: </span>
                                                {details.customBranding}
                                            </p>
                                        )}
                                    </div>
                                )}

                                {!wraps.length && machine.perk && (
                                    <div className="flex items-center gap-2 text-sm text-white/80">
                                        {perkIcon}
                                        <span>{machine.perk}{machine.industry === "nicotine" ? " · 21+ only" : ""}</span>
                                    </div>
                                )}
                            </div>

                            {/* RIGHT: details */}
                            <div className="flex-1 min-w-0 px-5 pb-6 md:pl-2 md:pr-9 md:pt-8 md:pb-7 flex flex-col gap-5">
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex flex-col gap-1.5">
                                        <span className="text-xs font-semibold tracking-widest uppercase text-white/65">
                                            {INDUSTRY_LABEL[machine.industry ?? ""] ?? ""}
                                        </span>
                                        <Dialog.Title className="text-3xl sm:text-4xl text-[#f67ceb] font-display tracking-wide">
                                            Boogie&apos;s {machine.name}
                                            {machine.extra_info && (
                                                <span className="ml-2 text-base font-sans font-semibold tracking-normal text-white/75">({machine.extra_info})</span>
                                            )}
                                        </Dialog.Title>
                                    </div>
                                    <Dialog.Close
                                        className="hidden md:flex size-11 shrink-0 rounded-full border border-white/20 bg-white/5 hover:bg-white/15 items-center justify-center cursor-pointer"
                                        aria-label="Close"
                                    >
                                        <X className="size-5" />
                                    </Dialog.Close>
                                </div>

                                <Dialog.Description className="-mt-3 text-base leading-relaxed text-white/85 font-sub">
                                    {details.blurb}
                                </Dialog.Description>

                                {/* headline stats: equal tiles */}
                                <div className="grid grid-cols-3 gap-3">
                                    {details.stats.map((s) => (
                                        <div key={s.label} className="rounded-2xl bg-white/[0.07] px-2 py-3 sm:px-4 flex flex-col items-center sm:items-start text-center sm:text-left gap-1">
                                            <span className="text-xs text-white/70">{s.label}</span>
                                            <span className="text-base min-[380px]:text-lg sm:text-2xl font-bold leading-tight whitespace-nowrap">{s.value}</span>
                                            {s.sub && <span className="text-xs text-white/70">{s.sub}</span>}
                                        </div>
                                    ))}
                                </div>

                                {/* dimensions: equal tiles with W / D / H letters */}
                                {details.dimensions && (
                                <div className="flex flex-col gap-2.5">
                                    <p className="text-sm font-semibold">Dimensions</p>
                                    <div className="grid grid-cols-3 gap-3">
                                        {([
                                            ["W", "Width", details.dimensions!.w],
                                            ["D", "Depth", details.dimensions!.d],
                                            ["H", "Height", details.dimensions!.h],
                                        ] as const).map(([letter, label, value]) => (
                                            <div key={letter} className="rounded-2xl bg-white/[0.07] px-2 py-3 sm:px-4 flex flex-col sm:flex-row items-center gap-2 sm:gap-3 text-center sm:text-left">
                                                <span
                                                    className="size-8 sm:size-9 shrink-0 rounded-lg bg-[#f67ceb] text-[#3e1e65] font-bold flex items-center justify-center"
                                                    aria-hidden="true"
                                                >
                                                    {letter}
                                                </span>
                                                <span className="flex flex-col items-center sm:items-start">
                                                    <span className="text-base min-[380px]:text-lg sm:text-xl font-bold leading-tight whitespace-nowrap">{value}</span>
                                                    <span className="text-xs text-white/70">{label}</span>
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                )}

                                {/* what it sells */}
                                <div className="flex flex-col gap-2.5">
                                    <p className="text-sm font-semibold">{details.sellsLabel ?? "What it sells"}</p>
                                    <div className="flex flex-wrap gap-2">
                                        {details.sells.map((item) => (
                                            <span key={item} className="px-3 py-1.5 rounded-full bg-[#f67ceb]/15 border border-[#f67ceb]/45 text-sm">
                                                {item}
                                            </span>
                                        ))}
                                    </div>
                                </div>

                                {/* spec list */}
                                {details.specs && details.specs.length > 0 && (
                                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-7 text-sm">
                                    {details.specs.map((s) => (
                                        <div key={s.label} className="flex justify-between gap-3 py-2.5 border-b border-white/10">
                                            <dt className="text-white/70">{s.label}</dt>
                                            <dd className="font-semibold text-right">{s.value}</dd>
                                        </div>
                                    ))}
                                </dl>
                                )}

                                <div className="mt-auto flex flex-col gap-2 pt-1">
                                    <Button
                                        variant="pink"
                                        className="w-full h-12 text-base rounded-xl"
                                        onClick={() => {
                                            onOpenChange(false);
                                            requestMachine(machine);
                                        }}
                                    >
                                        Get this machine
                                    </Button>
                                    <p className="text-xs text-white/60">No cost to your venue. We install, stock and maintain it.</p>
                                </div>
                            </div>
                        </div>
                    )}
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
