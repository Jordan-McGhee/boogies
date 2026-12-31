// src/machines.ts
import type { Machine, MachineDetails, MachineWrap } from "@/types";

// mini-market images
import slim_side from "@/assets/machine-examples/mini-markets/slim-side.webp";
import slim_side_luxury from "@/assets/machine-examples/mini-markets/slim-side-luxury.webp";
import single_side from "@/assets/machine-examples/mini-markets/single-side.webp";
import single_side_luxury from "@/assets/machine-examples/mini-markets/single-side-luxury.webp";
import freeze_side from "@/assets/machine-examples/mini-markets/freeze-side.webp";
import freeze_side_luxury from "@/assets/machine-examples/mini-markets/freeze-side-luxury.webp";
import double_side from "@/assets/machine-examples/mini-markets/duo-side.webp";
import double_side_luxury from "@/assets/machine-examples/mini-markets/duo-side-luxury.webp";

// nicotine & tobacco images
import micro from "@/assets/machine-examples/nicotine/boogies-micro.webp";
import mini from "@/assets/machine-examples/nicotine/boogies-mini.webp";
import tower from "@/assets/machine-examples/nicotine/boogies-tower.webp";

// pickleball images
import rent_rally_15 from "@/assets/machine-examples/pickleball/rent-rally15.webp";
import rent_rally_30 from "@/assets/machine-examples/pickleball/rent-rally30.webp";
import serve_market from "@/assets/machine-examples/pickleball/serve-market.webp";

/* ------------------------------------------------------------------ */
/* Shared spec copy                                                    */
/* ------------------------------------------------------------------ */

// Mini market specs come from HaHa Vending's spec sheets (Mini 360 = Slim,
// Pro 542 = Single, Freezer 550 = Freeze, Ultra 1200 = Double).
const MINI_MARKET_CUSTOM_BRANDING =
    "Want it in your colors? Every mini market can be custom wrapped with your brand.";

const wrapsFor = (signature: string, luxury: string): MachineWrap[] => [
    { name: "Luxury", sub: "Black & gold", image: luxury, swatch: "#121212", ring: "#d4af37" },
    { name: "Signature", sub: "Boogie's purple", image: signature, swatch: "#9d4dff", ring: "#f67ceb" },
];

const miniMarketSpecs = (power: string, weight: string) => [
    { label: "Checkout", value: "AI vision, 99% accurate" },
    { label: "Payments", value: "Cards, Apple & Google Pay" },
    { label: "Power", value: power },
    { label: "Weight", value: weight },
    { label: "Doors", value: "Anti-fog glass" },
    { label: "Monitoring", value: "24/7 remote" },
];

// Nicotine & tobacco specs come from the VTM product pages (Micro = Mini Wall,
// Mini = Mega Wall 2.0, Tower = Slim Tower 2.0).
const NICOTINE_SELLS = ["Cigarette packs", "Nicotine pouch tins"];

const nicotineSpecs = (exit: string, power: string, security: string) => [
    { label: "Age check", value: "Scans ID barcode, 21+" },
    { label: "Payments", value: "Cards, Apple & Google Pay" },
    { label: "Pickup door", value: `${exit} wide` },
    { label: "Power", value: power },
    { label: "Monitoring", value: "24/7 over Wi-Fi or cellular" },
    { label: "Security", value: security },
];

/* ------------------------------------------------------------------ */
/* Mini markets                                                        */
/* ------------------------------------------------------------------ */

const slimDetails: MachineDetails = {
    blurb: "Our narrowest market. Full AI checkout in a footprint that fits almost anywhere.",
    stats: [
        { label: "Holds about", value: "252", sub: "drinks on 6 shelves" },
        { label: "Keeps it at", value: "32–50°F", sub: "refrigerated" },
        { label: "Storage", value: "13.9 cu ft", sub: "inside space" },
    ],
    dimensions: { w: '22.8"', d: '26"', h: '76"' },
    sells: ["Snacks & drinks", "Fitness & energy", "Health & beauty", "Tech & essentials"],
    specs: miniMarketSpecs("Standard outlet, ~2.0 kWh/day", "189.6 lb"),
    wraps: wrapsFor(slim_side, slim_side_luxury),
    customBranding: MINI_MARKET_CUSTOM_BRANDING,
};

const singleDetails: MachineDetails = {
    blurb: "One big door and plenty of room. Our everyday workhorse for offices, gyms and lobbies.",
    stats: [
        { label: "Holds about", value: "378", sub: "drinks on 6 shelves" },
        { label: "Keeps it at", value: "32–50°F", sub: "refrigerated" },
        { label: "Storage", value: "19.7 cu ft", sub: "inside space" },
    ],
    dimensions: { w: '29.5"', d: '25.6"', h: '79.5"' },
    sells: ["Snacks & drinks", "Fitness & energy", "Health & beauty", "Tech & essentials"],
    specs: miniMarketSpecs("Standard outlet, ~2.65 kWh/day", "270.1 lb"),
    wraps: wrapsFor(single_side, single_side_luxury),
    customBranding: MINI_MARKET_CUSTOM_BRANDING,
};

