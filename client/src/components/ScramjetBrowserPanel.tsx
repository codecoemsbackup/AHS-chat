import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Ellipsis,
  Home,
  Plus,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import type { Controller, Frame } from "@mercuryworkshop/scramjet-controller";
import type {
  ScramjetController as ScramjetV1Controller,
  ScramjetFrame as ScramjetV1Frame,
} from "@mercuryworkshop/scramjet-v1";
import type { UVConfig } from "@titaniumnetwork-dev/ultraviolet/uv";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

declare global {
  interface Window {
    __uv$config: UVConfig;
  }
}

interface ScramjetBrowserPanelProps {
  open: boolean;
}

interface BrowserTab {
  id: number;
  address: string;
}

type BrowserEngine = "sj2" | "sj1" | "uv";

interface BrowserFrame {
  element: HTMLIFrameElement;
  go(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  getAddress(href: string): string | null;
  dispose(): void;
}

interface BrowserRuntime {
  createFrame(element: HTMLIFrameElement): BrowserFrame;
  dispose(): void;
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
    : `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(value)}`;
  const url = new URL(candidate);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS websites are supported");
  }
  return url.href;
}

function getScramjetV2Address(frame: Frame, href: string): string | null {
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

function getHttpAddress(value: string): string | null {
  const url = new URL(value);
  return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
}

function waitForServiceWorkerControl(): Promise<ServiceWorker> {
  const currentController = navigator.serviceWorker.controller;
  if (currentController) return Promise.resolve(currentController);

  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      reject(new Error("The browser service worker did not take control."));
    }, 10000);
    const onControllerChange = () => {
      const controller = navigator.serviceWorker.controller;
      if (!controller) return;

      window.clearTimeout(timeoutId);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      resolve(controller);
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    onControllerChange();
  });
}

