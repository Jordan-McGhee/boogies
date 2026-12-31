import { DISPLAY } from "@/lib/brand";
import { m } from "framer-motion";
import {
    Accordion,
    AccordionItem,
    AccordionTrigger,
    AccordionContent,
} from "@/components/ui/accordion";

// type imports
import type { SectionProps } from "@/types";

export default function FAQ({ currentIndustry }: SectionProps) {
    return (
        <section id="faq" className="w-full max-w-7xl mx-auto">
            {/* Section Title */}
            <m.h2
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4 }}
                className="text-gold text-5xl mb-8 text-center lg:text-left"
                style={DISPLAY}
            >
                FAQs -{" "}
                {currentIndustry === "mini-market"
                    ? "Mini Markets"
                    : currentIndustry === "nicotine"
                        ? "Nicotine & Tobacco"
                        : "Pickleball Rentals"}
            </m.h2>

            {/* MINI MARKET FAQS */}
            {currentIndustry === "mini-market" && (
                <Accordion
                    type="single"
                    collapsible
                    className="space-y-2 bg-[#1c1c1c] border border-[#2a2418] p-6 rounded-2xl"
                >
                    {/* 1 — AI vs regular vending — Premium + practical */}
                    <AccordionItem value="mm-q1">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What’s the difference between AI and regular vending?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Instead of slowly punching buttons to grab snacks one at a time,
                            customers simply tap their phone or card, grab what they want, and
                            leave in less than a minute. The system updates their cart
                            automatically and handles checkout seamlessly at the end.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 2 — Do I have to pay anything to get a machine? — Friendly */}
                    <AccordionItem value="mm-q2">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Do I have to pay anything to get a machine?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            For a limited time, we’re waiving all placement and management
                            fees for new business customers that sign a site agreement. There
                            are no upfront costs or hidden fees. Reach out for a site visit
                            while this promo lasts!
                        </AccordionContent>
                    </AccordionItem>

                    {/* 3 — How soon can you install in Atlanta? — Flexible */}
                    <AccordionItem value="mm-q3">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            How soon can you install in Atlanta?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            We can install within 7 business days after your site is approved.
                            We schedule a quick walkthrough of the space and get a feel for
                            foot traffic, assess your needs, and finalize the machine
                            selection. The entire process takes around a week, but we can move
                            faster if needed.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 4 — What if something breaks? — Friendly */}
                    <AccordionItem value="mm-q4">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What if something breaks?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            You don’t have to lift a finger. If something goes wrong, we’re
                            notified immediately and handle the repair quickly, while updating
                            you throughout the process.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 5 — Can I choose what products go inside? — Friendly + demand-based */}
                    <AccordionItem value="mm-q5">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Can I choose what products go inside?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            We stock a diverse mix of snacks and drinks that work well in most
                            locations, but if there’s enough demand for specific items, we’re
                            happy to adjust the selection.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 6 — What locations qualify? — Simple */}
                    <AccordionItem value="mm-q6">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What locations qualify?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Any place where people regularly gather — offices, gyms,
                            apartments, coworking spaces, and more.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 7 — How much space do I need? — Detailed + friendly */}
                    <AccordionItem value="mm-q7">
                        <AccordionTrigger className="font-medium text-lg">
                            How much space do I need? What do the machines need to run?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Our machine dimensions are as follows:
                            <ul className="list-disc pl-6 py-4">
                                <li>
                                    <strong>Slim:</strong> 22.8" W × 26" D × 76" H
                                </li>
                                <li>
                                    <strong>Single:</strong> 29.5" W × 25.6" D × 79.5" H
                                </li>
                                <li>
                                    <strong>Freeze:</strong> 27.6" W × 35.8" D × 80.4" H
                                </li>
                                <li>
                                    <strong>Double:</strong> 53.9" W × 28" D × 79.5" H
                                </li>
                            </ul>
                            The machines require a standard power outlet. A Wi-Fi connection is
                            not necessary, but a plus if available.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 8 — What payment methods are supported? — Modern + detailed */}
                    <AccordionItem value="mm-q8">
                        <AccordionTrigger className="font-medium text-lg">
                            What payment methods are supported?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            We support tap-to-pay, Apple Pay, Google Pay, mobile wallets, chip
                            cards, debit cards, and credit cards. The machines will not accept
                            any cash payments.
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>
            )}

            {/* NICOTINE FAQS */}
            {currentIndustry === "nicotine" && (
                <Accordion
                    type="single"
                    collapsible
                    className="space-y-2 bg-[#1c1c1c] border border-[#2a2418] p-6 rounded-2xl"
                >

                    {/* 12 — Legal in Georgia */}
                    <AccordionItem value="t-q12">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Are nicotine and tobacco vending machines legal in Georgia?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Yes, but only under specific conditions. Georgia law allows age-restricted nicotine products to be sold from vending machines only in approved locations such as 21+ venues and bars. These machines must follow strict requirements around age verification, supervision, signage, and licensing. We only place machines in compliant venues and handle all legal and regulatory requirements for you.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 2 — Underage prevention */}
                    <AccordionItem value="t-q2">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            How do you prevent underage customers from using the machine?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Our machines come with ID scanners built-in. Customers scan the
                            barcode on the back of a valid, government-issued ID, and the
                            system quickly confirms they’re 21+ before allowing a purchase. If the age
                            check fails, the machine won’t vend.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 4 — Compliance + licensing + liability */}
                    <AccordionItem value="t-q4">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What about liability, licensing, and legal compliance?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Nicotine and tobacco vending is highly regulated, and we take care of all of it. Age verification, machine configuration, and operational setup are handled properly so you’re not left guessing or exposed. Each of our machines is fully licensed and insured to operate in Atlanta bars.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 10 — Bar value */}
                    <AccordionItem value="t-q10">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What’s in it for the venue?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            You earn a share of what the machine makes, paid monthly. We agree on the percentage with you before anything is installed, and every payment comes with a detailed sales report. Nicotine and tobacco vending is one of the highest-margin categories, and high-traffic bars often see exceptional performance, especially during late-night hours.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 1 — Cost */}
                    <AccordionItem value="t-q1">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Do I have to pay anything to get a machine?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Nope. There’s no cost to you. We handle the install, stocking,
                            software, monitoring, and maintenance. You’re adding a modern
                            amenity to your bar without extra work or upfront expense.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 13 — Approval + installation process */}
                    <AccordionItem value="t-q13">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What’s the process to get a machine approved and installed?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Once a venue expresses interest, we first confirm the location meets Georgia compliance requirements. From there, we finalize product selection, handle all licensing and machine configuration, and coordinate installation with minimal disruption to your operations. The entire process is managed by us end-to-end.
                        </AccordionContent>
                    </AccordionItem>


                    {/* 11 — Why bars
                    <AccordionItem value="t-q11">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What venues are best for these machines?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            These machines perform best in high-traffic nightlife venues such as bars, clubs, and lounges. Their late operating hours and social atmosphere attract a customer base that aligns perfectly with the products offered, ensuring consistent demand and strong sales performance, while limiting access to underage individuals.
                        </AccordionContent>
                    </AccordionItem> */}

                    {/* 5 — Operations */}
                    <AccordionItem value="t-q5">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Who handles restocking, maintenance, and repairs?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            We do. Machines are monitored remotely 24/7 and send alerts if
                            inventory runs low or anything needs attention. Then we will schedule a good cadence for restocking and maintenance that works around your schedule.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 3 — Space / dimensions */}
                    <AccordionItem value="t-q3">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            How much space does the machine take up?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Very little. We offer three options that work well in bar
                            environments:
                            <ul className="list-disc pl-6 py-4">
                                <li>
                                    <strong>Micro (wall-mounted):</strong> 21.6" W × 8.7" D × 33.3" H
                                </li>
                                <li>
                                    <strong>Mini (wall-mounted):</strong> 23.6" W × 14" D × 40.5" H
                                </li>
                                <li>
                                    <strong>Tower:</strong> 33.5" W × 23.2" D × 72.8" H
                                </li>
                            </ul>
                            Standard outlets. No special setup. The Micro squeezes into any space, the Mini covers everyday traffic, and the Tower handles the rush.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 6 — Bouncer / scheduled ID scan */}
                    <AccordionItem value="t-q6">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            If I already have a bouncer checking IDs, do customers still need
                            to scan their ID?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            If your venue is entirely 21+, we can configure the machine to skip the
                            ID scan step. However, if there’s any chance of underage patrons
                            being present, we recommend keeping the ID verification active for
                            each purchase to ensure compliance.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 7 — Product selection */}
                    <AccordionItem value="t-q7">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Can I choose which products are sold in my venue?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Yes. Our machines vend nicotine pouches and cigarettes, so let us know your preferred products and we can customize the selection for your venue.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 8 — Damage / durability */}
                    <AccordionItem value="t-q8">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What happens if someone tries to damage or misuse the machine?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            The machines are built for nightlife environments and are very
                            durable. Screen damage and vandalism are extremely rare based on
                            real-world data. But it's also Atlanta, and that's what we have insurance for.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 9 — Payments */}
                    <AccordionItem value="t-q9">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What payment methods are supported?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            All major credit and debit cards, Apple Pay, Google Pay, and
                            tap-to-pay. The machines are fully cashless, which keeps lines
                            short and transactions fast.
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>
            )}

            {/* PICKLEBALL FAQS (placeholder) */}
            {/* PICKLEBALL FAQS */}
            {currentIndustry === "pickleball" && (
                <Accordion
                    type="single"
                    collapsible
                    className="space-y-2 bg-[#1c1c1c] border border-[#2a2418] p-6 rounded-2xl"
                >

                    {/* 2 — Rentals + returns */}
                    <AccordionItem value="p-q2">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            How do the rentals and returns work?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Players rent equipment directly from the machine, take it to the court, and
                            return it back into the machine when finished. Everything is self-service and
                            tracked automatically.
                        </AccordionContent>
                    </AccordionItem>


                    {/* 4 — What’s included */}
                    <AccordionItem value="p-q4">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What’s included in the service?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            The service includes a pickleball rental machine, a mini market, all rental
                            gear, retail inventory, installation, monitoring, restocking, maintenance,
                            and ongoing management.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 5 — Player experience */}
                    <AccordionItem value="p-q5">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            How does this improve the player experience?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Players can grab gear or snacks instantly without waiting for staff, which
                            reduces friction, improves satisfaction, and keeps games moving smoothly.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 6 — Inventory + restocking */}
                    <AccordionItem value="p-q6">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Who handles stocking and restocking?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            We do. Inventory levels are monitored remotely, and restocking is handled
                            proactively based on real usage—no empty lockers or shelves.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 7 — Space + placement */}
                    <AccordionItem value="p-q7">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            How much space do the machines need?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            The machines are designed with compact footprints and can be placed in lobbies,
                            near courts, or other high-traffic areas. We’ll recommend the best layout during
                            a walkthrough.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 8 — Maintenance / issues */}
                    <AccordionItem value="p-q8">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What happens if something breaks or goes wrong?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            We’re notified automatically and handle repairs or servicing. You won’t need
                            to troubleshoot or coordinate anything.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 9 — Customization */}
                    <AccordionItem value="p-q9">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            Can the rental gear or products be customized?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            Yes. Equipment and product mixes can be tailored based on your facility type,
                            player level, and demand.
                        </AccordionContent>
                    </AccordionItem>

                    {/* 10 — Ideal locations */}
                    <AccordionItem value="p-q10">
                        <AccordionTrigger className="font-semibold text-xl text-[#fefdd3]">
                            What types of facilities is this best for?
                        </AccordionTrigger>
                        <AccordionContent className="text-lg text-[#bdb5a2]">
                            This works best in pickleball clubs, gyms, apartment communities, recreation
                            centers, and any location with consistent court usage and foot traffic.
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>
            )}

        </section>
    );
}
