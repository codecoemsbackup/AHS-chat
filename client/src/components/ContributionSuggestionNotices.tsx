import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ContributionSuggestion } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/useAuth";

export default function ContributionSuggestionNotices() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const reportedError = useRef(false);
  const noticeQuery = useQuery<ContributionSuggestion[]>({
    queryKey: ["/api/contribution-suggestions/notices"],
    enabled: isAuthenticated,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (noticeQuery.isError && !reportedError.current) {
      reportedError.current = true;
      toast({
        title: "Couldn't check website suggestion decisions",
        description: "Refresh the page to try again.",
        variant: "destructive",
      });
    } else if (!noticeQuery.isError) {
      reportedError.current = false;
    }
  }, [noticeQuery.isError, toast]);

  const dismiss = useMutation({
    mutationFn: (id: string) => apiRequest(
      `/api/contribution-suggestions/${id}/dismiss`,
      "POST",
      {},
    ),
    onSuccess: () => queryClient.invalidateQueries({
      queryKey: ["/api/contribution-suggestions/notices"],
    }),
  });
  const notice = noticeQuery.data?.[0];
  if (!notice) return null;

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !dismiss.isPending) dismiss.mutate(notice.id);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Website suggestion {notice.status}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-3 whitespace-pre-wrap break-words text-foreground">
            <span className="block"><strong>Your suggestion:</strong> {notice.suggestion}</span>
            <span className="block"><strong>Reason:</strong> {notice.resolutionReason}</span>
            {dismiss.isError && (
              <span className="block text-destructive">
                Couldn’t save that you’ve seen this decision. Try again.
              </span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction
            disabled={dismiss.isPending}
            onClick={(event) => {
              event.preventDefault();
              dismiss.mutate(notice.id);
            }}
          >
            {dismiss.isPending ? "Saving..." : "Got it"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
