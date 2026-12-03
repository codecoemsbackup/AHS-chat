import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Home,
  LoaderCircle,
  Plus,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import type { Controller, Frame } from "@mercuryworkshop/scramjet-controller";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ScramjetBrowserPanelProps {
  open: boolean;
}

interface BrowserTab {
  id: number;
  address: string;
}

const START_PAGE = "https://www.bing.com/";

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
    : `https://www.bing.com/search?q=${encodeURIComponent(value)}`;
  const url = new URL(candidate);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS websites are supported");
  }
  return url.href;
}

function getFrameAddress(frame: Frame, href: string): string | null {
  const currentUrl = new URL(
    href,
    frame.element.contentWindow?.location.href ?? window.location.href,
  );
  const framePrefix = new URL(frame.prefix, window.location.href);
  const target =
    currentUrl.origin === framePrefix.origin &&
      currentUrl.pathname.startsWith(framePrefix.pathname)
      ? decodeURIComponent(currentUrl.pathname.slice(framePrefix.pathname.length))
      : currentUrl.href;
  const targetUrl = new URL(target);
  return targetUrl.protocol === "http:" || targetUrl.protocol === "https:"
    ? targetUrl.href
    : null;
}

export default function ScramjetBrowserPanel({ open }: ScramjetBrowserPanelProps) {
  const iframeElementsRef = useRef(new Map<number, HTMLIFrameElement>());
  const frameRefs = useRef(new Map<number, Frame>());
  const addressInputRef = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<Controller | null>(null);
  const nextTabIdRef = useRef(2);
  const initializedRef = useRef(false);
  const [tabs, setTabs] = useState<BrowserTab[]>([{ id: 1, address: START_PAGE }]);
  const [activeTabId, setActiveTabId] = useState(1);
  const [address, setAddress] = useState(START_PAGE);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Starting secure browser connection...");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || initializedRef.current) return;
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
        const [serviceWorker] = await Promise.all([
          (async () => {
            const registration = await navigator.serviceWorker.register("/sw.js", {
              scope: "/",
            });
            await navigator.serviceWorker.ready;
            const serviceWorker =
              navigator.serviceWorker.controller || registration.active;
            if (!serviceWorker) {
              throw new Error("The Scramjet service worker did not start.");
            }
            return serviceWorker;
          })(),
          (async () => {
            await loadScript("/scramjet/scramjet.js");
            await loadScript("/controller/controller.api.js");
          })(),
        ]);
        const [{ Controller }, { default: LibcurlClient }] = await Promise.all([
          import("@mercuryworkshop/scramjet-controller"),
          import("@mercuryworkshop/libcurl-transport"),
        ]);
        const wispUrl = new URL(`/wisp/${tokenData.token}/`, window.location.href);
        wispUrl.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const transport = new LibcurlClient({
          wisp: wispUrl.href,
          connections: [64, 50, 10],
        });
        const transportInitialization = transport.init();
        const controller = new Controller({ serviceworker: serviceWorker, transport });
        await Promise.all([transportInitialization, controller.wait()]);

        if (!active) return;
        controllerRef.current = controller;
        initializedRef.current = true;
        setReady(true);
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

  useEffect(() => {
    const controller = controllerRef.current;
    if (!ready || !controller) return;

    const tab = tabs.find((current) => current.id === activeTabId);
    if (!tab || frameRefs.current.has(tab.id)) return;
    const element = iframeElementsRef.current.get(tab.id);
    if (!element) return;
    const frame = controller.createFrame(element);
    frameRefs.current.set(tab.id, frame);
    frame.go(tab.address);
  }, [activeTabId, ready, tabs]);

  const activeFrame = frameRefs.current.get(activeTabId);

  const syncTabAddress = (tabId: number) => {
    const frame = frameRefs.current.get(tabId);
    if (!frame) return;

    try {
      const nextAddress = getFrameAddress(
        frame,
        frame.element.contentWindow?.location.href ?? "",
      );
      if (!nextAddress) return;

      setTabs((current) => {
        const tab = current.find((item) => item.id === tabId);
        if (!tab || tab.address === nextAddress) return current;
        return current.map((item) =>
          item.id === tabId ? { ...item, address: nextAddress } : item,
        );
      });
      if (tabId === activeTabId && document.activeElement !== addressInputRef.current) {
        setAddress(nextAddress);
      }
    } catch {
      // Ignore transient or non-proxied iframe locations.
    }
  };

  useEffect(() => {
    if (!ready || !open) return;
    const syncActiveTab = () => syncTabAddress(activeTabId);
    const intervalId = window.setInterval(syncActiveTab, 500);
    return () => window.clearInterval(intervalId);
  }, [activeTabId, open, ready]);

  const activateTab = (tab: BrowserTab) => {
    setActiveTabId(tab.id);
    setAddress(tab.address);
    setError("");
  };

  const createTab = (initialAddress = START_PAGE) => {
    const tab = { id: nextTabIdRef.current++, address: initialAddress };
    setTabs((current) => [...current, tab]);
    activateTab(tab);
  };

  const closeTab = (tabId: number) => {
    const frame = frameRefs.current.get(tabId);
    if (frame && controllerRef.current) {
      controllerRef.current.frames = controllerRef.current.frames.filter(
        (current) => current !== frame,
      );
    }
    frameRefs.current.delete(tabId);
    iframeElementsRef.current.delete(tabId);

    const remaining = tabs.filter((tab) => tab.id !== tabId);
    if (remaining.length === 0) {
      const replacement = { id: nextTabIdRef.current++, address: START_PAGE };
      setTabs([replacement]);
      activateTab(replacement);
      return;
    }
    setTabs(remaining);
    if (activeTabId === tabId) {
      const oldIndex = tabs.findIndex((tab) => tab.id === tabId);
      activateTab(remaining[Math.min(oldIndex, remaining.length - 1)]);
    }
  };

  const navigateTo = (url: string) => {
    setAddress(url);
    setError("");
    activeFrame?.go(url);
    setTabs((current) =>
      current.map((tab) => tab.id === activeTabId ? { ...tab, address: url } : tab),
    );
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

  const handleFrameLoad = (tabId: number) => {
    syncTabAddress(tabId);
    const frame = frameRefs.current.get(tabId);
    const pageDocument = frame?.element.contentDocument;
    if (!frame || !pageDocument) return;

    pageDocument.addEventListener(
      "click",
      (event) => {
        if (event.defaultPrevented || event.button !== 0) return;

        const anchor = (event.target as Element | null)?.closest("a[href]") as
          | HTMLAnchorElement
          | null;
        const target = anchor?.target.toLowerCase();
        const modifierRequestsTab =
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (
          !anchor ||
          (!modifierRequestsTab &&
            (!target ||
              target === "_self" ||
              target === "_parent" ||
              target === "_top"))
        ) {
          return;
        }

        try {
          const destination = getFrameAddress(frame, anchor.href);
          if (!destination) return;
          event.preventDefault();
          createTab(destination);
        } catch {
          // Leave malformed or unsupported links to the page's normal handling.
        }
      },
      true,
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Browser tabs" className="flex items-center gap-1 overflow-x-auto border-b px-2 pt-2">
        {tabs.map((tab, index) => {
          let label = "New tab";
          try {
            label = new URL(tab.address).hostname.replace(/^www\./, "");
          } catch {
            // Keep the generic tab label for malformed addresses.
          }
          return (
            <div
              key={tab.id}
              className={`flex max-w-56 shrink-0 items-center rounded-t-md border border-b-0 ${
                activeTabId === tab.id ? "bg-background" : "bg-muted/40"
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTabId === tab.id}
                aria-label={`Tab ${index + 1}: ${label}`}
                title={tab.address}
                className="min-w-0 truncate px-3 py-2 text-sm"
                onClick={() => activateTab(tab)}
              >
                {label}
              </button>
              <button
                type="button"
                aria-label={`Close ${label} tab`}
                title={`Close ${label} tab`}
                className="mr-1 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => closeTab(tab.id)}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Open new browser tab"
          title="New tab"
          disabled={!ready}
          onClick={() => createTab()}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      <form className="flex min-w-0 items-center gap-1 border-b p-2" onSubmit={navigate}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Go to home page"
          title="Home"
          disabled={!ready}
          onClick={() => navigateTo(START_PAGE)}
        >
          <Home className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Go back"
          title="Go back"
          disabled={!ready}
          onClick={() => activeFrame?.back()}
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
          onClick={() => activeFrame?.forward()}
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
          onClick={() => activeFrame?.reload()}
        >
          <RotateCw className="h-4 w-4" />
        </Button>
        <Input
          ref={addressInputRef}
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
      {tabs.map((tab) => (
        <iframe
          key={tab.id}
          ref={(element) => {
            if (element) iframeElementsRef.current.set(tab.id, element);
            else iframeElementsRef.current.delete(tab.id);
          }}
          title={`Scramjet tab: ${tab.address}`}
          className="min-h-0 w-full flex-1 border-0 bg-white"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media; gamepad; pointer-lock"
          allowFullScreen
          referrerPolicy="no-referrer"
          onLoad={() => handleFrameLoad(tab.id)}
          hidden={activeTabId !== tab.id}
        />
      ))}
    </div>
  );
}
