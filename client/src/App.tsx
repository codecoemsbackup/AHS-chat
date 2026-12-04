import { lazy, Suspense, useEffect, useState } from "react";
import { Switch, Route } from "wouter";
import { apiRequest, queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import AnnouncementNotice from "@/components/AnnouncementNotice";
import RuleSuggestionNotices from "@/components/RuleSuggestionNotices";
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
import ContributionSuggestionNotices from "@/components/ContributionSuggestionNotices";

const LandingPage = lazy(() => import("@/pages/landing"));
const ChatPage = lazy(() => import("@/pages/chat"));
const ScramjetBrowserPage = lazy(() => import("@/pages/scramjet-browser"));
const LoginPage = lazy(() => import("@/pages/login"));
const SignupPage = lazy(() => import("@/pages/signup"));
const FeaturesPage = lazy(() => import("@/pages/features"));
const ContributePage = lazy(() => import("@/pages/contribute"));
const ContributeRulesPage = lazy(() => import("@/pages/contribute-rules"));
const ContributeSuggestionsPage = lazy(() => import("@/pages/contribute-suggestions"));

function PageLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <div className="text-center space-y-3">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-muted-foreground">Loading...</p>
      </div>
    </div>
  );
}

function Router() {
  const { isAuthenticated, isLoading } = useAuth();
  const isMainSite = window.location.origin === "https://ahs-chat.onrender.com";
  const isLegacySignupSite = window.location.origin === "https://ahs-chat-2d9a.onrender.com";

  useEffect(() => {
    if (isMainSite || isLoading) return;
    const redirectToMainSite = async () => {
      const destination = new URL("https://ahs-chat.onrender.com");
      destination.searchParams.set("redirectedFromOtherSite", "1");
      if (isLegacySignupSite) {
        destination.searchParams.set("requiresSignup", "1");
      } else if (isAuthenticated) {
        try {
          const { token } = await apiRequest("/api/auth/handoff", "POST", {});
          destination.hash = `authHandoff=${encodeURIComponent(token)}`;
        } catch (error) {
          console.error("Couldn't transfer sign-in to the main website", error);
          destination.searchParams.set("signInTransferFailed", "1");
        }
      }
      window.location.replace(destination.toString());
    };
    void redirectToMainSite();
  }, [isMainSite, isLegacySignupSite, isAuthenticated, isLoading]);

  if (isLoading || !isMainSite) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (window.location.pathname === "/features") {
    return <FeaturesPage />;
  }
  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
  if (pathname === "/contribute/suggestions") {
    return <ContributeSuggestionsPage />;
  }
  if (pathname === "/contribute/rules") {
    return <ContributeRulesPage />;
  }
  if (pathname === "/contribute") {
    return <ContributePage />;
  }

  return (
    <Switch>
      {isAuthenticated ? (
        <>
          <Route path="/browser" component={ScramjetBrowserPage} />
          <Route path="/" component={ChatPage} />
          <Route path="/server/:channel" component={ChatPage} />
          <Route path="/dms/:user" component={ChatPage} />
          <Route path="/groups/:groupChat" component={ChatPage} />
        </>
      ) : (
        <>
          <Route path="/login" component={LoginPage} />
          <Route path="/signup" component={SignupPage} />
          <Route path="/" component={LandingPage} />
        </>
      )}
    </Switch>
  );
}

function App() {
  const [showRedirectNotice, setShowRedirectNotice] = useState(false);
  const [requiresSignup, setRequiresSignup] = useState(false);
  const [signInTransferSucceeded, setSignInTransferSucceeded] = useState(false);
  const [signInTransferFailed, setSignInTransferFailed] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (
      url.origin === "https://ahs-chat.onrender.com" &&
      url.searchParams.get("redirectedFromOtherSite") === "1"
    ) {
      setShowRedirectNotice(true);
      const needsSignup = url.searchParams.get("requiresSignup") === "1";
      const transferFailed = url.searchParams.get("signInTransferFailed") === "1";
      const handoffToken = url.hash.match(/^#authHandoff=([a-f0-9]{64})$/i)?.[1];
      setRequiresSignup(needsSignup);
      setSignInTransferFailed(transferFailed);
      url.searchParams.delete("redirectedFromOtherSite");
      url.searchParams.delete("requiresSignup");
      url.searchParams.delete("signInTransferFailed");
      url.hash = "";
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
      if (handoffToken && !needsSignup) {
        void apiRequest("/api/auth/handoff/redeem", "POST", { token: handoffToken })
          .then((user) => {
            queryClient.setQueryData(["/api/auth/user"], user);
            setSignInTransferSucceeded(true);
          })
          .catch((error: unknown) => {
            console.error("Couldn't complete sign-in on the main website", error);
            setSignInTransferFailed(true);
          });
      }
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <ContributionSuggestionNotices />
        <AnnouncementNotice />
        <RuleSuggestionNotices />
        <Suspense fallback={<PageLoading />}>
          <Router />
        </Suspense>
        <AlertDialog open={showRedirectNotice} onOpenChange={setShowRedirectNotice}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>You’ve been redirected to the main website</AlertDialogTitle>
              <AlertDialogDescription>
                {requiresSignup
                  ? "You have to sign up on the main website to continue from the old 2d9a website."
                  : signInTransferSucceeded
                    ? "You were signed in on the previous website and are now signed in on the main website."
                    : signInTransferFailed
                      ? "We couldn't transfer your sign-in. Please sign in on the main website."
                      : "You were redirected because this is not the main AHS Chat website."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction onClick={() => setShowRedirectNotice(false)}>
                Continue
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
