import type { ReactNode } from "react";
import { LazyMotion, MotionConfig, domAnimation } from "framer-motion";

/**
 * Wraps a public page. Movement is skipped when the visitor's device asks for reduced motion (fades stay),
 * and only the animation features the site uses are shipped: use `m.div`, not `motion.div`.
 */
export default function Motion({ children }: { children: ReactNode }) {
    return (
        <LazyMotion features={domAnimation} strict>
            <MotionConfig reducedMotion="user">{children}</MotionConfig>
        </LazyMotion>
    );
}
