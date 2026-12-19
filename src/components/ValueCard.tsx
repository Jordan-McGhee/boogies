export default function ValueCard({ icon, title, desc, diffClass }: { icon: React.ReactNode; title: string; desc: string; diffClass?: string }) {
    return (
        <div className={`${diffClass ?? ""} flex items-start gap-4`}>
            <div className="shrink-0 text-[#fad458]">{icon}</div>
            <div>
                <h3 className="font-display text-xl font-bold text-[#fefdd3]">{title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-[#bdb5a2]">{desc}</p>
            </div>
        </div>
    );
}
