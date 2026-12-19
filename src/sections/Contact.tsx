import { DISPLAY } from "@/lib/brand";
import ContactForm from "@/components/Contact/ContactForm";
import { Clock, Handshake, Mail } from "lucide-react";

// type imports
import type { SectionProps } from "@/types";

export default function Contact({ currentIndustry }: SectionProps) {

    const INSTALL_TIMELINES: Record<string, string> = {
        pickleball: "2 months",
        "mini-market": "5-7 business days",
        nicotine: "3-4 weeks",
    };

    return (
        <section id="contact" className="max-w-7xl mx-auto">
            <h2 className="text-gold text-5xl mb-10 text-center lg:text-left" style={DISPLAY}>Get in touch</h2>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
                {/* LEFT — CONTACT FORM */}
                <section id="contact-section">
                    <ContactForm currentIndustry={currentIndustry} />
                </section>

                {/* RIGHT SIDE PANELS */}

                <div className="hidden lg:block">

                    <div className="flex flex-col justify-center space-y-6">
                        <div className="p-6 rounded-2xl bg-[#1c1c1c] border border-[#2a2418] text-[#d8d1bf]">
                            <div className="flex gap-x-1 mb-1">
                                <Handshake className="w-6 h-6 text-[#fad458] mr-2" />
                                <p className="text-2xl mb-2 text-[#fad458]" style={DISPLAY}>Why Choose Boogie's?</p>
                            </div>
                            <ul className="space-y-4 text-[#d8d1bf] font-medium text-lg">
                                {/* <li>
                                    <span className="text-[#fad458]">•</span> Limited Time 100% free placement & maintenance
                                </li> */}
                                <li>
                                    <span className="text-[#fad458]">•</span> End-to-End Service from Installation to Stocking & Management
                                </li>
                                {/* <li>
                                    <span className="text-[#fad458]">•</span> Free, hands-off amenity for your guests
                                </li> */}
                                <li>
                                    <span className="text-[#fad458]">•</span> Remote Monitoring & Smarter Restocking
                                </li>
                                <li>
                                    <span className="text-[#fad458]">•</span> Fully Licensed & Insured
                                </li>
                            </ul>
                        </div>

                        <div className="p-6 rounded-2xl bg-[#1c1c1c] border border-[#2a2418] text-[#d8d1bf]">
                            <div className="flex gap-x-1 mb-1">
                                <Clock className="w-6 h-6 text-[#fad458] mr-2" />
                                <p className="text-2xl text-[#fad458]" style={DISPLAY}>Need a Machine Fast?</p>
                            </div>
                            <p className="font-medium">
                                Typical install time in the Atlanta area:{" "}
                                <span className="font-semibold text-[#fefdd3]">
                                    {INSTALL_TIMELINES[currentIndustry]}
                                </span>
                            </p>
                        </div>

                        <div className="p-6 rounded-2xl bg-[#1c1c1c] border border-[#2a2418] text-[#d8d1bf]">
                            <div className="flex gap-x-1 mb-1">
                                <Mail className="w-6 h-6 text-[#fad458] mr-2" />
                                <p className="text-2xl text-[#fad458]" style={DISPLAY}>Want to reach out on your terms?</p>
                            </div>
                            <p className="font-medium">
                                Reach out to us anytime at <a href="mailto:jordan@boogies-atl.com" className="font-semibold text-[#fefdd3] hover:underline">jordan@boogies-atl.com</a> and we will get back to you within 1-2 business days.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