export default function ScramjetBrowserPanel({ open }: ScramjetBrowserPanelProps) {
  const iframeElementsRef = useRef(new Map<number, HTMLIFrameElement>());
  const frameRefs = useRef(new Map<number, BrowserFrame>());
  const addressInputRef = useRef<HTMLInputElement>(null);
  const runtimeRef = useRef<BrowserRuntime | null>(null);
  const nextTabIdRef = useRef(2);
  const [tabs, setTabs] = useState<BrowserTab[]>([{ id: 1, address: START_PAGE }]);
  const [activeTabId, setActiveTabId] = useState(1);
  const [address, setAddress] = useState(START_PAGE);
  const [engine, setEngine] = useState<BrowserEngine>("sj2");
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [errorDetails, setErrorDetails] = useState("");

  useEffect(() => {
    if (!open || !("wakeLock" in navigator)) return;

    let active = true;
    let wakeLock: WakeLockSentinel | null = null;
    const requestWakeLock = async () => {
      if (!active || document.visibilityState !== "visible") return;
      if (wakeLock && !wakeLock.released) return;
      wakeLock = null;
      try {
        wakeLock = await navigator.wakeLock.request("screen");
        if (!active) {
          await wakeLock.release();
          wakeLock = null;
          return;
        }
        wakeLock.addEventListener("release", () => {
          wakeLock = null;
        }, { once: true });
      } catch (cause) {
        console.warn("Could not keep the screen awake while the browser is open", cause);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void requestWakeLock();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    void requestWakeLock();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (wakeLock && !wakeLock.released) void wakeLock.release();
    };
  }, [open]);

  useEffect(() => {
    frameRefs.current.forEach((frame) => frame.dispose());
    frameRefs.current.clear();
    runtimeRef.current?.dispose();
    runtimeRef.current = null;
    setReady(false);
    if (!open) return;

    let active = true;

    const initialize = async () => {
      setLoading(true);
      setError("");
      setErrorDetails("");
      let stage = "browser authorization";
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
        stage = "service worker and engine startup";
        const [serviceWorker] = await Promise.all([
          (async () => {
            await navigator.serviceWorker.register("/sw.js", {
              scope: "/",
              updateViaCache: "none",
            });
            await navigator.serviceWorker.ready;
            return waitForServiceWorkerControl();
          })(),
          engine === "sj2"
            ? (async () => {
                await loadScript("/scramjet/scramjet.js");
                await loadScript("/controller/controller.api.js");
              })()
            : engine === "sj1"
              ? loadScript("/sj1/scramjet.all.js")
              : (async () => {
                  await loadScript("/ultraviolet/uv.bundle.js");
                  await loadScript("/uv.config.js");
                })(),
        ]);
        const wispUrl = new URL(`/wisp/${tokenData.token}/`, window.location.href);
        wispUrl.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        let runtime: BrowserRuntime;

        if (engine === "sj2") {
          stage = "Scramjet v2 transport and controller startup";
          const [{ Controller }, { default: LibcurlClient }] = await Promise.all([
            import("@mercuryworkshop/scramjet-controller"),
            import("@mercuryworkshop/libcurl-transport"),
          ]);
          const transport = new LibcurlClient({
            wisp: wispUrl.href,
            connections: [64, 50, 10],
          });
          const transportInitialization = transport.init();
          const controller = new Controller({ serviceworker: serviceWorker, transport });
          await Promise.all([transportInitialization, controller.wait()]);
          runtime = {
            createFrame(element) {
              const frame = controller.createFrame(element);
              return {
                element,
                go: (url) => frame.go(url),
                back: () => frame.back(),
                forward: () => frame.forward(),
                reload: () => frame.reload(),
                getAddress: (href) => getScramjetV2Address(frame, href),
                dispose: () => {
                  controller.frames = controller.frames.filter(
                    (current) => current !== frame,
                  );
                  element.src = "about:blank";
                },
              };
            },
            dispose() {},
          };
        } else {
          stage = `${engine === "sj1" ? "Scramjet v1" : "Ultraviolet"} transport startup`;
          const { BareMuxConnection } = await import("@mercuryworkshop/bare-mux");
          const connection = new BareMuxConnection("/baremux/worker.js");
          await connection.setTransport("/epoxy/index.mjs", [{ wisp: wispUrl.href }]);

          if (engine === "sj1") {
            const { ScramjetController } = window.$scramjetLoadController();
            const controller: ScramjetV1Controller = new ScramjetController({
              prefix: "/sj1/",
              files: {
                wasm: "/scramjet-v1/scramjet.wasm.wasm",
                all: "/scramjet-v1/scramjet.all.js",
                sync: "/scramjet-v1/scramjet.sync.js",
              },
            });
            await controller.init();
            runtime = {
              createFrame(element) {
                const frame: ScramjetV1Frame = controller.createFrame(element);
                return {
                  element,
                  go: (url) => frame.go(url),
                  back: () => frame.back(),
                  forward: () => frame.forward(),
                  reload: () => frame.reload(),
                  getAddress: (href) => {
                    try {
                      return getHttpAddress(controller.decodeUrl(href));
                    } catch {
                      return null;
                    }
                  },
                  dispose: () => {
                    element.src = "about:blank";
                  },
                };
              },
              dispose() {},
            };
          } else {
            const ultravioletConfig = window.__uv$config;
            const prefix = ultravioletConfig.prefix;
            const encodeUrl = ultravioletConfig.encodeUrl;
            const decodeUrl = ultravioletConfig.decodeUrl;
            if (!prefix || !encodeUrl || !decodeUrl) {
              throw new Error("Ultraviolet configuration is incomplete.");
            }
            runtime = {
              createFrame(element) {
                return {
                  element,
                  go(url) {
                    element.src = prefix + encodeUrl(url);
                  },
                  back: () => element.contentWindow?.history.back(),
                  forward: () => element.contentWindow?.history.forward(),
                  reload: () => element.contentWindow?.location.reload(),
                  getAddress(href) {
                    try {
                      const proxiedUrl = new URL(href);
                      if (
                        proxiedUrl.origin !== window.location.origin ||
                        !proxiedUrl.pathname.startsWith(prefix)
                      ) {
                        return null;
                      }
                      const encodedUrl = proxiedUrl.pathname.slice(prefix.length);
                      const decodedUrl = decodeUrl(encodedUrl);
                      return getHttpAddress(decodedUrl + proxiedUrl.hash);
                    } catch {
                      return null;
                    }
                  },
                  dispose: () => {
                    element.src = "about:blank";
                  },
                };
              },
              dispose() {},
            };
          }
        }

        if (!active) {
          runtime.dispose();
          return;
        }
        runtimeRef.current = runtime;
        setReady(true);
      } catch (initializationError) {
        if (!active) return;
        const message =
          initializationError instanceof Error
            ? initializationError.message
            : "Couldn't start the browser.";
        setError(`${stage}: ${message}`);
        setErrorDetails(
          initializationError instanceof Error
            ? initializationError.stack || `${initializationError.name}: ${message}`
            : String(initializationError),
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void initialize();
    return () => {
      active = false;
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
      frameRefs.current.forEach((frame) => frame.dispose());
      frameRefs.current.clear();
    };
  }, [engine, open]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!ready || !runtime) return;

    const tab = tabs.find((current) => current.id === activeTabId);
    if (!tab || frameRefs.current.has(tab.id)) return;
    const element = iframeElementsRef.current.get(tab.id);
    if (!element) return;
    const frame = runtime.createFrame(element);
    frameRefs.current.set(tab.id, frame);
    frame.go(tab.address);
  }, [activeTabId, engine, ready, tabs]);

  const activeFrame = frameRefs.current.get(activeTabId);

  const syncTabAddress = (tabId: number) => {
    const frame = frameRefs.current.get(tabId);
    if (!frame) return;

    try {
      const nextAddress = frame.getAddress(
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
    frame?.dispose();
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
    setErrorDetails("");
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
          const destination = frame.getAddress(anchor.href);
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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Browser options"
              title="Browser options"
              disabled={loading}
            >
              <Ellipsis className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Proxy engine</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={engine}
              onValueChange={(value) => {
                if (value === "uv" || value === "sj1" || value === "sj2") setEngine(value);
              }}
            >
              <DropdownMenuRadioItem value="sj2" disabled={loading}>SJ2</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="sj1" disabled={loading}>SJ1</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="uv" disabled={loading}>Ultraviolet</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </form>
      {error ? (
        <div role="alert" className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {error}
          {errorDetails && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer">Technical details</summary>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap">{errorDetails}</pre>
            </details>
          )}
        </div>
      ) : null}
      {tabs.map((tab) => (
        <iframe
          key={tab.id}
          ref={(element) => {
            if (element) iframeElementsRef.current.set(tab.id, element);
            else iframeElementsRef.current.delete(tab.id);
          }}
          title={`AHS-chat tab: ${tab.address}`}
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
