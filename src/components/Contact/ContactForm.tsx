import { useState, useEffect } from "react";
import emailjs from "@emailjs/browser";
import { trackEvent } from "@/lib/analytics";

// ui imports
import { toast } from "sonner"
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

import MachineSelectionGrid from "@/components/Contact/MachineSelectionGrid";
// machine data
import { machinesByIndustry, machineSlug } from "@/machines";
import type { Industry } from "@/types";

type FieldName = "name" | "email" | "details";
type FieldErrors = Partial<Record<FieldName, string>>;

const FIELDS: FieldName[] = ["name", "email", "details"];

/** The message to show for a field, or undefined when its value is fine. */
function fieldError(name: FieldName, value: string): string | undefined {
    const text = value.trim();
    if (name === "name" && text.length <= 1) return "Name must be at least 2 characters long.";
    if (name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return "Please enter a valid email address.";
    if (name === "details" && (text.length < 10 || text.length > 500)) return "Details must be between 10 and 500 characters.";
    return undefined;
}

/** Ties a field to its error message for screen readers. */
const errorProps = (name: FieldName, error?: string) => ({
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `contact-${name}-error` : undefined,
});

function FieldError({ name, error }: { name: FieldName; error?: string }) {
    if (!error) return null;
    return (
        <p id={`contact-${name}-error`} role="alert" className="mt-1 text-sm italic text-[#fad458]">{error}</p>
    );
}

const normalizeMachineValue = (s?: string) => (s || "").toLowerCase().replace(/[-\s]+/g, "");

export default function ContactForm({ currentIndustry }: { currentIndustry?: Industry }) {
    // Build UI machines for the selected industry; prefer 'side' images when available
    const industryKey = currentIndustry ?? ("mini-market" as Industry);
    const sourceList = (machinesByIndustry as any)[industryKey] || [];
    type UIMachine = { name: string; value: string; img: string };
    const machines: UIMachine[] = sourceList.map((m: any) => ({
        name: m.name,
        value: machineSlug(m),
        img: String((m.images || []).find((s: string) => /side/i.test(s)) || (m.images && m.images[0]) || ""),
    }));

    // Prefill machine selection from the URL's ?machine= param, if present, on first render.
    const [formData, setFormData] = useState<{
        name: string;
        email: string;
        products: string[];
        details: string;
    }>(() => {
        const params = new URLSearchParams(window.location.search);
        const machineParam = params.get("machine");
        const match = machineParam
            ? machines.find((m: UIMachine) => normalizeMachineValue(m.value) === normalizeMachineValue(machineParam))
            : undefined;

        return {
            name: "",
            email: "",
            products: match ? [match.value] : [],
            details: "",
        };
    });

    const [sending, setSending] = useState(false);

    // Listen for machineSelected events, re-subscribing whenever industryKey (and therefore `machines`) changes.
    useEffect(() => {
        const handler = (e: Event) => {
            const value = (e as CustomEvent<string>).detail as string;
            if (!value) return;
            const match = machines.find((m: UIMachine) => normalizeMachineValue(m.value) === normalizeMachineValue(value));
            if (!match) return;

            setFormData((prev) => ({
                ...prev,
                products: Array.from(new Set([...prev.products, match.value])),
            }));
        };

        window.addEventListener("machineSelected", handler as EventListener);
        return () => window.removeEventListener("machineSelected", handler as EventListener);
    }, [industryKey]);

    const [errors, setErrors] = useState<FieldErrors>({});

    const handleChange = (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
    ) => {
        const name = e.target.name as FieldName;
        const { value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value }));
        // Once a field shows an error, clear it as soon as the entry is fixed.
        if (errors[name]) setErrors((prev) => ({ ...prev, [name]: fieldError(name, value) }));
    };

    const handleBlur = (
        e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>
    ) => {
        const name = e.target.name as FieldName;
        const { value } = e.target;
        setErrors((prev) => ({ ...prev, [name]: fieldError(name, value) }));
    };

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();

        const next: FieldErrors = {};
        for (const name of FIELDS) next[name] = fieldError(name, formData[name]);
        setErrors(next);

        const firstInvalid = FIELDS.find((name) => next[name]);
        if (firstInvalid) {
            document.getElementById(`contact-${firstInvalid}`)?.focus();
            return;
        }

        setSending(true);

        const templateParams = {
            name: formData.name,
            email: formData.email,
            details: formData.details,
            products: formData.products,
        };

        emailjs.send("service_s686vqu", "template_go0lu6i", templateParams, "Qlrkj9ClLXx1lmhUV").then(
            (response) => {
                console.log("SUCCESS!", response.status, response.text);
                trackEvent("lead_submit", { form_location: "contact-section" });
                toast.success("Your message has been sent! 🎉");

                setFormData({
                    name: "",
                    email: "",
                    products: [],
                    details: "",
                });
            },
            (error) => {
                console.log("FAILED...", error);
                trackEvent("lead_submit_error", { form_location: "contact-section" });
                toast.error("Something went wrong sending your message. Please try again.");
            }
        ).finally(() => {
            setSending(false);
        });
    };

    return (
        <form
            id="contact-form"
            onSubmit={handleSubmit}
            noValidate
            className="space-y-4 bg-[#1c1c1c] p-6 rounded-2xl border border-white/10"
        >
            {/* Name + Email */}
            <div className="flex flex-col md:flex-row gap-4">
                <div className="flex-1">
                    <Label htmlFor="contact-name" className="font-bold text-base">
                        Name <span className="text-[#fad458]">*</span>
                    </Label>
                    <Input
                        required
                        id="contact-name"
                        name="name"
                        autoComplete="name"
                        {...errorProps("name", errors.name)}
                        placeholder="Your full name"
                        value={formData.name}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        className="mt-3"
                    />
                    <FieldError name="name" error={errors.name} />
                </div>

                <div className="flex-1">
                    <Label htmlFor="contact-email" className="font-bold mb-1 text-base">
                        Email <span className="text-[#fad458]">*</span>
                    </Label>
                    <Input
                        required
                        type="email"
                        id="contact-email"
                        name="email"
                        autoComplete="email"
                        {...errorProps("email", errors.email)}
                        placeholder="you@example.com"
                        value={formData.email}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        className="mt-3"
                    />
                    <FieldError name="email" error={errors.email} />
                </div>
            </div>

            {/* Machine Select Cards */}
            <div role="group" aria-labelledby="contact-machines-label">
                <p id="contact-machines-label" className="text-base font-bold leading-none">
                    Which machine(s) are you interested in?
                </p>
                <MachineSelectionGrid
                    selectedProducts={formData.products}
                    setSelectedProducts={(products) =>
                        setFormData((prev) => ({ ...prev, products }))
                    }
                    machines={machines}
                />
            </div>

            {/* Details */}
            <div className="flex flex-col space-y-3">
                <Label htmlFor="contact-details" className="font-bold text-base">
                    Tell us about your space <span className="text-[#fad458]">*</span>
                </Label>
                <Textarea
                    required
                    id="contact-details"
                    name="details"
                    {...errorProps("details", errors.details)}
                    placeholder="Helpful information includes foot traffic, building type, and any specific needs or questions you have!"
                    value={formData.details}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    className="min-h-[130px] resize-none"
                />
                <FieldError name="details" error={errors.details} />
            </div>

            <Button type="submit" className="w-full mt-1" disabled={sending}>
                {sending ? "Sending..." : "Submit"}
            </Button>
        </form>
    );
}
