import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AtSign,
  FileText,
  Film,
  Loader2,
  Paperclip,
  Reply,
  Search,
  Send,
  Star,
  Vote,
  X,
} from "lucide-react";
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENT_BYTES,
  formatFileSize,
} from "@/lib/fileUploads";
import { replaceEmojiShortcodes } from "@/lib/emojiShortcodes";
import { apiRequest } from "@/lib/queryClient";
import useFavoriteGifs from "@/hooks/useFavoriteGifs";
import type { FavoriteGif } from "@shared/schema";

export interface MentionMember {
  id: string;
  username?: string | null;
  displayName?: string | null;
  firstName?: string | null;
}

export interface ReplyTarget {
  id: string;
  senderName: string;
  content: string;
}

export interface GifResult {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentSize?: number;
}

interface GifSearchCursor {
  tenorPos: string | null;
  giphyOffset: number | null;
}

interface MessageInputProps {
  onSendMessage: (
    message: string,
    file?: File,
    replyToId?: string,
    mentionUserIds?: string[],
  ) => void | Promise<void>;
  placeholder?: string;
  isUploading?: boolean;
  onFileError?: (message: string) => void;
  mentionableMembers?: MentionMember[];
  canUseEveryoneMention?: boolean;
  replyTo?: ReplyTarget | null;
  onCancelReply?: () => void;
  onSendGif?: (
    gif: GifResult,
    message: string,
    replyToId?: string,
    mentionUserIds?: string[],
  ) => void | Promise<void>;
  onCreatePoll?: () => void;
}

