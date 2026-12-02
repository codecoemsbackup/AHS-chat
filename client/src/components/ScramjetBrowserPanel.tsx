import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  LoaderCircle,
  Music2,
  RotateCw,
  Search,
} from "lucide-react";
import type { Frame } from "@mercuryworkshop/scramjet-controller";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ScramjetBrowserPanelProps {
  open: boolean;
}

type ScramjetController = {
  createFrame(element: HTMLIFrameElement): Frame;
};

const scriptLoads = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  const existing = scriptLoads.get(src);
  if (existing) return existing;

  const load = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoads.delete(src);
      reject(new Error(`Couldn't load ${src}`));
    };
    document.head.appendChild(script);
  });
  scriptLoads.set(src, load);
  return load;
}

function normalizeAddress(input: string): string {
  const value = input.trim();
  if (!value) throw new Error("Enter a website address or search term");

  const candidate = /^[a-z][a-z\d+.-]*:/i.test(value)
    ? value
    : value.includes(".") && !/\s/.test(value)
      ? `https://${value}`
      : `https://www.google.com/search?q=${encodeURIComponent(value)}`;
  const url = new URL(candidate);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS websites are supported");
  }
  return url.href;
}

export default function ScramjetBrowserPanel({ open }: ScramjetBrowserPanelProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const frameRef = useRef<Frame | null>(null);
  const initializedRef = useRef(false);
  const [address, setAddress] = useState("https://www.youtube.com/");
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Enter a website address or search term.");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || initializedRef.current || !iframeRef.current) return;
    let active = true;

    const initialize = async () => {
      setLoading(true);
      setError("");
      setStatus("Starting secure browser connection...");
      try {
        const tokenResponse = await fetch("/api/browser/wisp-token", {
          credentials: "include",
          cache: "no-store",
        });
        if (!tokenResponse.ok) {
          throw new Error(
            tokenResponse.status === 401
              ? "Sign in again to use the browser."
              : "Couldn't authorize the browser connection.",
          );
        }
        const tokenData: unknown = await tokenResponse.json();
        if (
          typeof tokenData !== "object" ||
          tokenData === null ||
          !("token" in tokenData) ||
          typeof tokenData.token !== "string"
        ) {
          throw new Error("The server returned an invalid browser authorization.");
        }

        if (!("serviceWorker" in navigator)) {
          throw new Error("This browser does not support secure browser sessions.");
        }
        const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
        const serviceWorker =
          navigator.serviceWorker.controller || registration.active;
        if (!serviceWorker) throw new Error("The Scramjet service worker did not start.");

        await loadScript("/scramjet/scramjet.js");
        await loadScript("/controller/controller.api.js");
        const [{ Controller }, { default: LibcurlClient }] = await Promise.all([
          import("@mercuryworkshop/scramjet-controller"),
          import("@mercuryworkshop/libcurl-transport"),
        ]);
        const wispUrl = new URL(`/wisp/${tokenData.token}/`, window.location.href);
        wispUrl.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const transport = new LibcurlClient({ wisp: wispUrl.href });
        const controller = new Controller({ serviceworker: serviceWorker, transport });
        await controller.wait();

        if (!active || !iframeRef.current) return;
        const frame = controller.createFrame(iframeRef.current);
        frameRef.current = frame;
        frame.go("https://www.youtube.com/");
        initializedRef.current = true;
        setReady(true);
        setAddress("https://www.youtube.com/");
        setStatus("Connected. Browse responsibly.");
      } catch (initializationError) {
        if (!active) return;
        setError(
          initializationError instanceof Error
            ? initializationError.message
            : "Couldn't start Scramjet.",
        );
        setStatus("");
      } finally {
        if (active) setLoading(false);
      }
    };

    void initialize();
    return () => {
      active = false;
    };
  }, [open]);

  const navigateTo = (url: string) => {
    setAddress(url);
    setError("");
    frameRef.current?.go(url);
  };

  const navigate = (event: FormEvent) => {
    event.preventDefault();
    try {
      const url = normalizeAddress(address);
      navigateTo(url);
    } catch (navigationError) {
      setError(navigationError instanceof Error ? navigationError.message : "Invalid address");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form className="flex items-center gap-1 border-b p-2" onSubmit={navigate}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Go back"
          title="Go back"
          disabled={!ready}
          onClick={() => frameRef.current?.back()}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Go forward"
          title="Go forward"
          disabled={!ready}
          onClick={() => frameRef.current?.forward()}
        >
          <ArrowRight className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Reload page"
          title="Reload page"
          disabled={!ready}
          onClick={() => frameRef.current?.reload()}
        >
          <RotateCw className="h-4 w-4" />
        </Button>
        <Input
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="Search or enter a website address"
          aria-label="Search or enter a website address"
          autoComplete="url"
          disabled={!ready}
        />
        <Button type="submit" size="icon" aria-label="Go to address" disabled={!ready}>
          <Search className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Open Spotify in the Scramjet browser"
          title="Open Spotify"
          disabled={!ready}
          onClick={() => navigateTo("https://open.spotify.com/")}
        >
          <Music2 className="h-4 w-4" />
          <span className="hidden sm:inline">Spotify</span>
        </Button>
      </form>
      {error ? (
        <div role="alert" className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : status ? (
        <div aria-live="polite" className="border-b px-4 py-2 text-sm text-muted-foreground">
          {loading && <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />}
          {status}
        </div>
      ) : null}
      <iframe
        ref={iframeRef}
        title="Scramjet proxied browser"
        className="min-h-0 w-full flex-1 border-0 bg-white"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
        referrerPolicy="no-referrer"
      />
    </div>
  );
}
