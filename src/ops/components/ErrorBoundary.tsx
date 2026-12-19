import { Component, type ReactNode } from "react"
import { RotateCw } from "lucide-react"
import { Button } from "@/ops/ui/button"

const RELOADED = "boogies-ops-chunk-reload"

/** A page that fails to load because a new version was deployed since this tab opened. */
const isStaleChunk = (e: unknown) =>
  /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|ChunkLoadError/i.test(String((e as Error)?.message ?? e))

/**
 * Keeps one broken screen from blanking the whole app. After a deploy, an open tab can ask
 * for page files that no longer exist; that case reloads once by itself.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown }

  static getDerivedStateFromError(error: unknown) { return { error } }

  componentDidCatch(error: unknown) {
    console.error(error)
    if (isStaleChunk(error) && !sessionStorage.getItem(RELOADED)) {
      sessionStorage.setItem(RELOADED, "1")
      window.location.reload()
    }
  }

  componentDidMount() { sessionStorage.removeItem(RELOADED) }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto flex min-h-[60svh] max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
        <h2 className="text-xl font-bold text-primary">Something went wrong</h2>
        <p className="text-sm text-muted-foreground">
          {isStaleChunk(this.state.error) ? "The app was updated since you opened it." : "This screen hit an error."} Anything you already submitted is saved.
        </p>
        <Button onClick={() => window.location.reload()}><RotateCw /> Reload</Button>
      </div>
    )
  }
}