export default function MessageInput({
  onSendMessage,
  placeholder = "Type a message...",
  isUploading = false,
  onFileError,
  mentionableMembers = [],
  canUseEveryoneMention = false,
  replyTo,
  onCancelReply,
  onSendGif,
  onCreatePoll,
}: MessageInputProps) {
  const [message, setMessage] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedGif, setSelectedGif] = useState<GifResult | null>(null);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [gifTab, setGifTab] = useState<"search" | "favorites">("search");
  const [gifQuery, setGifQuery] = useState("");
  const [gifResults, setGifResults] = useState<GifResult[]>([]);
  const [gifProviders, setGifProviders] = useState<string[]>([]);
  const [gifCursor, setGifCursor] = useState<GifSearchCursor | null>(null);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState("");
  const [mentionUserIds, setMentionUserIds] = useState<Set<string>>(new Set());
  const [cursorPosition, setCursorPosition] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { favorites, isFavorite, toggleFavorite } = useFavoriteGifs();

  useEffect(() => {
    const focusComposer = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      textareaRef.current?.focus();
    };
    window.addEventListener("keydown", focusComposer);
    return () => window.removeEventListener("keydown", focusComposer);
  }, []);

  const activeMention = useMemo(() => {
    const beforeCursor = message.slice(0, cursorPosition);
    const match = new RegExp("(?:^|\\s)@([\\p{L}\\p{M}\\p{N}_]*)$", "u").exec(beforeCursor);
    if (!match) return null;
    return {
      query: match[1].toLowerCase(),
      start: cursorPosition - match[1].length - 1,
    };
  }, [cursorPosition, message]);

  const mentionSuggestions = useMemo(() => {
    if (!activeMention) return [];
    return mentionableMembers
      .filter((member) => member.id && (member.displayName || member.username || member.firstName))
      .filter((member) => {
        const label = member.displayName || member.username || member.firstName || "";
        return label.toLowerCase().startsWith(activeMention.query);
      })
      .slice(0, 6);
  }, [activeMention, mentionableMembers]);
  const showEveryoneSuggestion =
    canUseEveryoneMention &&
    !!activeMention &&
    "everyone".startsWith(activeMention.query);

  const selectFile = (file: File) => {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      onFileError?.("Files must be smaller than 8 MB");
      return false;
    }
    setSelectedFile(file);
    setSelectedGif(null);
    return true;
  };

  const handleSend = async () => {
    if ((!message.trim() && !selectedFile && !selectedGif) || isUploading) return;
    const mentions = Array.from(mentionUserIds);
    if (selectedGif) {
      if (!onSendGif) return;
      await onSendGif(selectedGif, message, replyTo?.id, mentions);
    } else {
      await onSendMessage(message, selectedFile || undefined, replyTo?.id, mentions);
    }
    setMessage("");
    setSelectedFile(null);
    setSelectedGif(null);
    setMentionUserIds(new Set());
    if (fileInputRef.current) fileInputRef.current.value = "";
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      textarea?.focus();
      textarea?.setSelectionRange(textarea.value.length, textarea.value.length);
    });
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    selectFile(file);
  };

  const searchGifs = async (query = gifQuery, append = false) => {
    setGifLoading(true);
    setGifError("");
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (append && gifCursor) params.set("cursor", JSON.stringify(gifCursor));
      const queryString = params.toString();
      const result = await apiRequest(
        `/api/gifs/search${queryString ? `?${queryString}` : ""}`,
        "GET",
      );
      setGifResults((current) => {
        if (!append) return result.gifs || [];
        const existingIds = new Set(current.map((gif) => gif.id));
        return [...current, ...(result.gifs || []).filter((gif: GifResult) => !existingIds.has(gif.id))];
      });
      setGifProviders((current) =>
        append
          ? Array.from(new Set([...current, ...(result.providers || [])]))
          : result.providers || [],
      );
      setGifCursor(result.cursor || null);
      setGifError(result.warning || "");
    } catch (error: any) {
      setGifError(error.message || "GIF search is unavailable");
      if (!append) {
        setGifResults([]);
        setGifProviders([]);
        setGifCursor(null);
      }
    } finally {
      setGifLoading(false);
    }
  };

  const selectGif = (gif: GifResult) => {
    setSelectedGif(gif);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setGifPickerOpen(false);
  };

  const toGifResult = (favorite: FavoriteGif): GifResult => ({
    id: favorite.id,
    title: favorite.title,
    url: favorite.url,
    previewUrl: favorite.previewUrl,
    width: favorite.width || 240,
    height: favorite.height || 180,
    ...(favorite.attachmentName &&
    favorite.attachmentMimeType &&
    favorite.attachmentSize
      ? {
          attachmentName: favorite.attachmentName,
          attachmentMimeType: favorite.attachmentMimeType,
          attachmentSize: favorite.attachmentSize,
        }
      : {}),
  });

  const renderGifOption = (gif: GifResult) => {
    const saved = isFavorite(gif.url);
    return (
      <div key={gif.id} className="group/gif relative overflow-hidden rounded-lg">
        <button
          type="button"
          className="block w-full overflow-hidden rounded-lg border border-transparent transition hover:border-primary focus-visible:border-primary"
          onClick={() => selectGif(gif)}
          title={gif.title}
        >
          <img
            src={gif.previewUrl}
            alt={gif.title}
            className="aspect-square w-full object-cover"
            loading="lazy"
          />
        </button>
        <button
          type="button"
          className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-background/90 text-foreground opacity-100 shadow transition-opacity md:opacity-0 md:group-hover/gif:opacity-100 md:group-focus-within/gif:opacity-100"
          aria-label={saved ? "Remove GIF from favorites" : "Add GIF to favorites"}
          title={saved ? "Remove from favorite GIFs" : "Add to favorite GIFs"}
          onClick={() =>
            void toggleFavorite({
              title: gif.title || "GIF",
              url: gif.url,
              previewUrl: gif.previewUrl,
              width: gif.width,
              height: gif.height,
              attachmentName: gif.attachmentName,
              attachmentMimeType: gif.attachmentMimeType,
              attachmentSize: gif.attachmentSize,
            })
          }
        >
          <Star className={`h-4 w-4 ${saved ? "fill-amber-400 text-amber-500" : ""}`} />
        </button>
      </div>
    );
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const imageItem = Array.from(event.clipboardData.items).find((item) =>
      item.type.startsWith("image/"),
    );
    if (!imageItem) return;
    const pastedFile = imageItem.getAsFile();
    if (!pastedFile) return;
    event.preventDefault();

    const extension =
      pastedFile.type === "image/jpeg"
        ? "jpg"
        : pastedFile.type.split("/")[1] || "png";
    const file =
      pastedFile.name && pastedFile.name !== "blob"
        ? pastedFile
        : new File([pastedFile], `pasted-image-${Date.now()}.${extension}`, {
            type: pastedFile.type,
            lastModified: Date.now(),
          });
    selectFile(file);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="chat-composer glass-panel relative border-x-0 border-b-0 px-2.5 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
      {replyTo && (
        <div className="glass-control mb-3 flex items-center gap-2 rounded-xl border-l-2 border-primary px-3 py-2">
          <Reply className="h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-primary">Replying to {replyTo.senderName}</p>
            <p className="truncate text-xs text-muted-foreground">{replyTo.content || "Attachment"}</p>
          </div>
          <button
            type="button"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={onCancelReply}
            aria-label="Cancel reply"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {selectedFile && (
        <div className="glass-control mb-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate">{selectedFile.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {formatFileSize(selectedFile.size)}
          </span>
          <button
            type="button"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => {
              setSelectedFile(null);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
            aria-label="Remove selected file"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {selectedGif && (
        <div className="glass-control mb-3 flex items-center gap-3 rounded-xl px-3 py-2 text-sm">
          <img
            src={selectedGif.previewUrl}
            alt={selectedGif.title}
            className="h-12 w-16 rounded object-cover"
          />
          <span className="min-w-0 flex-1 truncate">GIF ready to send</span>
          <button
            type="button"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => setSelectedGif(null)}
            aria-label="Remove selected GIF"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <div className="flex min-w-0 items-end gap-1.5 sm:gap-3">
        <input
          ref={fileInputRef}
          type="file"
          accept={ATTACHMENT_ACCEPT}
          className="hidden"
          onChange={handleFileChange}
          data-testid="input-file"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          aria-label="Attach a file"
          data-testid="button-attach-file"
        >
          <Paperclip className="h-4 w-4" />
        </Button>
        {onSendGif && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              const nextOpen = !gifPickerOpen;
              setGifPickerOpen(nextOpen);
              if (nextOpen && gifResults.length === 0) void searchGifs("");
            }}
            disabled={isUploading}
            aria-label="Search GIFs"
            data-testid="button-gif-picker"
          >
            <Film className="h-4 w-4" />
          </Button>
        )}
        {onCreatePoll && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onCreatePoll}
            disabled={isUploading}
            aria-label="Create a poll"
            data-testid="button-create-poll"
          >
            <Vote className="h-4 w-4" />
          </Button>
        )}
        <Textarea
          ref={textareaRef}
          value={message}
          onChange={(e) => {
            const { text: nextMessage, cursorPosition: nextCursorPosition } =
              replaceEmojiShortcodes(e.target.value, e.target.selectionStart);
            setMessage(nextMessage);
            setCursorPosition(nextCursorPosition ?? e.target.selectionStart);
            if (nextCursorPosition !== undefined && nextCursorPosition !== e.target.selectionStart) {
              requestAnimationFrame(() => {
                textareaRef.current?.setSelectionRange(nextCursorPosition, nextCursorPosition);
              });
            }
            setMentionUserIds((current) => {
              const next = new Set(
                Array.from(current).filter((id) => {
                  if (id === "@everyone") {
                    return nextMessage.toLowerCase().includes("@everyone");
                  }
                  const member = mentionableMembers.find((item) => item.id === id);
                  const label = member?.displayName || member?.username || member?.firstName;
                  return label ? nextMessage.toLowerCase().includes(`@${label.toLowerCase()}`) : false;
                }),
              );
              return next;
            });
          }}
          onSelect={(e) => setCursorPosition(e.currentTarget.selectionStart)}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          placeholder={isUploading ? "Uploading file..." : placeholder}
          className="glass-control min-h-10 min-w-0 max-h-32 flex-1 resize-none px-2.5 sm:px-3"
          rows={1}
          disabled={isUploading}
          aria-keyshortcuts="/"
          title="Press / to jump to the message box"
          data-testid="input-message"
        />
        <Button
          type="button"
          onClick={() => void handleSend()}
          onMouseDown={(event) => event.preventDefault()}
          size="icon"
          disabled={(!message.trim() && !selectedFile && !selectedGif) || isUploading}
          data-testid="button-send"
        >
          <Send className="h-4 w-4" />
        </Button>
      </div>
      {gifPickerOpen && onSendGif && (
        <div className="glass-panel absolute bottom-20 left-4 z-30 w-[min(23rem,calc(100vw-2rem))] rounded-xl border p-3 shadow-xl">
          <div className="mb-3 flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={gifTab === "search" ? "secondary" : "ghost"}
              onClick={() => setGifTab("search")}
            >
              Search
            </Button>
            <Button
              type="button"
              size="sm"
              variant={gifTab === "favorites" ? "secondary" : "ghost"}
              onClick={() => setGifTab("favorites")}
            >
              <Star className="mr-1.5 h-3.5 w-3.5" />
              Favorites ({favorites.length})
            </Button>
          </div>
          {gifTab === "search" && <form
            className="mb-3 flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void searchGifs();
            }}
          >
            <Input
              value={gifQuery}
              onChange={(event) => {
                setGifQuery(event.target.value);
                setGifCursor(null);
              }}
              placeholder="Search GIFs"
              aria-label="Search GIFs"
              autoFocus
            />
            <Button type="submit" size="icon" variant="secondary" disabled={gifLoading}>
              {gifLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
            </Button>
          </form>}
          {gifTab === "search" && gifError && <p className="mb-2 text-xs text-destructive">{gifError}</p>}
          {gifTab === "search" && gifLoading && gifResults.length === 0 ? (
            <div className="flex h-24 items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading GIFs...
            </div>
          ) : gifTab === "search" && gifResults.length > 0 ? (
            <div className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto">
              {gifResults.map(renderGifOption)}
            </div>
          ) : gifTab === "favorites" && favorites.length > 0 ? (
            <div className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto">
              {favorites.map((favorite) => renderGifOption(toGifResult(favorite)))}
            </div>
          ) : gifTab === "favorites" ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Favorite GIFs from messages or search and they’ll show up here.
            </p>
          ) : !gifLoading && (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Search for a GIF to get started.
            </p>
          )}
          {gifTab === "search" && gifProviders.length > 0 && (
            <p className="mt-2 text-[10px] text-muted-foreground">
              Powered by {gifProviders.join(" and ")}
            </p>
          )}
          {gifTab === "search" && gifCursor &&
            (gifCursor.tenorPos !== null || gifCursor.giphyOffset !== null) && (
              <Button
                type="button"
                variant="outline"
                className="mt-2 w-full"
                onClick={() => void searchGifs(gifQuery, true)}
                disabled={gifLoading}
              >
                {gifLoading ? "Loading..." : "Load more GIFs"}
              </Button>
            )}
        </div>
      )}
      {(mentionSuggestions.length > 0 || showEveryoneSuggestion) && activeMention && (
        <div className="glass-panel absolute bottom-20 left-4 z-20 w-64 overflow-hidden rounded-xl border p-1 shadow-xl">
          {showEveryoneSuggestion && (
            <>
              <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Notify everyone
              </p>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-primary/10"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const start = activeMention.start;
                  const nextMessage = `${message.slice(0, start)}@everyone ${message.slice(cursorPosition)}`;
                  const nextCursor = start + "@everyone ".length;
                  setMessage(nextMessage);
                  setMentionUserIds((current) => new Set(current).add("@everyone"));
                  setCursorPosition(nextCursor);
                  requestAnimationFrame(() => {
                    textareaRef.current?.focus();
                    textareaRef.current?.setSelectionRange(nextCursor, nextCursor);
                  });
                }}
              >
                <AtSign className="h-4 w-4 text-destructive" />
                <span className="truncate font-semibold">@everyone</span>
              </button>
            </>
          )}
          {mentionSuggestions.length > 0 && (
            <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Mention someone
            </p>
          )}
          {mentionSuggestions.map((member) => {
            const label = member.displayName || member.username || member.firstName || "Member";
            return (
              <button
                key={member.id}
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-primary/10"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const start = activeMention.start;
                  const nextMessage = `${message.slice(0, start)}@${label} ${message.slice(cursorPosition)}`;
                  const nextCursor = start + label.length + 2;
                  setMessage(nextMessage);
                  setMentionUserIds((current) => new Set(current).add(member.id));
                  setCursorPosition(nextCursor);
                  requestAnimationFrame(() => {
                    textareaRef.current?.focus();
                    textareaRef.current?.setSelectionRange(nextCursor, nextCursor);
                  });
                }}
              >
                <AtSign className="h-4 w-4 text-primary" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
