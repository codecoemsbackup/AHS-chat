import { Fragment, useRef, useState, type ReactNode, type WheelEvent } from "react";
import { AtSign, Download, FileText, Reply, Star, Trash2 } from "lucide-react";
import UserAvatar from "./UserAvatar";
import CodeCoemsCrown from "./CodeCoemsCrown";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/fileUploads";
import type { MessageReactionSummary, MessageReplyPreview } from "@shared/schema";
import MessageReactions from "@/components/MessageReactions";
import useFavoriteGifs from "@/hooks/useFavoriteGifs";
import { Dialog, DialogContent } from "@/components/ui/dialog";

function getGifLinks(message: string): string[] {
  const links = new Set<string>();
  const urlPattern = /https?:\/\/[^\s<>]+/gi;
  let match: RegExpExecArray | null;
  while ((match = urlPattern.exec(message)) !== null) {
    const url = match[0].replace(/[),.!?;:\]]+$/, "");
    try {
      const parsed = new URL(url);
      const isGifFile = /\.gif$/i.test(parsed.pathname);
      const isGifCdn =
        parsed.hostname === "media.tenor.com" ||
        parsed.hostname === "media.giphy.com" ||
        /^media\d+\.giphy\.com$/i.test(parsed.hostname);
      if (isGifFile || isGifCdn) links.add(url);
    } catch {
      continue;
    }
  }
  return Array.from(links);
}

