import { DISPLAY } from "@/lib/brand";
import { useCallback, useEffect, useState } from "react";
import MachinesCarousel from "@/components/MachineCard/MachineCardCarousel";
import MachineDetailsDialog from "@/components/MachineCard/MachineDetailsDialog";
import type { Machine, SectionProps } from "@/types";

import { allMachines, machineSlug, mini_market_machines, nicotine_machines, pickleball_machines } from "@/machines";

// The open pop-up is mirrored in ?details=<slug> so a machine's details can be shared as a link.
const setDetailsParam = (slug: string | null) => {
    const url = new URL(window.location.href);
    if (slug) url.searchParams.set("details", slug);
    else url.searchParams.delete("details");
    window.history.replaceState({}, "", url.toString());
};

export default function OurMachines({ currentIndustry, setIndustry }: SectionProps) {

    // decide which machines to show
    const machinesToShow: Machine[] = currentIndustry === "mini-market" ?
        mini_market_machines
        : currentIndustry === "nicotine"
            ? nicotine_machines
            : pickleball_machines;

    // open from a shared link (?details=<slug>) on first load
    const [openMachine, setOpenMachine] = useState<Machine | null>(() => {
        const slug = new URLSearchParams(window.location.search).get("details");
        return (slug && allMachines.find((m) => m.details && machineSlug(m) === slug)) || null;
    });

    // ...and switch to that machine's industry so the page behind it matches
    useEffect(() => {
        if (openMachine?.industry && openMachine.industry !== currentIndustry) setIndustry(openMachine.industry);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const openDetails = useCallback((machine: Machine) => {
        setOpenMachine(machine);
        setDetailsParam(machineSlug(machine));
    }, []);

    const handleOpenChange = useCallback((open: boolean) => {
        if (open) return;
        setOpenMachine(null);
        setDetailsParam(null);
    }, []);

    return (
        <section id="products" className="text-center lg:text-left max-w-7xl mx-auto">
            <h2 className="text-gold text-5xl mb-2" style={DISPLAY}>Our machines</h2>
            <p className="mb-10 text-lg text-[#bdb5a2]">{currentIndustry === "mini-market" ? "Shown in our Luxury wrap. Every mini market can be custom wrapped." : "Installed, stocked and managed by us."}</p>

            <MachinesCarousel key={currentIndustry} machines={machinesToShow} onOpenDetails={openDetails} />

            <MachineDetailsDialog machine={openMachine} onOpenChange={handleOpenChange} />
        </section>
    );
}
