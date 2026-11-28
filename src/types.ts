// machine types
export type Industry = "mini-market" | "nicotine" | "pickleball";
export type Perk = "AI-Integrated" | "ID-Verification" | "Rent & Return";

export interface MachineStat {
    label: string;
    value: string;
    sub?: string;
}

export interface MachineWrap {
    name: string;
    sub: string;
    image: string;
    swatch: string; // fill color for the swatch dot
    ring: string;   // ring color for the swatch dot
}

export interface MachineDetails {
    blurb: string;
    stats: MachineStat[]; // shown as equal-size tiles (keep to 3)
    dimensions?: { w: string; d: string; h: string }; // inches, e.g. '21.6"' (section hidden when missing)
    sells: string[];
    sellsLabel?: string; // defaults to "What it sells"
    specs?: { label: string; value: string }[];
    wraps?: MachineWrap[];
    customBranding?: string;
}

export interface Machine {
    name: string;
    slug?: string; // stable id for URLs and the contact form; defaults to a slug of name
    extra_info?: string;
    industry?: Industry;
    perk?: Perk;
    description: string;
    images: string[];
    details?: MachineDetails;
}

// prop types
export interface SectionProps {
    currentIndustry: Industry;
    setIndustry: (industry: Industry) => void;
}

export type IndustryButtonProps = {
    industry: string;
    currentIndustry: string;
    setIndustry: (industry: string) => void;
    icon: React.ReactNode;
    label: string;
};

export interface MachineCardProps {
    machine: Machine;
    onOpenDetails?: (machine: Machine) => void;
}

export interface MachinesCarouselProps {
    machines: Machine[];
    onOpenDetails?: (machine: Machine) => void;
}