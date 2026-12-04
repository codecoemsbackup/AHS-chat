import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";

export interface PendingSuggestionCounts {
  ruleSuggestions: number;
  contributionSuggestions: number;
  total: number;
}

export function usePendingSuggestionCounts() {
  const { user } = useAuth();
  const query = useQuery<PendingSuggestionCounts>({
    queryKey: ["/api/suggestions/pending-count"],
    enabled: !!user?.isOwner,
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  return {
    counts: user?.isOwner ? query.data : undefined,
    error: user?.isOwner && query.isError ? query.error : null,
  };
}
