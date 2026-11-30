import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RuleSuggestion } from "@shared/schema";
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

export default function RuleSuggestionNotices() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const reportedError = useRef(false);
  const noticeQuery = useQuery<RuleSuggestion[]>({
    queryKey: ["/api/rule-suggestions/notices"],
    enabled: isAuthenticated,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    if (noticeQuery.isError && !reportedError.current) {
      reportedError.current = true;
      toast({
        title: "Couldn't check rule suggestion decisions",
        description: "Refresh the page to try again.",
        variant: "destructive",
      });
    } else if (!noticeQuery.isError) {
      reportedError.current = false;
    }
  }, [noticeQuery.isError, toast]);
  const notices = noticeQuery.data ?? [];
  const dismiss = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/rule-suggestions/${id}/dismiss`, "POST", {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/rule-suggestions/notices"] }),
  });
  const notice = notices[0];
  if (!notice) return null;

  const title = notice.status === "denied"
    ? "Rule suggestion denied"
    : notice.status === "unapproved"
      ? "Rule suggestion unapproved"
    : notice.status === "approved_edited"
      ? "Rule suggestion approved with edits"
      : "Rule suggestion approved";

  return (
    <AlertDialog open onOpenChange={(open) => {
      if (!open && !dismiss.isPending) dismiss.mutate(notice.id);
    }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className="space-y-3 whitespace-pre-wrap break-words text-foreground">
            <span className="block"><strong>Reason:</strong> {notice.resolutionReason}</span>
            {notice.status === "approved_edited" && notice.approvedText && (
              <span className="block"><strong>Approved wording:</strong> {notice.approvedText}</span>
            )}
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
