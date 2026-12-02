import { useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import ScramjetBrowserPanel from "@/components/ScramjetBrowserPanel";

export default function ScramjetBrowserPage() {
  const allowNavigationRef = useRef(false);

  useEffect(() => {
    if (window.top !== window.self) return;
    const warnBeforeClose = (event: BeforeUnloadEvent) => {
      if (allowNavigationRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeClose);
    return () => window.removeEventListener("beforeunload", warnBeforeClose);
  }, []);

  return (
    <main className="flex h-dvh flex-col overflow-hidden">
      <header className="flex items-center gap-3 border-b px-4 py-2">
        <Button variant="ghost" size="icon" asChild>
          <a
            href="/"
            aria-label="Return to chat"
            title="Return to chat"
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }
              allowNavigationRef.current = true;
            }}
          >
            <ArrowLeft className="h-4 w-4" />
          </a>
        </Button>
        <h1 className="text-sm font-semibold">Scramjet browser</h1>
      </header>
      <ScramjetBrowserPanel open />
    </main>
  );
}