const freezeDetails: MachineDetails = {
    blurb: "Built for the frozen stuff. Ice cream, frozen treats and quick meals, kept rock solid.",
    stats: [
        { label: "Storage", value: "20 cu ft", sub: "on 6 shelves" },
        { label: "Keeps it at", value: "-8 to -1°F", sub: "frozen" },
        { label: "Weight", value: "329.6 lb", sub: "on locking casters" },
    ],
    dimensions: { w: '27.6"', d: '35.8"', h: '80.4"' },
    sells: ["Ice cream", "Frozen desserts", "Frozen meals"],
    specs: [
        { label: "Checkout", value: "AI vision, 99% accurate" },
        { label: "Payments", value: "Cards, Apple & Google Pay" },
        { label: "Power", value: "Standard outlet, ~8.3 kWh/day" },
        { label: "Doors", value: "Heated anti-fog door" },
        { label: "Monitoring", value: "24/7 remote" },
        { label: "Frame", value: "Aluminum alloy" },
    ],
    wraps: wrapsFor(freeze_side, freeze_side_luxury),
    customBranding: MINI_MARKET_CUSTOM_BRANDING,
};

const doubleDetails: MachineDetails = {
    blurb: "Two doors, twice the variety. Built for busy spots: tap in, grab what you want, and roll out.",
    stats: [
        { label: "Holds about", value: "756", sub: "drinks on 12 shelves" },
        { label: "Keeps it at", value: "32–50°F", sub: "refrigerated" },
        { label: "Storage", value: "39.9 cu ft", sub: "inside space" },
    ],
    dimensions: { w: '53.9"', d: '28"', h: '79.5"' },
    sells: ["Snacks & drinks", "Fitness & energy", "Health & beauty", "Tech & essentials"],
    specs: miniMarketSpecs("Standard outlet, ~6.2 kWh/day", "379.2 lb"),
    wraps: wrapsFor(double_side, double_side_luxury),
    customBranding: MINI_MARKET_CUSTOM_BRANDING,
};

export const mini_market_machines: Machine[] = [
    {
        name: "Slim",
        slug: "slim",
        industry: "mini-market",
        perk: "AI-Integrated",
        description:
            "A compact solution offering full AI-powered checkout in a smaller footprint. Better for tight fits!",
        images: [slim_side_luxury, slim_side],
        details: slimDetails,
    },
    {
        name: "Single",
        slug: "single",
        industry: "mini-market",
        perk: "AI-Integrated",
        description:
            "A streamlined single-column AI-enabled vending unit with smart tracking and fast grab-and-go access.",
        images: [single_side_luxury, single_side],
        details: singleDetails,
    },
    {
        name: "Freeze",
        slug: "freeze",
        industry: "mini-market",
        perk: "AI-Integrated",
        description:
            "A compact  machine designed for frozen food items. Perfect for quick meals and ice cream on the go!",
        images: [freeze_side_luxury, freeze_side],
        details: freezeDetails,
    },
    {
        name: "Double",
        slug: "double",
        industry: "mini-market",
        perk: "AI-Integrated",
        description:
            "A spacious, AI-powered double-column machine built for higher-traffic locations and broader product variety.",
        images: [double_side_luxury, double_side],
        details: doubleDetails,
    },
];

/* ------------------------------------------------------------------ */
/* Nicotine & tobacco                                                  */
/* ------------------------------------------------------------------ */

