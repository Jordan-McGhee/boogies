export default function ValueCard({ icon, title, desc, diffClass }: { icon: React.ReactNode; title: string; desc: string; diffClass?: string }) {
    return (
        <div className={`${diffClass ?? ""} flex items-start gap-4`}>
            <div className="shrink-0 text-primary">{icon}</div>
            <div>
                <h3 className="font-display text-xl font-bold text-cream">{title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-sand">{desc}</p>
            </div>
        </div>
    );
}
