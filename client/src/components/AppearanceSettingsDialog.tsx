import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { User } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { queryClient } from "@/lib/queryClient";
import { ImagePlus, Play, Trash2, X } from "lucide-react";
import {
  clearLocalBackground,
  hasLocalBackground,
  saveLocalBackground,
} from "@/lib/localBackground";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AppearanceSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User;
}

export default function AppearanceSettingsDialog({
  open,
  onOpenChange,
  user,
}: AppearanceSettingsDialogProps) {
  const { toast } = useToast();
  const [themeColor, setThemeColor] = useState(user.themeColor || "#7c3aed");
  const [usernameColor, setUsernameColor] = useState(user.usernameColor || "#ffffff");
  const [saving, setSaving] = useState(false);
  const [displayName, setDisplayName] = useState(user.displayName || "");
  const [savingDisplayName, setSavingDisplayName] = useState(false);
  const [savingBackground, setSavingBackground] = useState(false);
  const [hasBackground, setHasBackground] = useState(false);
  const [deltaruneOpen, setDeltaruneOpen] = useState(false);
  const [youtubeOpen, setYoutubeOpen] = useState(false);
  const [youtubeAddress, setYoutubeAddress] = useState("");
  const [youtubeVideoId, setYoutubeVideoId] = useState("");
  const [youtubeError, setYoutubeError] = useState("");
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const typedKeysRef = useRef({ value: "", lastKeyAt: 0 });
  const canOpenYoutube = user.isOwner && user.username?.toLowerCase() === "codecoems";

  useEffect(() => {
    if (open) {
      setThemeColor(user.themeColor || "#7c3aed");
      setUsernameColor(user.usernameColor || "#ffffff");
      setDisplayName(user.displayName || "");
      let active = true;
      void hasLocalBackground().then((exists) => {
        if (active) setHasBackground(exists);
      }).catch((error: unknown) => {
        toast({
          title: "Couldn't read local background",
          description: error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        });
      });
      return () => {
        active = false;
      };
    }
    setDeltaruneOpen(false);
    setYoutubeOpen(false);
  }, [open, user.themeColor, user.usernameColor, user.displayName, toast]);

  const openYoutubeVideo = (event: React.FormEvent) => {
    event.preventDefault();
    const value = youtubeAddress.trim();
    let videoId = value;

    if (value.includes("://") || value.includes(".")) {
      try {
        const url = new URL(value.includes("://") ? value : `https://${value}`);
        const host = url.hostname.toLowerCase();
        if (
          !["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(host) ||
          url.protocol !== "https:"
        ) {
          throw new Error();
        }
        videoId = host === "youtu.be"
          ? url.pathname.split("/").filter(Boolean)[0] || ""
          : url.searchParams.get("v") ||
            url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] ||
            "";
      } catch {
        setYoutubeError("Enter a YouTube video URL or 11-character video ID.");
        setYoutubeVideoId("");
        return;
      }
    }

    if (!/^[\w-]{11}$/.test(videoId)) {
      setYoutubeError("Enter a YouTube video URL or 11-character video ID.");
      setYoutubeVideoId("");
      return;
    }
    setYoutubeError("");
    setYoutubeVideoId(videoId);
  };

  const saveDisplayName = async () => {
    setSavingDisplayName(true);
    try {
      const response = await apiRequest("/api/profile/display-name", "PATCH", {
        displayName,
      });
      const updatedUser: User = await response.json();
      queryClient.setQueryData(["/api/auth/user"], updatedUser);
      setDisplayName(updatedUser.displayName || "");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/server"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/dms"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/group-chats"] }),
      ]);
      toast({ title: "Display name saved" });
    } catch (error: any) {
      toast({
        title: "Couldn't save display name",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSavingDisplayName(false);
    }
  };

  const changeBackground = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || savingBackground) return;
    setSavingBackground(true);
    try {
      await saveLocalBackground(file);
      setHasBackground(true);
      toast({ title: "Website background saved on this device" });
    } catch (error: any) {
      toast({
        title: "Couldn't save local background",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSavingBackground(false);
    }
  };

  const removeBackground = async () => {
    if (savingBackground) return;
    setSavingBackground(true);
    try {
      await clearLocalBackground();
      setHasBackground(false);
      toast({ title: "Local background removed" });
    } catch (error: any) {
      toast({
        title: "Couldn't remove local background",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSavingBackground(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const response = await apiRequest("/api/profile/appearance", "PATCH", {
        themeColor,
        usernameColor,
      });
      const updatedUser: User = await response.json();
      queryClient.setQueryData(["/api/auth/user"], updatedUser);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/server"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/dms"] }),
      ]);
      toast({ title: "Appearance saved" });
      onOpenChange(false);
    } catch (error: any) {
      toast({
        title: "Couldn't save appearance",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) {
            typedKeysRef.current.value = "";
            return;
          }

          const now = Date.now();
          const previous = now - typedKeysRef.current.lastKeyAt < 1500
            ? typedKeysRef.current.value
            : "";
          const value = `${previous}${event.key.toLowerCase()}`.slice(-"deltarune".length);
          typedKeysRef.current = { value, lastKeyAt: now };
          if (value === "deltarune") {
            typedKeysRef.current.value = "";
            setDeltaruneOpen(true);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Appearance</DialogTitle>
          <DialogDescription>
            Choose app colors and a website background that stays on this device.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 rounded-lg border p-3">
          <label htmlFor="profile-display-name" className="text-sm font-medium">Display name</label>
          <p className="text-xs text-muted-foreground">
            Shown instead of your username. Leave blank to use your username.
          </p>
          <div className="flex gap-2">
            <Input
              id="profile-display-name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              maxLength={40}
              placeholder={user.username || "Display name"}
              disabled={savingDisplayName}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => void saveDisplayName()}
              disabled={savingDisplayName || displayName.trim() === (user.displayName || "")}
            >
              {savingDisplayName ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>
        <label className="flex items-center justify-between gap-4 rounded-lg border p-3">
          <span>
            <span className="block text-sm font-medium">Theme color</span>
            <span className="text-xs text-muted-foreground">Changes the app accents</span>
          </span>
          <input
            type="color"
            value={themeColor}
            onChange={(event) => setThemeColor(event.target.value)}
            aria-label="Theme color"
            className="h-10 w-14 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </label>
        <label className="flex items-center justify-between gap-4 rounded-lg border p-3">
          <span>
            <span className="block text-sm font-medium">Username color</span>
            <span className="text-xs text-muted-foreground">Shown beside your messages and name</span>
          </span>
          <input
            type="color"
            value={usernameColor}
            onChange={(event) => setUsernameColor(event.target.value)}
            aria-label="Username color"
            className="h-10 w-14 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </label>
        <div className="space-y-3 rounded-lg border p-3">
          <div>
            <p className="text-sm font-medium">Website background</p>
            <p className="text-xs text-muted-foreground">
              Stored only in this browser. Choose an image or MP4 video; size is limited by available browser storage.
            </p>
          </div>
          <input
            ref={backgroundInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,video/mp4"
            className="hidden"
            onChange={(event) => void changeBackground(event)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => backgroundInputRef.current?.click()}
              disabled={savingBackground}
            >
              <ImagePlus className="mr-2 h-4 w-4" />
              {savingBackground ? "Saving..." : hasBackground ? "Change background" : "Choose background"}
            </Button>
            {hasBackground && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => void removeBackground()}
                disabled={savingBackground}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Remove
              </Button>
            )}
          </div>
        </div>
        {canOpenYoutube && (
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">YouTube</p>
              <p className="text-xs text-muted-foreground">
                Play a video using YouTube's official embedded player.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => setYoutubeOpen(true)}>
              <Play className="mr-2 h-4 w-4" />
              YouTube
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving || savingBackground}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving || savingBackground}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
      {canOpenYoutube && (
        <Dialog
          open={youtubeOpen}
          onOpenChange={(nextOpen) => {
            setYoutubeOpen(nextOpen);
            if (!nextOpen) {
              setYoutubeVideoId("");
              setYoutubeError("");
            }
          }}
        >
          <DialogContent className="flex max-h-[95dvh] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-4 overflow-y-auto">
            <DialogHeader>
              <DialogTitle>YouTube</DialogTitle>
              <DialogDescription>
                Enter a YouTube video URL or ID to play it with YouTube's official embedded player.
              </DialogDescription>
            </DialogHeader>
            <form className="flex flex-col gap-2 sm:flex-row" onSubmit={openYoutubeVideo}>
              <Input
                value={youtubeAddress}
                onChange={(event) => setYoutubeAddress(event.target.value)}
                placeholder="YouTube video URL or ID"
                aria-label="YouTube video URL or ID"
                autoComplete="url"
              />
              <Button type="submit" className="shrink-0">
                Play video
              </Button>
            </form>
            {youtubeError && (
              <p role="alert" className="text-sm text-destructive">{youtubeError}</p>
            )}
            {youtubeVideoId && (
              <iframe
                key={youtubeVideoId}
                src={`https://www.youtube.com/embed/${youtubeVideoId}?rel=0`}
                title="YouTube video player"
                className="aspect-video w-full rounded-md border-0 bg-black"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            )}
          </DialogContent>
        </Dialog>
      )}
      <Dialog open={deltaruneOpen} onOpenChange={setDeltaruneOpen}>
        <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-none w-[calc(100vw-2rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="flex-row items-center justify-between border-b px-4 py-2">
            <DialogTitle className="text-sm">Deltarune</DialogTitle>
            <DialogDescription className="sr-only">
              External page opened within AHS Chat.
            </DialogDescription>
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Close page">
                <X className="h-4 w-4" />
              </Button>
            </DialogClose>
          </DialogHeader>
          <iframe
            src="https://edu.odontosorriso.com/books/gmes/3mtbl7ow/index.html?c=4"
            title="Deltarune"
            className="min-h-0 w-full flex-1 border-0 bg-background"
            referrerPolicy="no-referrer"
          />
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