export const nicotine_machines: Machine[] = [
    {
        name: "Micro",
        slug: "micro",
        industry: "nicotine",
        perk: "ID-Verification",
        extra_info: "Wall-Mounted",
        description:
            "All the power of our bigger machines, packed into our smallest footprint. Built for the tightest of tight spaces.",
        images: [micro],
        details: {
            blurb: "Our smallest machine. It hangs on the wall, sips power, and still checks ID on every sale.",
            stats: [
                { label: "Holds up to", value: "72", sub: "packs in 8 rows" },
                { label: "Screen", value: '21.5"', sub: "touchscreen" },
                { label: "Weight", value: "66 lb", sub: "mounts on the wall" },
            ],
            dimensions: { w: '21.6"', d: '8.7"', h: '33.3"' },
            sells: NICOTINE_SELLS,
            specs: nicotineSpecs('3.9"', "Standard outlet, 50W", "Dual keyed locks"),
        },
    },
    {
        name: "Mini",
        slug: "mini",
        industry: "nicotine",
        perk: "ID-Verification",
        extra_info: "Wall-Mounted",
        description:
            "Best for venues where floor space is limited. Delivers a smooth, age-verified experience with cashless payments.",
        images: [mini],
        details: {
            blurb: "Big selection, zero floor space. A 32\" screen on the wall makes browsing easy, and every sale checks ID first.",
            stats: [
                { label: "Holds up to", value: "105", sub: "packs in 15 rows" },
                { label: "Screen", value: '32"', sub: "touchscreen" },
                { label: "Weight", value: "149 lb", sub: "mounts on the wall" },
            ],
            dimensions: { w: '23.6"', d: '14"', h: '40.5"' },
            sells: NICOTINE_SELLS,
            specs: nicotineSpecs('4.3"', "Standard outlet, 50W", "Key plus electronic lock"),
        },
    },
    {
        name: "Tower",
        slug: "tower",
        industry: "nicotine",
        perk: "ID-Verification",
        description:
            "Our highest-capacity machine. Features advanced age verification and a wider selection of products.",
        images: [tower],
        details: {
            blurb: "Our biggest machine, built for the rush. A 43\" touchscreen makes it easy to browse, and every sale checks ID first.",
            stats: [
                { label: "Holds up to", value: "288", sub: "packs in 24 rows" },
                { label: "Screen", value: '43"', sub: "touchscreen" },
                { label: "Weight", value: "294 lb", sub: "on locking wheels" },
            ],
            dimensions: { w: '33.5"', d: '23.2"', h: '72.8"' },
            sells: NICOTINE_SELLS,
            specs: nicotineSpecs('5.5"', "Standard outlet, 80W", "Triple locks, locking wheels"),
        },
    },
];

// Pickleball machines come from Vending Sport's catalog: Rent&Rally 15 =
// VendBox 15, Rent&Rally 30 = VendBox 30, Serve Market = Advanced S + Lockers.
// The catalog gives no dimensions, so the pop-up hides that section for now.
const pickleballSpecs = (extra: { label: string; value: string }[] = []) => [
    { label: "Payments", value: "Cashless: cards & phones" },
    { label: "Connection", value: "4G or Wi-Fi" },
    { label: "Monitoring", value: "Live inventory & sales" },
    { label: "Moves on", value: "Wheels" },
    ...extra,
];

const lockerRental = (lockers: number, blurb: string): MachineDetails => ({
    blurb,
    stats: [
        { label: "Rental lockers", value: String(lockers), sub: "paddle-sized" },
        { label: "Screen", value: '21.5"', sub: "touchscreen" },
        { label: "Payments", value: "Cashless", sub: "cards & phones" },
    ],
    sellsLabel: "What it rents",
    sells: ["Paddles"],
    specs: pickleballSpecs([{ label: "How it works", value: "Tap Rent, play, tap Return" }, { label: "Staffing", value: "None, fully self-serve" }]),
});

export const pickleball_machines: Machine[] = [
    {
        name: "Rent&Rally 15",
        slug: "rent&rally-15",
        industry: "pickleball",
        perk: "Rent & Return",
        description:
            "A compact, locker-based rental system with 15 slots available. Fully cashless & self-service.",
        images: [rent_rally_15],
        details: lockerRental(15, "A compact paddle rental wall for your courts. Players tap Rent, grab a paddle, and drop it back when they're done."),
    },
    {
        name: "Rent&Rally 30",
        slug: "rent&rally-30",
        industry: "pickleball",
        perk: "Rent & Return",
        description:
            "A high-capacity rental system with 30 lockers available. Built to support peak hours & high player volume.",
        images: [rent_rally_30],
        details: lockerRental(30, "Twice the lockers for busy courts. Built to keep up with peak hours and high player volume."),
    },
    {
        name: "Serve Market",
        slug: "serve-market",
        industry: "pickleball",
        perk: "Rent & Return",
        description:
            "A hybrid system combining 21 rental lockers with front-facing vending for other pickleball necessities.",
        images: [serve_market],
        details: {
            blurb: "Rentals and a pro shop in one. 21 paddle lockers on the side, plus a glass-front shop for everything else players need on court.",
            stats: [
                { label: "Rental lockers", value: "21", sub: "paddle-sized" },
                { label: "Shop slots", value: "54", sub: "6 shelves of 9" },
                { label: "Screen", value: '21.5"', sub: "touchscreen" },
            ],
            sellsLabel: "What it rents & sells",
            sells: ["Paddle rentals", "Balls & gear", "Court-side essentials"],
            specs: pickleballSpecs([{ label: "Shop door", value: "Full glass front" }, { label: "Staffing", value: "None, fully self-serve" }]),
        },
    },
];

// helpers
export const machineSlug = (m: Pick<Machine, "name" | "slug">) =>
    m.slug ?? m.name.toLowerCase().replace(/\s+/g, "-");

export const machinesByIndustry = {
    "mini-market": mini_market_machines,
    "nicotine": nicotine_machines,
    "pickleball": pickleball_machines,
} as const;

export const allMachines: Machine[] = [
    ...mini_market_machines,
    ...nicotine_machines,
    ...pickleball_machines,
];
