import { machineSlug } from "@/machines";
import { scrollBehavior } from "@/lib/motion";
import type { Machine } from "@/types";

/** Preselect the machine in the contact form and scroll there (the card's old "Tell Me More" behavior). */
export function requestMachine(machine: Machine) {
    const slug = machineSlug(machine);

    const url = new URL(window.location.href);
    url.searchParams.set("machine", slug);
    url.searchParams.delete("details");
    window.history.replaceState({}, "", url.toString());

    window.dispatchEvent(new CustomEvent("machineSelected", { detail: slug }));

    const contactForm = document.getElementById("contact-form") || document.getElementById("contact");
    if (contactForm) {
        contactForm.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
        setTimeout(() => {
            const input = document.querySelector('#contact-form input[name="name"]') as HTMLInputElement | null;
            input?.focus();
        }, 600);
    }
}
