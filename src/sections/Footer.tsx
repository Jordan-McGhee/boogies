export default function Footer() {
    return (
        <footer className="bg-background text-sm text-muted-foreground">
            <div className="bg-gold-gradient h-1" />
            <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-6 py-8 md:flex-row">
                <div>© {new Date().getFullYear()} Boogie's, Atlanta</div>
                <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">
                    <a href="https://www.instagram.com/boogies_atl/" target="_blank" rel="noopener noreferrer" className="py-1 text-primary hover:underline">Instagram</a>
                    <a href="https://www.facebook.com/61583851057888/" target="_blank" rel="noopener noreferrer" className="py-1 text-primary hover:underline">Facebook</a>
                    <a href="mailto:jordan@boogies-atl.com" className="py-1 text-primary hover:underline">jordan@boogies-atl.com</a>
                </div>
            </div>
        </footer>
    );
}
