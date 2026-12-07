import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Menu, MessageSquare, Pencil, X } from "lucide-react";
import type {
  DmConversationWithPeer,
  DmMessageWithSender,
  MessagePage,
  MessageReplyPreview,
  MessageReactionSummary,
} from "@shared/schema";
import ChatBubble from "@/components/ChatBubble";
import CodeCoemsCrown from "@/components/CodeCoemsCrown";
import VoiceJoinButton, { type VoiceRoomTarget } from "@/components/VoiceJoinButton";
import MessageInput, { type GifResult } from "@/components/MessageInput";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { fileToDataUrl } from "@/lib/fileUploads";
import { apiRequest } from "@/lib/queryClient";
import { resolveGifAttachment } from "@/lib/gifs";

const MESSAGE_PAGE_SIZE = 30;

interface DirectMessagePanelProps {
  conversation: DmConversationWithPeer;
  currentUserId: string;
  onOpenNavigation: () => void;
  onBack: () => void;
  onRespond: (accepted: boolean) => void;
  onCancelRequest: () => void;
  onEditNickname: () => void;
  activeVoiceRoom: VoiceRoomTarget | null;
  onJoinVoice: (target: VoiceRoomTarget) => void;
}

export default function DirectMessagePanel({
  conversation,
  currentUserId,
  onOpenNavigation,
  onBack,
  onRespond,
  onCancelRequest,
  onEditNickname,
  activeVoiceRoom,
  onJoinVoice,
}: DirectMessagePanelProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<MessageReplyPreview | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageScrollAreaRef = useRef<HTMLDivElement>(null);
  const scrollRestoreRef = useRef<{
    element: HTMLElement;
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);
  const loadingOlderRef = useRef(false);
  const previousMessagesRef = useRef<{ conversationId: string; lastMessageId?: string }>({
    conversationId: conversation.id,
  });
  const isSelfConversation = conversation.peer.id === currentUserId;
  const peerName = isSelfConversation
    ? "Your notes"
    : conversation.peer.nickname ||
      conversation.peer.displayName ||
      conversation.peer.username ||
      conversation.peer.firstName ||
      "Member";
  const messagesUrl = `/api/dms/${conversation.id}/messages`;
  const { data: messagePage, isLoading } = useQuery<MessagePage<DmMessageWithSender>>({
    queryKey: [messagesUrl],
    enabled: conversation.status === "accepted",
    staleTime: 0,
  });
  const messages = messagePage?.messages || [];

  useLayoutEffect(() => {
    const previous = previousMessagesRef.current;
    const lastMessageId = messages[messages.length - 1]?.id;
    const restore = scrollRestoreRef.current;
    if (restore) {
      restore.element.scrollTop =
        restore.scrollTop + (restore.element.scrollHeight - restore.scrollHeight);
      scrollRestoreRef.current = null;
    } else if (
      !isLoading &&
      messages.length > 0 &&
      (
        previous.conversationId !== conversation.id ||
        previous.lastMessageId !== lastMessageId
      )
    ) {
      const viewport = messageScrollAreaRef.current?.querySelector<HTMLElement>(
        "[data-radix-scroll-area-viewport]",
      );
      if (viewport) {
        viewport.scrollTop = viewport.scrollHeight;
        requestAnimationFrame(() => {
          viewport.scrollTop = viewport.scrollHeight;
        });
      } else {
        messagesEndRef.current?.scrollIntoView();
      }
    }
    previousMessagesRef.current = { conversationId: conversation.id, lastMessageId };
  }, [messages, conversation.id, isLoading]);

  const loadOlderMessages = async (element: HTMLElement) => {
    if (
      element.scrollTop > 40 ||
      !messagePage?.hasMore ||
      loadingOlderRef.current ||
      !messages.length
    ) {
      return;
    }
    const oldestMessage = messages[0];
    if (!oldestMessage.createdAt) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    scrollRestoreRef.current = {
      element,
      scrollHeight: element.scrollHeight,
      scrollTop: element.scrollTop,
    };
    const params = new URLSearchParams({
      limit: String(MESSAGE_PAGE_SIZE),
      beforeCreatedAt: new Date(oldestMessage.createdAt).toISOString(),
      beforeId: oldestMessage.id,
    });
    try {
      const olderPage: MessagePage<DmMessageWithSender> = await apiRequest(
        `${messagesUrl}?${params}`,
        "GET",
      );
      queryClient.setQueryData<MessagePage<DmMessageWithSender>>(
        [messagesUrl],
        (current) => {
          if (!current) return olderPage;
          const existingIds = new Set(current.messages.map((message) => message.id));
          const olderMessages = olderPage.messages.filter((message) => !existingIds.has(message.id));
          return { hasMore: olderPage.hasMore, messages: [...olderMessages, ...current.messages] };
        },
      );
      if (!olderPage.messages.length) scrollRestoreRef.current = null;
    } catch (error: any) {
      scrollRestoreRef.current = null;
      toast({
        title: "Couldn't load older messages",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  };

  const jumpToMessage = async (messageId: string) => {
    const queryKey = [messagesUrl];
    let page = queryClient.getQueryData<MessagePage<DmMessageWithSender>>(queryKey);
    try {
      while (page?.hasMore && !page.messages.some((message) => message.id === messageId)) {
        const oldestMessage = page.messages[0];
        if (!oldestMessage?.createdAt) break;
        const params = new URLSearchParams({
          limit: String(MESSAGE_PAGE_SIZE),
          beforeCreatedAt: new Date(oldestMessage.createdAt).toISOString(),
          beforeId: oldestMessage.id,
        });
        const olderPage: MessagePage<DmMessageWithSender> = await apiRequest(
          `${messagesUrl}?${params}`,
          "GET",
        );
        const existingIds = new Set(page.messages.map((message) => message.id));
        page = {
          hasMore: olderPage.hasMore,
          messages: [
            ...olderPage.messages.filter((message) => !existingIds.has(message.id)),
            ...page.messages,
          ],
        };
        queryClient.setQueryData(queryKey, page);
        if (!olderPage.messages.length) break;
      }
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const target = Array.from(
        document.querySelectorAll<HTMLElement>("[data-message-id]"),
      ).find((element) => element.dataset.messageId === messageId);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        toast({
          title: "Original message unavailable",
          description: "This message may have been deleted.",
          variant: "destructive",
        });
      }
    } catch (error: any) {
      toast({
        title: "Couldn't open original message",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const sendMessage = async (
    draft: string,
    file?: File,
    gif?: GifResult,
    replyToId?: string,
  ) => {
    const content = draft.trim();
    if ((!content && !file && !gif) || sending) return;
    setSending(true);
    try {
      let attachment;
      if (file) {
        const uploaded = await apiRequest("/api/uploads", "POST", {
          dataUrl: await fileToDataUrl(file),
          fileName: file.name,
        });
        attachment = {
          attachmentUrl: uploaded.url,
          attachmentName: uploaded.originalName,
          attachmentMimeType: uploaded.mimeType,
          attachmentSize: uploaded.size,
        };
      } else if (gif) {
        attachment = await resolveGifAttachment(gif);
      }
      const message: DmMessageWithSender = await apiRequest(messagesUrl, "POST", {
        content: gif && !attachment
          ? [content, gif.url].filter(Boolean).join("\n")
          : content,
        replyToId,
        ...attachment,
      });
      queryClient.setQueryData<MessagePage<DmMessageWithSender>>(
        [messagesUrl],
        (current) => current
          ? current.messages.some((item) => item.id === message.id)
            ? current
            : { ...current, messages: [...current.messages, message] }
          : { messages: [message], hasMore: false },
      );
      setReplyingTo(null);
      await queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
    } catch (error: any) {
      toast({
        title: "Message not sent",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    const result: { added: boolean; reactions: MessageReactionSummary[] } = await apiRequest(
      `${messagesUrl}/${messageId}/reactions`,
      "POST",
      { emoji },
    );
    queryClient.setQueryData<MessagePage<DmMessageWithSender>>(
      [messagesUrl],
      (current) => current
        ? {
            ...current,
            messages: current.messages.map((message) =>
              message.id === messageId ? { ...message, reactions: result.reactions } : message,
            ),
          }
        : current,
    );
  };

  return (
    <>
      <header className="chat-main-header glass-panel flex h-[4.5rem] shrink-0 items-center gap-2 border-x-0 border-t-0 px-3 sm:gap-3 sm:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 lg:hidden"
          onClick={onOpenNavigation}
          aria-label="Open chats and channels"
        >
          <Menu className="h-5 w-5" />
        </Button>
        <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back to channels">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10">
          {conversation.peer.profileImageUrl ? (
            <img src={conversation.peer.profileImageUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <MessageSquare className="h-4 w-4 text-primary" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="flex min-w-0 items-center gap-1 truncate font-semibold" style={{ color: conversation.peer.usernameColor }}>
            {peerName}
            <CodeCoemsCrown username={conversation.peer.username} />
          </h1>
          <p className="text-xs text-muted-foreground">
            {isSelfConversation
              ? "Private notes only you can see"
              : conversation.peer.customStatus ||
              (conversation.status === "accepted" ? "Direct message" : "Direct message request")}
          </p>
        </div>
        {conversation.status === "accepted" && !isSelfConversation && (
          <>
            <VoiceJoinButton
              target={{
                roomType: "dm",
                roomId: conversation.id,
                roomLabel: peerName,
              }}
              activeRoom={activeVoiceRoom}
              onJoin={onJoinVoice}
            />
            <Button
              variant="ghost"
              size="icon"
              onClick={onEditNickname}
              aria-label={`Edit your nickname for ${conversation.peer.username || "friend"}`}
              title="Edit your private friend nickname"
            >
              <Pencil className="h-4 w-4" />
            </Button>
          </>
        )}
      </header>

      {conversation.status === "accepted" ? (
        <>
          <ScrollArea
            ref={messageScrollAreaRef}
            className="min-h-0 flex-1 px-4 py-6 sm:px-8"
            onScrollCapture={(event) => {
              void loadOlderMessages(event.target as HTMLElement);
            }}
          >
            <div className="mx-auto max-w-4xl">
              {loadingOlder && (
                <p className="mb-4 text-center text-xs text-muted-foreground">Loading older messages...</p>
              )}
              {isLoading ? (
                <div className="space-y-4">
                  <div className="h-12 w-2/3 animate-pulse rounded-lg bg-muted" />
                  <div className="ml-auto h-12 w-1/2 animate-pulse rounded-lg bg-muted" />
                </div>
              ) : messages.length ? (
                messages.map((message) => (
                  <div key={message.id} data-message-id={message.id}>
                    <ChatBubble
                      message={message.content}
                      timestamp={message.createdAt
                        ? new Date(message.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "Now"}
                      isSent={message.senderId === currentUserId}
                      senderName={message.sender.nickname || message.sender.displayName || message.sender.username || message.sender.firstName || "Member"}
                      senderColor={message.sender.usernameColor}
                      avatarUrl={message.sender.profileImageUrl}
                      reply={message.reply}
                      onJumpToReply={jumpToMessage}
                      onReply={() =>
                        setReplyingTo({
                          id: message.id,
                          content: message.content,
                          senderId: message.senderId,
                          senderName:
                            message.sender.nickname || message.sender.displayName || message.sender.username || message.sender.firstName || "Member",
                        })
                      }
                      attachment={
                        message.attachmentUrl &&
                        message.attachmentName &&
                        message.attachmentMimeType &&
                        message.attachmentSize
                          ? {
                              url: message.attachmentUrl,
                              name: message.attachmentName,
                              mimeType: message.attachmentMimeType,
                              size: message.attachmentSize,
                            }
                          : undefined
                      }
                      reactions={message.reactions}
                      onToggleReaction={(emoji) => toggleReaction(message.id, emoji)}
                    />
                  </div>
                ))
              ) : (
                <div className="flex min-h-[45vh] flex-col items-center justify-center text-center">
                  <MessageSquare className="mb-3 h-9 w-9 text-muted-foreground" />
                  <h2 className="font-semibold">This is the start of your conversation</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Send a message to {peerName}.</p>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </ScrollArea>
          <MessageInput
            placeholder={`Message ${peerName}`}
            isUploading={sending}
            replyTo={replyingTo || undefined}
            onCancelReply={() => setReplyingTo(null)}
            onSendMessage={(content, file, replyToId) =>
              sendMessage(content, file, undefined, replyToId)
            }
            onSendGif={(gif, content, replyToId) =>
              sendMessage(content, undefined, gif, replyToId)
            }
            onFileError={(message) =>
              toast({
                title: "File not attached",
                description: message,
                variant: "destructive",
              })
            }
          />
        </>
      ) : conversation.isIncoming ? (
        <div className="flex flex-1 items-center justify-center px-6 py-10">
          <section className="w-full max-w-md border-y border-border py-7 text-center">
            <MessageSquare className="mx-auto mb-3 h-8 w-8 text-primary" />
            <h2 className="text-lg font-semibold">Friend request</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
              {peerName} wants to add you as a friend. Accept to add them to your Friends list and open your chat.
            </p>
            <div className="mt-6 flex justify-center gap-2">
              <Button onClick={() => onRespond(true)}>
                <Check className="mr-2 h-4 w-4" />Accept friend request
              </Button>
              <Button variant="outline" onClick={() => onRespond(false)}>
                <X className="mr-2 h-4 w-4" />Decline
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center px-6 py-10">
          <section className="w-full max-w-md border-y border-border py-7 text-center">
            <MessageSquare className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <h2 className="text-lg font-semibold">Friend request sent</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
              {peerName} will appear in your Friends list when they accept.
            </p>
            <Button className="mt-6" variant="outline" onClick={onCancelRequest}>
              Cancel request
            </Button>
          </section>
        </div>
      )}
    </>
  );
}
