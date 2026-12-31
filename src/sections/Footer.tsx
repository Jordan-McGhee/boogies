export default function Footer() {
    return (
        <footer className="bg-[#121212] text-sm text-[#9a927f]">
            <div className="bg-gold-gradient h-1" />
            <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-6 py-8 md:flex-row">
                <div>© {new Date().getFullYear()} Boogie's, Atlanta</div>
                <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">
                    <a href="https://www.instagram.com/boogies_atl/" target="_blank" rel="noopener noreferrer" className="py-1 text-[#fad458] hover:underline">Instagram</a>
                    <a href="https://www.facebook.com/61583851057888/" target="_blank" rel="noopener noreferrer" className="py-1 text-[#fad458] hover:underline">Facebook</a>
                    <a href="mailto:jordan@boogies-atl.com" className="py-1 text-[#fad458] hover:underline">jordan@boogies-atl.com</a>
                </div>
            </div>
        </footer>
    );
}
