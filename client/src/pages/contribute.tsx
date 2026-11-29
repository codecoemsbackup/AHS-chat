import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ContributePage() {
  return (
    <main className="app-shell flex min-h-screen items-center justify-center px-4 py-8">
      <section className="w-full max-w-xl space-y-8 text-center">
        <Button asChild variant="ghost" className="mx-auto">
          <a href="/">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to AHS Chat
          </a>
        </Button>
        <h1 className="text-3xl font-bold sm:text-4xl">Stuff coming soon</h1>
      </section>
    </main>
  );
}
