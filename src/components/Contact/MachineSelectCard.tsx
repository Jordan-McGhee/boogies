import { cn } from "@/lib/utils";
import { HelpCircle } from "lucide-react";

interface MachineSelectCardProps {
    name: string;
    value: string;
    img: string;
    selected: boolean;
    onClick: () => void;
}

export default function MachineSelectCard({
    name,
    img,
    selected,
    onClick,
}: MachineSelectCardProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            className={cn(
                "p-3 rounded-xl border transition-all flex flex-col items-center gap-2 bg-[#1c1c1c] hover:bg-[#121212] border border-[#3a3326] shadow-md",
                "cursor-pointer select-none",
                selected ? "border-none ring-1 ring-[#fad458] bg-[#121212] border border-[#3a3326]" : "border-white/10"
            )}
        >
            <div className="w-14 h-14 relative flex items-center justify-center">
                {img === "" ? (
                    <HelpCircle className="text-[#fad458] w-full h-full" />
                ) : (
                    <img
                        src={img}
                        alt=""
                        loading="lazy"
                        className="w-full h-full object-contain"
                    />
                )}
            </div>

            <p className="text-lg text-[#fefdd3] text-center font-display font-bold">{name}</p>
        </button>
    );
}
