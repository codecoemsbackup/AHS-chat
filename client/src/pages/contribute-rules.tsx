import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RuleSuggestion } from "@shared/schema";
import { ArrowLeft, Check, Clock3, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";

type PendingSuggestion = RuleSuggestion & { username: string | null };
type ReviewStatus = "approved" | "approved_edited" | "denied";

function PendingSuggestionCard({ suggestion }: { suggestion: PendingSuggestion }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [approvedText, setApprovedText] = useState(suggestion.suggestion);
  const review = useMutation({
    mutationFn: (status: ReviewStatus) => apiRequest(
      `/api/rule-suggestions/${suggestion.id}`,
      "PATCH",
      { status, reason, approvedText: status === "approved_edited" ? approvedText : undefined },
    ),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/rule-suggestions/pending"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/rule-suggestions/mine"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/rules"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/suggestions/pending-count"] }),
    ]),
  });

  const submitReview = (status: ReviewStatus) => {
    if (!reason.trim() || (status === "approved_edited" && !approvedText.trim())) return;
    review.mutate(status);
  };

  return (
    <article className="space-y-4 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>Suggested by {suggestion.username || "Member"}</span>
        <time>{new Date(suggestion.createdAt).toLocaleString()}</time>
      </div>
      <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-sm">
        {suggestion.suggestion}
      </p>
      <label className="block space-y-1.5 text-sm font-medium">
        Reason (required)
        <Textarea
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Explain the decision to the person who suggested it"
          rows={2}
        />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Approved wording (only needed if editing)
        <Textarea
          value={approvedText}
          maxLength={2000}
          onChange={(event) => setApprovedText(event.target.value)}
          rows={3}
        />
      </label>
      {review.isError && (
        <p role="alert" className="text-sm text-destructive">
          {review.error instanceof Error ? review.error.message : "Couldn't review suggestion."}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={review.isPending || !reason.trim()} onClick={() => submitReview("approved")}>
          <Check className="mr-2 h-4 w-4" /> Approve
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={review.isPending || !reason.trim() || !approvedText.trim()}
          onClick={() => submitReview("approved_edited")}
        >
          Approve edited
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={review.isPending || !reason.trim()}
          onClick={() => submitReview("denied")}
        >
          <X className="mr-2 h-4 w-4" /> Deny
        </Button>
      </div>
    </article>
  );
}

export default function ContributeRulesPage() {
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [suggestion, setSuggestion] = useState("");
  const mine = useQuery<RuleSuggestion[]>({
    queryKey: ["/api/rule-suggestions/mine"],
    enabled: isAuthenticated,
  });
  const pending = useQuery<PendingSuggestion[]>({
    queryKey: ["/api/rule-suggestions/pending"],
    enabled: !!user?.isOwner,
  });
  const submit = useMutation({
    mutationFn: () => apiRequest("/api/rule-suggestions", "POST", { suggestion }),
    onSuccess: async () => {
      setSuggestion("");
      await queryClient.invalidateQueries({ queryKey: ["/api/rule-suggestions/mine"] });
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (suggestion.trim().length < 10) return;
    submit.mutate();
  };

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
          <h1 className="text-3xl font-bold sm:text-4xl">Suggest a rule</h1>
          <p className="text-muted-foreground">
            Share a rule idea for AHS Chat. The site owner will review it and send you a decision.
          </p>
        </header>

        {!isAuthenticated ? (
          <section className="glass-panel space-y-3 rounded-xl p-5">
            <p>Sign in to suggest a rule and receive updates about your suggestion.</p>
            <Button asChild><a href="/login">Sign in</a></Button>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="glass-panel space-y-4 rounded-xl p-5">
            <label className="block space-y-2 text-sm font-medium" htmlFor="rule-suggestion">
              Your suggestion
              <Textarea
                id="rule-suggestion"
                value={suggestion}
                onChange={(event) => setSuggestion(event.target.value)}
                placeholder="Describe the rule you think should be added..."
                maxLength={2000}
                minLength={10}
                rows={5}
                required
              />
            </label>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">{suggestion.length}/2000</span>
              <Button type="submit" disabled={submit.isPending || suggestion.trim().length < 10}>
                {submit.isPending ? "Submitting..." : "Submit suggestion"}
              </Button>
            </div>
            {submit.isError && (
              <p role="alert" className="text-sm text-destructive">
                {submit.error instanceof Error ? submit.error.message : "Couldn't submit suggestion."}
              </p>
            )}
            {submit.isSuccess && (
              <p role="status" className="text-sm text-primary">Your suggestion was submitted for review.</p>
            )}
          </form>
        )}

        {isAuthenticated && (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold">Your suggestions</h2>
            {mine.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading your suggestions...</p>
            ) : mine.isError ? (
              <p role="alert" className="text-sm text-destructive">Couldn't load your suggestions.</p>
            ) : mine.data?.length ? mine.data.map((item) => (
              <article key={item.id} className="glass-panel space-y-2 rounded-xl p-4">
                <p className="whitespace-pre-wrap break-words text-sm">{item.suggestion}</p>
                <p className="flex items-center gap-2 text-xs capitalize text-muted-foreground">
                  {item.status === "pending" ? <Clock3 className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                  {item.status.replaceAll("_", " ")}
                </p>
                {item.resolutionReason && (
                  <p className="whitespace-pre-wrap break-words text-sm"><strong>Reason:</strong> {item.resolutionReason}</p>
                )}
                {item.status === "approved_edited" && item.approvedText && (
                  <p className="whitespace-pre-wrap break-words text-sm"><strong>Approved wording:</strong> {item.approvedText}</p>
                )}
              </article>
            )) : (
              <p className="text-sm text-muted-foreground">You haven’t submitted any suggestions yet.</p>
            )}
          </section>
        )}

        {user?.isOwner && (
          <section className="space-y-4 border-t border-border pt-6">
            <h2 className="text-xl font-semibold">Pending suggestions</h2>
            {pending.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading pending suggestions...</p>
            ) : pending.isError ? (
              <p role="alert" className="text-sm text-destructive">Couldn't load pending suggestions.</p>
            ) : pending.data?.length ? pending.data.map((item) => (
              <PendingSuggestionCard key={item.id} suggestion={item} />
            )) : (
              <p className="text-sm text-muted-foreground">There are no pending suggestions.</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
