import { useState } from "react";

import Navigation from "@/sections/Navigation";
import Hero from "@/sections/Hero";
import OurMachines from "@/sections/OurMachines";
import HowItWorks from "@/sections/HowItWorks";
import AtAMachine from "@/sections/AtAMachine";
import FAQ from "@/sections/FAQ";
import Contact from "@/sections/Contact";
import Footer from "@/sections/Footer";
import Motion from "@/components/Motion";
import { Toaster } from "@/components/ui/sonner";

// types
import type { Industry } from "@/types";

export default function BoogiesWebsite() {
  // State for active industry
  const [activeIndustry, setActiveIndustry] = useState<Industry>("mini-market");
  const props = { currentIndustry: activeIndustry, setIndustry: setActiveIndustry };

  return (
    <Motion>
      <div className="min-h-screen bg-background font-body text-foreground antialiased">
        <Navigation {...props} />

        <main>
          <div className="bg-rays">
            <Hero {...props} />
          </div>

          {activeIndustry !== "pickleball" && (
            <div className="bg-background px-6 py-20">
              <HowItWorks {...props} />
            </div>
          )}

          <div className="bg-rays px-6 py-20">
            <OurMachines {...props} />
          </div>

          <div className="border-y border-border bg-band px-6 py-16">
            <AtAMachine />
          </div>

          <div className="bg-background px-6 py-20">
            <FAQ {...props} />
          </div>

          <div className="border-t border-border bg-rays px-6 py-20">
            <Contact {...props} />
          </div>
        </main>

        <Footer />
      </div>
      <Toaster />
    </Motion>
  );
}
