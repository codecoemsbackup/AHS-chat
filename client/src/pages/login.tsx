import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FcGoogle } from "react-icons/fc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { User } from "@shared/schema";
import ThemeToggle from "@/components/ThemeToggle";
import BrandLogo from "@/components/BrandLogo";

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [googleError] = useState(() => {
    const error = new URLSearchParams(window.location.search).get("error");
    const messages: Record<string, string> = {
      google_not_configured: "Google sign-in is not configured yet.",
      google_failed: "Google sign-in failed. Please try again.",
      google_school_email_required: "Sign in with a verified PISD school email.",
      google_account_not_found: "No AHS Chat account uses that email. Create an account first.",
      google_account_banned: "This account is banned from the server.",
    };
    return error ? messages[error] || null : null;
  });
  const { data: googleAuth } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/auth/google/status"],
  });

  const loginMutation = useMutation({
    mutationFn: () => apiRequest("/api/auth/local/login", "POST", {
      username: identifier,
      password,
    }),
    onSuccess: (user: User) => {
      queryClient.setQueryData(["/api/auth/user"], user);
      setLocation("/");
    },
    onError: (error: any) => {
      toast({
        title: "Couldn't sign in",
        description: error.message || "Incorrect username/email or password.",
        variant: "destructive",
      });
    },
  });

  const handleLogin = (event: React.FormEvent) => {
    event.preventDefault();
    loginMutation.mutate();
  };

  return (
    <div className="app-shell relative flex min-h-screen items-center justify-center p-4">
      <div className="absolute right-4 top-4 flex items-center gap-2">
        <Button asChild variant="outline" data-testid="button-features">
          <a href="/features">Features</a>
        </Button>
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-3 mb-8">
          <BrandLogo className="h-12 w-12 object-contain" />
          <h1 className="text-4xl font-bold">AHS Chat</h1>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Welcome back</CardTitle>
            <CardDescription>Sign in to your AHS Chat account.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {googleError && (
              <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
                {googleError}
              </p>
            )}
            {googleAuth?.enabled && (
              <>
                <Button asChild type="button" variant="outline" className="w-full" data-testid="button-google-login">
                  <a href="/api/auth/google">
                    <FcGoogle className="mr-2 h-5 w-5" />
                    Continue with Google
                  </a>
                </Button>
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t" />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-card px-2 text-muted-foreground">or use your password</span>
                  </div>
                </div>
              </>
            )}
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="login-identifier">Username or email</Label>
                <Input
                  id="login-identifier"
                  type="text"
                  placeholder="Enter your username or email"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  autoComplete="username"
                  required
                  data-testid="input-username"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="login-password">Password</Label>
                <Input
                  id="login-password"
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  data-testid="input-password"
                />
              </div>
              <Button type="submit" className="w-full" disabled={loginMutation.isPending} data-testid="button-login">
                {loginMutation.isPending ? "Signing in..." : "Sign in"}
              </Button>
            </form>

            <div className="text-center text-sm">
              <span className="text-muted-foreground">Don't have an account? </span>
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => setLocation("/signup")}
                data-testid="link-signup"
              >
                Create one
              </button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}