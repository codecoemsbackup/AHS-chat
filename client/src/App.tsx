import { useEffect, useState } from "react";
import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import AnnouncementNotice from "@/components/AnnouncementNotice";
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
import LandingPage from "@/pages/landing";
import ChatPage from "@/pages/chat";
import LoginPage from "@/pages/login";
import SignupPage from "@/pages/signup";
import FeaturesPage from "@/pages/features";

function Router() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const isMainSite = window.location.origin === "https://ahs-chat.onrender.com";

  useEffect(() => {
    if (isMainSite || isLoading) return;
    const destination = new URL("https://ahs-chat.onrender.com");
    destination.searchParams.set("redirectedFromOtherSite", "1");
    if (isAuthenticated) destination.searchParams.set("wasLoggedIn", "1");
    window.location.replace(destination.toString());
  }, [isMainSite, isAuthenticated, isLoading]);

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

  return (
    <Switch>
      {isAuthenticated ? (
        <>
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
  const [wasLoggedInBeforeRedirect, setWasLoggedInBeforeRedirect] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (
      url.origin === "https://ahs-chat.onrender.com" &&
      url.searchParams.get("redirectedFromOtherSite") === "1"
    ) {
      setShowRedirectNotice(true);
      setWasLoggedInBeforeRedirect(url.searchParams.get("wasLoggedIn") === "1");
      url.searchParams.delete("redirectedFromOtherSite");
      url.searchParams.delete("wasLoggedIn");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <AnnouncementNotice />
        <Router />
        <AlertDialog open={showRedirectNotice} onOpenChange={setShowRedirectNotice}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>You’ve been redirected to the main website</AlertDialogTitle>
              <AlertDialogDescription>
                {wasLoggedInBeforeRedirect
                  ? "You were logged in on the previous website. You may need to sign in again here."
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
