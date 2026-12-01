import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import ScramjetBrowserPanel from "@/components/ScramjetBrowserPanel";

export default function ScramjetBrowserPage() {
  return (
    <main className="flex h-dvh flex-col overflow-hidden">
      <header className="flex items-center gap-3 border-b px-4 py-2">
        <Button variant="ghost" size="icon" asChild>
          <a href="/" aria-label="Return to chat" title="Return to chat">
            <ArrowLeft className="h-4 w-4" />
          </a>
        </Button>
        <h1 className="text-sm font-semibold">Scramjet browser</h1>
      </header>
      <ScramjetBrowserPanel open />
    </main>
  );
}
