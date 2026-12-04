import { ArrowLeft, ArrowRight, ClipboardList, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import PendingSuggestionBadge from "@/components/PendingSuggestionBadge";
import { usePendingSuggestionCounts } from "@/hooks/usePendingSuggestionCounts";

export default function ContributePage() {
  const { counts, error } = usePendingSuggestionCounts();

  return (
    <main className="app-shell min-h-screen px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-8">
        <Button asChild variant="ghost">
          <a href="/">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to AHS Chat
          </a>
        </Button>

        <header className="space-y-2">
          <h1 className="text-3xl font-bold sm:text-4xl">Contribute</h1>
          <p className="text-muted-foreground">Choose how you’d like to help improve AHS Chat.</p>
        </header>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Couldn’t load pending suggestion counts.
          </p>
        )}

        <a
          href="/contribute/rules"
          className="glass-panel group flex items-center gap-4 rounded-xl p-5 transition-colors hover:border-primary/60 hover:bg-muted/40"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Contribute to the website</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              Share a rule idea for the owner to review.
            </span>
          </span>
          <PendingSuggestionBadge count={counts?.ruleSuggestions ?? 0} />
          <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </a>

        <a
          href="/contribute/suggestions"
          className="glass-panel group flex items-center gap-4 rounded-xl p-5 transition-colors hover:border-primary/60 hover:bg-muted/40"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Lightbulb className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Website suggestions</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              Suggest a feature or improvement for the owner to review.
            </span>
          </span>
          <PendingSuggestionBadge count={counts?.contributionSuggestions ?? 0} />
          <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </a>
      </div>
    </main>
  );
}
