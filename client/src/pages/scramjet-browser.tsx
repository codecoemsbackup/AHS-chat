import { useEffect, useRef } from "react";
import ScramjetBrowserPanel from "@/components/ScramjetBrowserPanel";

export default function ScramjetBrowserPage() {
  const allowNavigationRef = useRef(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "AHS-chat";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    if (window.top !== window.self) return;
    const warnBeforeClose = (event: BeforeUnloadEvent) => {
      if (allowNavigationRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeClose);
    return () => window.removeEventListener("beforeunload", warnBeforeClose);
  }, []);

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-black">
      <ScramjetBrowserPanel open />
    </main>
  );
}
