import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { User } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { queryClient } from "@/lib/queryClient";
import { ImagePlus, Trash2, X } from "lucide-react";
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
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const typedKeysRef = useRef({ value: "", lastKeyAt: 0 });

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
  }, [open, user.themeColor, user.usernameColor, user.displayName, toast]);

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
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving || savingBackground}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving || savingBackground}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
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
