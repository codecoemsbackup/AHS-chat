import { lazy, Suspense } from "react";
import { Redirect, Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import AnnouncementNotice from "@/components/AnnouncementNotice";
import RuleSuggestionNotices from "@/components/RuleSuggestionNotices";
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
  if (isLoading) {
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
  if (!isAuthenticated && /^\/(?:server|dm|dms)(?:\/|$)/.test(pathname)) {
    return <Redirect to="/" />;
  }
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
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