function renderTextWithLinks(text: string, keyPrefix: string): ReactNode[] {
  const urlPattern = /https?:\/\/[^\s<>]+/gi;
  const rendered: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = urlPattern.exec(text)) !== null) {
    const rawUrl = match[0];
    const url = rawUrl.replace(/[),.!?;:\]]+$/, "");
    if (!url) continue;
    const start = match.index;
    const end = start + url.length;
    if (start > lastIndex) {
      rendered.push(text.slice(lastIndex, start));
    }
    rendered.push(
      <a
        key={`${keyPrefix}-link-${start}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all underline underline-offset-2 hover:opacity-80"
      >
        {url}
      </a>,
    );
    if (end < start + rawUrl.length) {
      rendered.push(rawUrl.slice(url.length));
    }
    lastIndex = start + rawUrl.length;
  }

  if (lastIndex < text.length) rendered.push(text.slice(lastIndex));
  return rendered.length ? rendered : [text];
}

interface ChatBubbleProps {
  message: string;
  messageContent?: ReactNode;
  avatarContent?: ReactNode;
  timestamp: string;
  isSent: boolean;
  senderName?: string;
  senderColor?: string | null;
  avatarUrl?: string | null;
  attachment?: {
    url: string;
    name: string;
    mimeType: string;
    size: number;
  };
  canDelete?: boolean;
  onDelete?: () => void;
  reply?: MessageReplyPreview;
  onReply?: () => void;
  onJumpToReply?: (messageId: string) => void;
  mentionNames?: string[];
  isMentionedUser?: boolean;
  reactions?: MessageReactionSummary[];
  onToggleReaction?: (emoji: string) => Promise<void>;
  reactionsDisabled?: boolean;
}

export default function ChatBubble({
  message,
  messageContent,
  avatarContent,
  timestamp,
  isSent,
  senderName,
  senderColor,
  avatarUrl,
  attachment,
  canDelete = false,
  onDelete,
  reply,
  onReply,
  onJumpToReply,
  mentionNames = [],
  isMentionedUser = false,
  reactions = [],
  onToggleReaction,
  reactionsDisabled = false,
}: ChatBubbleProps) {
  const { isFavorite, toggleFavorite } = useFavoriteGifs();
  const [imagePreview, setImagePreview] = useState<{ url: string; name: string } | null>(null);
  const [imageZoom, setImageZoom] = useState({ scale: 1, x: 0, y: 0 });
  const imageZoomRef = useRef(imageZoom);
  const previewImageRef = useRef<HTMLImageElement>(null);
  const escapedMentionNames = mentionNames
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const mentionPattern = escapedMentionNames.length
    ? new RegExp(`(@(?:${escapedMentionNames.join("|")}))(?=$|[^\\p{L}\\p{M}\\p{N}_])`, "giu")
    : null;
  const messageParts = mentionPattern ? message.split(mentionPattern) : [message];
  const gifLinks = getGifLinks(message);

  const openImagePreview = (url: string, name: string) => {
    const zoom = { scale: 1, x: 0, y: 0 };
    imageZoomRef.current = zoom;
    setImageZoom(zoom);
    setImagePreview({ url, name });
  };

  const closeImagePreview = () => {
    setImagePreview(null);
    const zoom = { scale: 1, x: 0, y: 0 };
    imageZoomRef.current = zoom;
    setImageZoom(zoom);
  };

  const zoomImageAtPointer = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const image = previewImageRef.current;
    if (!image) return;

    const current = imageZoomRef.current;
    const bounds = image.getBoundingClientRect();
    const nextScale = Math.min(5, Math.max(1, current.scale * Math.exp(-event.deltaY * 0.002)));
    if (nextScale === current.scale) return;

    const pointX = (event.clientX - bounds.left) / current.scale;
    const pointY = (event.clientY - bounds.top) / current.scale;
    const baseLeft = bounds.left - current.x;
    const baseTop = bounds.top - current.y;
    const next = nextScale === 1
      ? { scale: 1, x: 0, y: 0 }
      : {
          scale: nextScale,
          x: event.clientX - baseLeft - pointX * nextScale,
          y: event.clientY - baseTop - pointY * nextScale,
        };
    imageZoomRef.current = next;
    setImageZoom(next);
  };

  return (
    <div
      className={`group mb-3 flex w-full gap-3 ${isSent ? "justify-end" : "justify-start"}`}
      data-testid={`message-${isSent ? "sent" : "received"}`}
    >
      {!isSent && senderName && (
        <div className="mt-5 shrink-0">
          {avatarContent || (
            <UserAvatar name={senderName} avatarUrl={avatarUrl || undefined} size="sm" />
          )}
        </div>
      )}
      <div
        className={`relative flex min-w-0 max-w-[min(42rem,85%)] flex-col ${
          isSent ? "items-end" : "items-start"
        }`}
      >
        {senderName && !isSent && (
          <span className="mb-1 inline-flex items-center gap-1 px-1 text-xs font-semibold text-muted-foreground" style={senderColor ? { color: senderColor } : undefined}>
            {senderName}
            <CodeCoemsCrown username={senderName} />
          </span>
        )}
        {reply && (
          <button
            type="button"
            className="mb-1 max-w-full border-l-2 border-primary/60 px-2 text-left text-xs text-muted-foreground hover:bg-muted/60"
            onClick={() => onJumpToReply?.(reply.id)}
            aria-label={`Jump to message from ${reply.senderName}`}
          >
            <span className="font-semibold text-primary">Replying to {reply.senderName}</span>
            <span className="block truncate">{reply.content || "Attachment"}</span>
          </button>
        )}
        {isMentionedUser && (
          <span className="mb-1 inline-flex items-center gap-1 rounded-md border border-amber-400 bg-amber-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-950 shadow-sm dark:bg-amber-300 dark:text-amber-950">
            <AtSign className="h-3 w-3" />
            You were mentioned
          </span>
        )}
        <div
          className={`relative inline-flex h-fit max-w-full rounded-2xl px-4 py-2 shadow-sm transition-shadow group-hover:shadow-md ${
            isSent
              ? "glass-bubble-sent rounded-br-md text-primary-foreground"
              : "glass-bubble rounded-bl-md border"
          } ${isMentionedUser ? "ring-2 ring-amber-400 ring-offset-2 ring-offset-background" : ""}`}
        >
          {message && (
            <div
              className={`m-0 break-words text-left text-sm leading-5 ${
                messageContent ? "" : "whitespace-pre-wrap"
              }`}
            >
              {messageContent ?? (
                <>
                  {messageParts.map((part, index) => {
                    const isMention =
                      index % 2 === 1 &&
                      mentionNames.some(
                        (name) => `@${name}`.toLowerCase() === part.toLowerCase(),
                      );
                    return isMention ? (
                      <span
                        key={`${part}-${index}`}
                        className={`mx-0.5 inline-flex items-center rounded-md border px-1.5 py-0.5 font-semibold leading-4 shadow-sm ${
                          isSent
                            ? "border-amber-100 bg-amber-300 text-amber-950 ring-2 ring-amber-200/80"
                            : "border-amber-500 bg-amber-100 text-amber-950 ring-1 ring-amber-300/80 dark:bg-amber-300 dark:text-amber-950"
                        }`}
                      >
                        {part}
                      </span>
                    ) : (
                      <Fragment key={`${part}-${index}`}>
                        {renderTextWithLinks(part, `message-${index}`)}
                      </Fragment>
                    );
                  })}
                  {gifLinks.map((url) => (
                    <Fragment key={url}>
                      <br />
                      <span className="group/gif relative mt-2 inline-block max-w-full">
                        <button
                          type="button"
                          onClick={() => openImagePreview(
                            url,
                            url.split("/").pop()?.split("?")[0] || "image.gif",
                          )}
                          aria-label="Preview GIF"
                        >
                          <img
                            src={url}
                            alt="GIF"
                            loading="lazy"
                            className="block max-h-64 max-w-full rounded object-contain"
                          />
                        </button>
                        {!isSent && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="icon"
                            className="absolute right-1 top-1 h-8 w-8 opacity-100 shadow md:opacity-0 md:group-hover/gif:opacity-100 md:group-focus-within/gif:opacity-100"
                            aria-label={isFavorite(url) ? "Remove GIF from favorites" : "Add GIF to favorites"}
                            title={isFavorite(url) ? "Remove from favorite GIFs" : "Add to favorite GIFs"}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              void toggleFavorite({ title: "GIF", url, previewUrl: url });
                            }}
                          >
                            <Star
                              className={`h-4 w-4 ${isFavorite(url) ? "fill-amber-400 text-amber-500" : ""}`}
                            />
                          </Button>
                        )}
                      </span>
                    </Fragment>
                  ))}
                </>
              )}
            </div>
          )}
          {attachment && (attachment.mimeType.toLowerCase() === "image/gif" ? (
            <span className="group/gif relative mt-2 inline-block max-w-full">
              <button
                type="button"
                onClick={() => openImagePreview(attachment.url, attachment.name)}
                aria-label={`Preview ${attachment.name}`}
              >
                <img
                  src={attachment.url}
                  alt={attachment.name}
                  className="max-h-64 max-w-full rounded object-contain"
                />
              </button>
              {!isSent && (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="absolute right-1 top-1 h-8 w-8 opacity-100 shadow md:opacity-0 md:group-hover/gif:opacity-100 md:group-focus-within/gif:opacity-100"
                  aria-label={isFavorite(attachment.url) ? "Remove GIF from favorites" : "Add GIF to favorites"}
                  title={isFavorite(attachment.url) ? "Remove from favorite GIFs" : "Add to favorite GIFs"}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void toggleFavorite({
                      title: attachment.name,
                      url: attachment.url,
                      previewUrl: attachment.url,
                      attachmentName: attachment.name,
                      attachmentMimeType: attachment.mimeType,
                      attachmentSize: attachment.size,
                    });
                  }}
                >
                  <Star
                    className={`h-4 w-4 ${isFavorite(attachment.url) ? "fill-amber-400 text-amber-500" : ""}`}
                  />
                </Button>
              )}
            </span>
          ) : (
            ["image/jpeg", "image/png", "image/webp"].includes(attachment.mimeType.toLowerCase()) ? (
              <button
                type="button"
                className="mt-1 block max-w-full"
                onClick={() => openImagePreview(attachment.url, attachment.name)}
                aria-label={`Preview ${attachment.name}`}
              >
                <img
                  src={attachment.url}
                  alt={attachment.name}
                  className="max-h-64 max-w-full rounded object-contain"
                />
              </button>
            ) : (
              <a
                href={attachment.url}
                target="_blank"
                rel="noreferrer"
                download={attachment.name}
                className="mt-1 flex max-w-full items-center gap-2 rounded-lg border border-current/15 bg-background/50 p-2 text-left transition-colors hover:bg-background/80"
              >
                <FileText className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{attachment.name}</span>
                  <span className="block text-[11px] opacity-70">
                    {formatFileSize(attachment.size)}
                  </span>
                </span>
                <Download className="h-4 w-4 shrink-0 opacity-70" />
              </a>
            )
          ))}
          {canDelete && onDelete && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute -right-8 top-1 h-7 w-7 bg-background/90 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              onClick={onDelete}
              aria-label="Delete message"
            >
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
            </Button>
          )}
          {onReply && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute -right-8 top-9 h-7 w-7 bg-background/90 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              onClick={onReply}
              aria-label="Reply to message"
            >
              <Reply className="h-3.5 w-3.5 text-primary" />
            </Button>
          )}
        </div>
        {onToggleReaction && (
          <MessageReactions
            reactions={reactions}
            onToggle={onToggleReaction}
            disabled={reactionsDisabled}
          />
        )}
        <span
          className={`pointer-events-none absolute -bottom-5 text-[11px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 ${
            isSent ? "right-1" : "left-1"
          }`}
        >
          {timestamp}
        </span>
      </div>
      <Dialog open={imagePreview !== null} onOpenChange={(open) => {
        if (!open) closeImagePreview();
      }}>
        <DialogContent className="flex max-h-[95dvh] w-[95vw] max-w-5xl items-center justify-center border-0 bg-black/90 p-12">
          {imagePreview && (
            <>
              <a
                href={imagePreview.url}
                download={imagePreview.name}
                className="absolute right-12 top-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                aria-label={`Download ${imagePreview.name}`}
                title="Download image"
              >
                <Download className="h-4 w-4" />
              </a>
              <div
                className="flex h-[80dvh] w-full items-center justify-center overflow-hidden"
                onWheel={zoomImageAtPointer}
                aria-label="Image preview. Scroll to zoom."
              >
                <img
                  ref={previewImageRef}
                  src={imagePreview.url}
                  alt={imagePreview.name}
                  draggable={false}
                  className="max-h-[80dvh] max-w-full select-none object-contain"
                  style={{
                    transform: `translate(${imageZoom.x}px, ${imageZoom.y}px) scale(${imageZoom.scale})`,
                    transformOrigin: "top left",
                  }}
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
