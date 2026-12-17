import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Hash,
  Headphones,
  StickyNote,
  ClipboardCheck,
  Megaphone,
  LockKeyhole,
  Vote,
  UsersRound,
  LogOut,
  MessageSquare,
  Search,
  Settings,
  Palette,
  Users,
  Crown,
  Lightbulb,
  Camera,
  Pencil,
  Bell,
  BellOff,
  Globe2,
  ExternalLink,
  PanelTop,
  X,
  Check,
  UserPlus,
  Menu,
  ScrollText,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { usePendingSuggestionCounts } from "@/hooks/usePendingSuggestionCounts";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { resolveGifAttachment } from "@/lib/gifs";
import { getSocket } from "@/lib/socket";
import { fileToDataUrl, MAX_AVATAR_BYTES } from "@/lib/fileUploads";
import type {
  Channel,
  DmConversationWithPeer,
  DmMessageWithSender,
  MessageReplyPreview,
  MessagePage,
  MessageReactionEvent,
  MessageReactionSummary,
  PublishedRule,
  GroupChatMessageWithSender,
  GroupChatWithMembers,
  Server,
  ServerMessageWithRelations,
  StaffAuditLog,
  User,
} from "@shared/schema";
import ChatBubble from "@/components/ChatBubble";
import MessageInput, {
  type GifResult,
  type MentionMember,
} from "@/components/MessageInput";
import PollCard from "@/components/PollCard";
import PollCreateDialog from "@/components/PollCreateDialog";
import UserAvatar from "@/components/UserAvatar";
import CodeCoemsCrown from "@/components/CodeCoemsCrown";
import TitanBotAvatar from "@/components/TitanBotAvatar";
import PendingSuggestionBadge from "@/components/PendingSuggestionBadge";
import VoiceChatRoom from "@/components/VoiceChatRoom";
import VoiceJoinButton, { type VoiceRoomTarget } from "@/components/VoiceJoinButton";
import AvatarCropDialog from "@/components/AvatarCropDialog";
import ThemeToggle from "@/components/ThemeToggle";
import BrandLogo from "@/components/BrandLogo";
import UsernameSetup from "@/components/UsernameSetup";
import ServerSettingsDialog, {
  type ServerMember,
} from "@/components/ServerSettingsDialog";
import DirectMessagePanel from "@/components/DirectMessagePanel";
import GroupChatPanel from "@/components/GroupChatPanel";
import RealNameSetup from "@/components/RealNameSetup";
import EmailSetup from "@/components/EmailSetup";
import AppearanceSettingsDialog from "@/components/AppearanceSettingsDialog";
import ScramjetBrowserPanel from "@/components/ScramjetBrowserPanel";
import ScramjetBrowserPage from "@/pages/scramjet-browser";
import { applyUserThemeColor } from "@/lib/userAppearance";
import { applyReactionEvent } from "@/lib/messageReactions";
import { useLocation } from "wouter";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface ServerData {
  server: Server;
  channels: Channel[];
  members: ServerMember[];
}

const ADMIN_ONLY_CHANNELS = new Set(["announcements", "polls", "staff", "audit-log"]);
const MESSAGE_PAGE_SIZE = 30;
const TITAN_BOT_ID = "titan-bot";
const TitanBotPanel = lazy(() => import("@/components/TitanBotPanel"));

function openScramjetTab(aboutBlank: boolean): Window {
  const tab = window.open(aboutBlank ? "about:blank" : "/browser", "_blank");
  if (!tab) throw new Error("The new tab was blocked. Allow pop-ups and try again.");

  tab.opener = null;
  if (aboutBlank) {
    tab.document.title = "AHS-chat";
    tab.document.documentElement.style.cssText = "height:100%;margin:0";
    tab.document.body.style.cssText = "height:100%;margin:0;overflow:hidden";
    const frame = tab.document.createElement("iframe");
    frame.src = new URL("/browser", window.location.href).href;
    frame.title = "AHS-chat";
    frame.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "no-referrer";
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
    tab.document.body.append(frame);
  }
  return tab;
}

function createTitanBotConversation(userId: string): DmConversationWithPeer {
  const now = new Date();
  return {
    id: TITAN_BOT_ID,
    participantOneId: userId,
    participantTwoId: TITAN_BOT_ID,
    requesterId: userId,
    status: "accepted",
    createdAt: now,
    updatedAt: now,
    peer: {
      id: TITAN_BOT_ID,
      username: TITAN_BOT_ID,
      displayName: null,
      firstName: "Titan Bot",
      profileImageUrl: "/titan-bot.svg",
      status: "online",
      customStatus: "AI assistant",
      isOwner: false,
      usernameColor: "hsl(var(--primary))",
      nickname: null,
    },
    isIncoming: false,
  };
}

function ConnectionQualityIcon({
  bars,
  connected,
}: {
  bars: number;
  connected: boolean;
}) {
  const color = !connected
    ? "#ffffff"
    : bars === 3
      ? "#22c55e"
      : bars === 2
        ? "#eab308"
        : "#ef4444";

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="h-4 w-4 shrink-0"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
    >
      <path d="M2.5 8.5a15 15 0 0 1 19 0" stroke={color} opacity={connected && bars < 3 ? 0.2 : 1} />
      <path d="M6 12a10 10 0 0 1 12 0" stroke={color} opacity={connected && bars < 2 ? 0.2 : 1} />
      <path d="M9.5 15.5a5 5 0 0 1 5 0" stroke={color} opacity={connected && bars < 1 ? 0.2 : 1} />
      <circle cx="12" cy="19" r="1" fill={color} stroke={color} />
      {!connected && <path d="M4 4l16 16" stroke="#ef4444" />}
    </svg>
  );
}

interface ChannelUnread {
  messageCount: number;
  mentionCount: number;
}

function isAdminOnlyChannel(channelName: string) {
  return ADMIN_ONLY_CHANNELS.has(channelName.trim().toLowerCase());
}

function isRulesChannel(channelName: string) {
  return channelName.trim().toLowerCase() === "rules";
}

function isAnnouncementsChannel(channelName: string) {
  return channelName.trim().toLowerCase() === "announcements";
}

function isPollsChannel(channelName: string) {
  return channelName.trim().toLowerCase() === "polls";
}

function isStaffChannel(channelName: string) {
  return channelName.trim().toLowerCase() === "staff";
}

function isAuditLogChannel(channelName: string) {
  return channelName.trim().toLowerCase() === "audit-log";
}

function getChannelPath(channel: Channel) {
  return `/server/${encodeURIComponent(channel.name.trim().toLowerCase())}`;
}

function getDmPath(conversation: DmConversationWithPeer) {
  return `/dms/${encodeURIComponent(conversation.peer.username || conversation.peer.id)}`;
}

function decodePathSegment(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export default function ChatPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { counts: pendingSuggestionCounts, error: pendingSuggestionCountsError } =
    usePendingSuggestionCounts();
  const currentUserId = user?.id ?? "";
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [location, setLocation] = useLocation();
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [selectedDmId, setSelectedDmId] = useState<string | null>(null);
  const [selectedGroupChatId, setSelectedGroupChatId] = useState<string | null>(null);
  const [activeVoiceRoom, setActiveVoiceRoom] = useState<VoiceRoomTarget | null>(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState<ServerMember | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [scramjetOpen, setScramjetOpen] = useState(false);
  const [discordOpen, setDiscordOpen] = useState(false);
  const [groupChatCreateOpen, setGroupChatCreateOpen] = useState(false);
  const [groupChatName, setGroupChatName] = useState("");
  const [groupChatMemberIds, setGroupChatMemberIds] = useState<string[]>([]);
  const [groupChatCreating, setGroupChatCreating] = useState(false);
  const [nicknameDialogOpen, setNicknameDialogOpen] = useState(false);
  const [friendNicknameDraft, setFriendNicknameDraft] = useState("");
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [statusDraft, setStatusDraft] = useState("");
  const [statusSaving, setStatusSaving] = useState(false);
  const [doNotDisturb, setDoNotDisturb] = useState(false);
  const [dndSaving, setDndSaving] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Set<string>>(new Set());
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [pollCreateOpen, setPollCreateOpen] = useState(false);
  const [pollCreating, setPollCreating] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [avatarCropOpen, setAvatarCropOpen] = useState(false);
  const [avatarCropSource, setAvatarCropSource] = useState<string | null>(null);
  const [membersOpen, setMembersOpen] = useState(true);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [mobileMembersOpen, setMobileMembersOpen] = useState(false);
  const [replyingTo, setReplyingTo] = useState<MessageReplyPreview | null>(null);
  const [channelUnread, setChannelUnread] = useState<Record<string, ChannelUnread>>({});
  const [dmUnreadCounts, setDmUnreadCounts] = useState<Record<string, number>>({});
  const [dmUnreadLoadedUserId, setDmUnreadLoadedUserId] = useState<string | null>(null);
  const joinVoiceRoom = (target: VoiceRoomTarget) => setActiveVoiceRoom(target);
  const clearVoiceRoom = (roomType: VoiceRoomTarget["roomType"], roomId: string) => {
    setActiveVoiceRoom((current) =>
      current?.roomType === roomType && current.roomId === roomId ? null : current,
    );
  };
  const openBrowserTab = (aboutBlank: boolean) => {
    try {
      const tab = openScramjetTab(aboutBlank);
      if (aboutBlank) {
        tab.addEventListener("beforeunload", (event) => {
          event.preventDefault();
          event.returnValue = "";
        });
      }
    } catch (error) {
      console.error("Couldn't open the Scramjet browser tab", error);
      toast({
        title: "Couldn't open browser tab",
        description: error instanceof Error ? error.message : "Allow pop-ups and try again.",
        variant: "destructive",
      });
    }
  };
  const unreadLoadedForUser = useRef<string | null>(null);
  const selectedChannelRef = useRef<string | null>(null);
  const selectedDmRef = useRef<string | null>(null);
  const selectedGroupChatRef = useRef<string | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const channelScrollAreaRef = useRef<HTMLDivElement>(null);
  const channelScrollRestoreRef = useRef<{
    element: HTMLElement;
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);
  const previousChannelMessagesRef = useRef<{ channelId: string | null; lastMessageId?: string }>({
    channelId: null,
  });

  useEffect(() => {
    const root = document.documentElement;
    const updateTheme = () => applyUserThemeColor(user?.themeColor);
    updateTheme();
    const observer = new MutationObserver(updateTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      applyUserThemeColor();
    };
  }, [user?.themeColor]);
  const loadingOlderChannelRef = useRef(false);
  const [loadingOlderChannel, setLoadingOlderChannel] = useState(false);
  const [connectionPing, setConnectionPing] = useState<number | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const dmNotificationAudioRef = useRef<HTMLAudioElement | null>(null);
  const doNotDisturbRef = useRef(false);

  const { data: serverData, isLoading: serverLoading } = useQuery<ServerData>({
    queryKey: ["/api/server"],
    enabled: !!user,
  });
  const {
    data: dmConversations = [],
    isLoading: dmConversationsLoading,
  } = useQuery<DmConversationWithPeer[]>({
    queryKey: ["/api/dms"],
    enabled: !!user,
  });
  const { data: groupChats = [], isLoading: groupChatsLoading } = useQuery<GroupChatWithMembers[]>({
    queryKey: ["/api/group-chats"],
    enabled: !!user,
  });
  const titanBotConversation = useMemo(
    () => user ? createTitanBotConversation(user.id) : null,
    [user?.id],
  );
  const dmConversationsWithBot = useMemo(
    () => titanBotConversation ? [titanBotConversation, ...dmConversations] : dmConversations,
    [dmConversations, titanBotConversation],
  );
  const channels = serverData?.channels || [];
  const members = serverData?.members || [];
  const currentMember = user ? members.find((member) => member.id === user.id) : undefined;
  const currentStatus = currentMember?.status || user?.status || "offline";
  const channelRouteMatch = location.match(/^\/server\/([^/]+)\/?$/);
  const channelRouteName = channelRouteMatch
    ? decodePathSegment(channelRouteMatch[1]).trim().toLowerCase()
    : null;
  const routedChannel = channelRouteName
    ? channels.find(
        (channel) => channel.name.trim().toLowerCase() === channelRouteName,
      )
    : undefined;
  const orderedChannels = useMemo(() => {
    const displayOrder = new Map([
      ["rules", 0],
      ["announcements", 1],
      ["polls", 2],
      ["general", 3],
      ["staff", 4],
      ["audit-log", 5],
    ]);
    return [...channels].sort((a, b) => {
      const aOrder = displayOrder.get(a.name.trim().toLowerCase()) ?? 5;
      const bOrder = displayOrder.get(b.name.trim().toLowerCase()) ?? 5;
      return aOrder - bOrder || a.position - b.position;
    });
  }, [channels]);
  const regularChannels = orderedChannels.filter(
    (channel) =>
      channel.type === "text" &&
      !isStaffChannel(channel.name) &&
      !isAuditLogChannel(channel.name),
  );
  const voiceChannels = orderedChannels.filter((channel) => channel.type === "voice");
  const staffChannels = orderedChannels.filter(
    (channel) =>
      channel.type === "text" &&
      (isStaffChannel(channel.name) || isAuditLogChannel(channel.name)),
  );
  const defaultChannel =
    channels.find((channel) => channel.name.trim().toLowerCase() === "general") || channels[0];
  const activeChannelId =
    routedChannel?.id ||
    (!selectedDmId && !selectedGroupChatId ? selectedChannelId : null) ||
    defaultChannel?.id ||
    null;
  const viewedChannelId = selectedDmId || selectedGroupChatId ? null : activeChannelId;
  const activeChannel = channels.find((channel) => channel.id === activeChannelId);
  const voiceChannelActive = activeChannel?.type === "voice";
  const adminOnlyChannel = !!activeChannel && isAdminOnlyChannel(activeChannel.name);
  const rulesChannelActive = !!activeChannel && isRulesChannel(activeChannel.name);
  const pollsChannel =
    !!activeChannel && activeChannel.name.trim().toLowerCase() === "polls";
  const auditLogActive = !!activeChannel && isAuditLogChannel(activeChannel.name);
  const canSendMessages =
    !!user && !auditLogActive && !rulesChannelActive && (!adminOnlyChannel || user.isAdmin);

  const { data: messagePage, isLoading: messagesLoading } = useQuery<
    MessagePage<ServerMessageWithRelations>
  >({
    queryKey: activeChannelId
      ? [`/api/channels/${activeChannelId}/messages`]
      : ["/api/channels/none/messages"],
    enabled: !!activeChannelId && !voiceChannelActive && !selectedDmId && !selectedGroupChatId && !auditLogActive && !rulesChannelActive,
    staleTime: 0,
  });
  const messages = messagePage?.messages || [];
  const rulesQuery = useQuery<PublishedRule[]>({
    queryKey: ["/api/rules"],
    enabled: rulesChannelActive,
    refetchInterval: rulesChannelActive ? 30_000 : false,
  });
  const publishedRules = rulesQuery.data || [];
  const staffAuditQuery = useQuery<StaffAuditLog[]>({
    queryKey: activeChannelId
      ? [`/api/channels/${activeChannelId}/audit-logs`]
      : ["/api/channels/none/audit-logs"],
    enabled:
      !!user?.isAdmin &&
      !!activeChannel &&
      (isStaffChannel(activeChannel.name) || isAuditLogChannel(activeChannel.name)),
  });
  const staffAuditLogs = staffAuditQuery.data || [];

  useEffect(() => {
    if (location === "/" || location === "") {
      if (!channels.length) return;
      setSelectedDmId(null);
      setSelectedGroupChatId(null);
      setSelectedChannelId(defaultChannel?.id || null);
      if (defaultChannel) setLocation(getChannelPath(defaultChannel));
      return;
    }

    const channelMatch = location.match(/^\/server\/([^/]+)\/?$/);
    if (channelMatch) {
      if (!channels.length) return;
      const channelName = decodePathSegment(channelMatch[1]).trim().toLowerCase();
      const channel = channels.find(
        (candidate) => candidate.name.trim().toLowerCase() === channelName,
      );
      if (channel) {
        setSelectedDmId(null);
        setSelectedGroupChatId(null);
        setSelectedChannelId(channel.id);
      } else if (defaultChannel) {
        setSelectedDmId(null);
        setSelectedGroupChatId(null);
        setSelectedChannelId(defaultChannel.id);
        setLocation(getChannelPath(defaultChannel));
      }
      return;
    }

    const groupMatch = location.match(/^\/groups\/([^/]+)\/?$/);
    if (groupMatch) {
      if (groupChatsLoading) return;
      const groupChat = groupChats.find(
        (candidate) => candidate.id === decodePathSegment(groupMatch[1]),
      );
      if (groupChat) {
        setSelectedDmId(null);
        setSelectedGroupChatId(groupChat.id);
      } else if (defaultChannel) {
        setSelectedDmId(null);
        setSelectedGroupChatId(null);
        setSelectedChannelId(defaultChannel.id);
        setLocation(getChannelPath(defaultChannel));
      }
      return;
    }

    const dmMatch = location.match(/^\/dms\/([^/]+)\/?$/);
    if (dmMatch) {
      if (dmConversationsLoading) return;
      const peerRoute = decodePathSegment(dmMatch[1]).toLowerCase();
      const conversation = dmConversationsWithBot.find(
        (candidate) =>
          candidate.peer.id.toLowerCase() === peerRoute ||
          candidate.peer.username?.toLowerCase() === peerRoute,
      );
      if (conversation) {
        setSelectedGroupChatId(null);
        setSelectedDmId(conversation.id);
      } else if (defaultChannel) {
        setSelectedDmId(null);
        setSelectedGroupChatId(null);
        setSelectedChannelId(defaultChannel.id);
        setLocation(getChannelPath(defaultChannel));
      }
    }
  }, [
    channels,
    defaultChannel,
    dmConversations,
    dmConversationsWithBot,
    dmConversationsLoading,
    groupChats,
    groupChatsLoading,
    location,
    setLocation,
  ]);

  useEffect(() => {
    selectedChannelRef.current = viewedChannelId;
    selectedDmRef.current = selectedDmId;
    selectedGroupChatRef.current = selectedGroupChatId;
    setTypingUsers(new Set());
    setReplyingTo(null);
    if (viewedChannelId) {
      setChannelUnread((previous) => {
        if (!previous[viewedChannelId]) return previous;
        const next = { ...previous };
        delete next[viewedChannelId];
        return next;
      });
    }
  }, [selectedDmId, selectedGroupChatId, viewedChannelId]);

  useEffect(() => {
    unreadLoadedForUser.current = null;
    if (!user?.id) {
      setChannelUnread({});
      return;
    }

    try {
      const saved = JSON.parse(
        localStorage.getItem(`ahs-chat-channel-unread:${user.id}`) || "{}",
      ) as Record<string, Partial<ChannelUnread>>;
      const restored: Record<string, ChannelUnread> = {};
      for (const [channelId, counts] of Object.entries(saved)) {
        if (channelId === viewedChannelId) continue;
        if (
          typeof counts?.messageCount === "number" &&
          typeof counts?.mentionCount === "number"
        ) {
          restored[channelId] = {
            messageCount: Math.max(0, Math.floor(counts.messageCount)),
            mentionCount: Math.max(0, Math.floor(counts.mentionCount)),
          };
        }
      }
      setChannelUnread(restored);
    } catch {
      setChannelUnread({});
    }
    unreadLoadedForUser.current = user.id;
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || unreadLoadedForUser.current !== user.id) return;
    localStorage.setItem(`ahs-chat-channel-unread:${user.id}`, JSON.stringify(channelUnread));
  }, [channelUnread, user?.id]);

  useEffect(() => {
    if (!selectedDmId) return;
    setDmUnreadCounts((previous) => {
      if (!previous[selectedDmId]) return previous;
      const next = { ...previous };
      delete next[selectedDmId];
      return next;
    });
  }, [selectedDmId]);

  useEffect(() => {
    if (!user?.id) {
      setDmUnreadCounts({});
      setDmUnreadLoadedUserId(null);
      return;
    }
    try {
      const saved = JSON.parse(
        localStorage.getItem(`ahs-chat-dm-unread:${user.id}`) || "{}",
      ) as Record<string, unknown>;
      const restored: Record<string, number> = {};
      for (const [conversationId, count] of Object.entries(saved)) {
        if (conversationId !== selectedDmId && typeof count === "number" && count > 0) {
          restored[conversationId] = Math.floor(count);
        }
      }
      setDmUnreadCounts(restored);
    } catch {
      setDmUnreadCounts({});
    }
    setDmUnreadLoadedUserId(user.id);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || dmUnreadLoadedUserId !== user.id) return;
    localStorage.setItem(`ahs-chat-dm-unread:${user.id}`, JSON.stringify(dmUnreadCounts));
  }, [dmUnreadCounts, dmUnreadLoadedUserId, user?.id]);

  useEffect(() => {
    const enabled = user?.doNotDisturb || false;
    doNotDisturbRef.current = enabled;
    setDoNotDisturb(enabled);
  }, [user?.id, user?.doNotDisturb]);

  useEffect(() => {
    if (!user?.id) return;
    const socket = getSocket();
    setSocketConnected(socket.connected);
    const handleSocketConnect = () => {
      setSocketConnected(true);
      socket.emit("user:connect", user.id);
    };
    const handleSocketDisconnect = () => {
      setSocketConnected(false);
      setConnectionPing(null);
    };
    const measureConnectionPing = () => {
      if (!socket.connected) return;
      const startedAt = performance.now();
      socket.emit("connection:ping", () => {
        setConnectionPing(Math.round(performance.now() - startedAt));
      });
    };
    socket.on("connect", handleSocketConnect);
    socket.on("disconnect", handleSocketDisconnect);
    if (socket.connected) {
      socket.emit("user:connect", user.id);
      measureConnectionPing();
    } else {
      socket.connect();
    }
    const pingInterval = window.setInterval(() => {
      if (!socket.connected) {
        setSocketConnected(false);
        setConnectionPing(null);
        return;
      }
      measureConnectionPing();
    }, 5000);

    const playNotificationSound = () => {
      if (doNotDisturbRef.current) return;
      const audio = dmNotificationAudioRef.current;
      if (!audio) return;
      audio.currentTime = 0;
      void audio.play().catch((error: unknown) => {
        console.warn("Could not play notification sound", error);
      });
    };

    const handleMessageReceive = (message: ServerMessageWithRelations) => {
      if (
        message.senderId !== user.id &&
        message.mentionUserIds.includes(user.id)
      ) {
        playNotificationSound();
      }
      if (
        message.senderId !== user.id &&
        message.channelId !== selectedChannelRef.current
      ) {
        const wasMentioned = message.mentionUserIds.includes(user.id);
        setChannelUnread((previous) => {
          const current = previous[message.channelId] || { messageCount: 0, mentionCount: 0 };
          return {
            ...previous,
            [message.channelId]: {
              messageCount: current.messageCount + 1,
              mentionCount: current.mentionCount + (wasMentioned ? 1 : 0),
            },
          };
        });
      }
      if (message.channelId !== selectedChannelRef.current) return;
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${message.channelId}/messages`],
        (old) => {
          if (!old || old.messages.some((item) => item.id === message.id)) return old;
          return { ...old, messages: [...old.messages, message] };
        },
      );
    };
    const handleMessageDeleted = ({ messageId }: { messageId: string }) => {
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${selectedChannelRef.current}/messages`],
        (old) => old
          ? { ...old, messages: old.messages.filter((message) => message.id !== messageId) }
          : old,
      );
    };
    const handleMessageReaction = (
      event: MessageReactionEvent & { channelId: string },
    ) => {
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${event.channelId}/messages`],
        (old) => old
          ? {
              ...old,
              messages: old.messages.map((message) =>
                message.id === event.messageId
                  ? {
                      ...message,
                      reactions: applyReactionEvent(message.reactions, event, user.id),
                    }
                  : message,
              ),
            }
          : old,
      );
    };
    const handlePollUpdated = ({
      channelId,
      messageId,
      counts,
      totalVoters,
    }: {
      channelId: string;
      messageId: string;
      counts: number[];
      totalVoters: number;
    }) => {
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${channelId}/messages`],
        (old) => old
          ? {
              ...old,
              messages: old.messages.map((message) =>
                message.id === messageId && message.pollResults
                  ? { ...message, pollResults: { ...message.pollResults, counts, totalVoters } }
                  : message,
              ),
            }
          : old,
      );
      if (user.isAdmin) {
        void queryClient.invalidateQueries({
          queryKey: [`/api/channels/${channelId}/messages`],
        });
      }
    };
    const handleTyping = ({
      userId,
      channelId,
      typing,
    }: {
      userId: string;
      channelId: string;
      typing: boolean;
    }) => {
      if (channelId !== selectedChannelRef.current || userId === user.id) return;
      setTypingUsers((previous) => {
        const next = new Set(previous);
        if (typing) next.add(userId);
        else next.delete(userId);
        return next;
      });
    };
    const invalidateServer = () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/server"] });
    };
    const handleStaffAuditLog = () => {
      void queryClient.invalidateQueries({
        predicate: (query) =>
          typeof query.queryKey[0] === "string" &&
          query.queryKey[0].startsWith("/api/channels/") &&
          query.queryKey[0].endsWith("/audit-logs"),
      });
    };
    const handleSuggestionsCreated = () => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/suggestions/pending-count"],
      });
    };
    const handleMemberStatus = ({
      userId,
      status,
    }: {
      userId: string;
      status: "online" | "offline";
    }) => {
      void queryClient.cancelQueries({ queryKey: ["/api/server"] }).then(() => {
        const serverData = queryClient.getQueryData<ServerData>(["/api/server"]);
        if (!serverData) {
          invalidateServer();
          return;
        }
        queryClient.setQueryData<ServerData>(["/api/server"], {
          ...serverData,
          members: serverData.members.map((member) =>
            member.id === userId ? { ...member, status } : member,
          ),
        });
      });
    };
    const handleMemberUpdated = (payload: Partial<User> & { userId?: string }) => {
      invalidateServer();
      void queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
      void queryClient.invalidateQueries({
        predicate: (query) =>
          typeof query.queryKey[0] === "string" &&
          query.queryKey[0].startsWith("/api/dms/") &&
          query.queryKey[0].endsWith("/messages"),
      });
      if (payload.id === user.id || payload.userId === user.id) {
        if (payload.isAdmin === false) {
          const staffChannels = queryClient
            .getQueryData<ServerData>(["/api/server"])
            ?.channels.filter((channel) => isStaffChannel(channel.name) || isAuditLogChannel(channel.name));
          if (staffChannels) {
            for (const staffChannel of staffChannels) {
              void queryClient.removeQueries({
                queryKey: [`/api/channels/${staffChannel.id}/messages`],
                exact: true,
              });
            }
            if (
              staffChannels.some((channel) => selectedChannelRef.current === channel.id) &&
              defaultChannel
            ) {
              setSelectedChannelId(null);
              setLocation(getChannelPath(defaultChannel));
            }
          }
        }
        void queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      }
    };
    const handleBanned = () => {
      toast({
        title: "You were banned",
        description: "You no longer have access to this server.",
        variant: "destructive",
      });
      socket.disconnect();
      setTimeout(() => {
        window.location.href = "/api/logout";
      }, 700);
    };
    const handleMessageError = ({ error }: { error: string }) => {
      toast({
        title: "Message not sent",
        description: error,
        variant: "destructive",
      });
    };
    const handleDmMessage = ({
      conversationId,
      message,
    }: {
      conversationId: string;
      message: DmMessageWithSender;
    }) => {
      if (message.senderId !== user.id) {
        playNotificationSound();
      }
      if (message.senderId !== user.id && conversationId !== selectedDmRef.current) {
        setDmUnreadCounts((previous) => ({
          ...previous,
          [conversationId]: (previous[conversationId] || 0) + 1,
        }));
      }
      queryClient.setQueryData<MessagePage<DmMessageWithSender>>(
        [`/api/dms/${conversationId}/messages`],
        (old) => {
          if (!old || old.messages.some((item) => item.id === message.id)) return old;
          return { ...old, messages: [...old.messages, message] };
        },
      );
      void queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
    };
    const handleDmUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
    };
    const handleDmReaction = (
      event: MessageReactionEvent & { conversationId: string },
    ) => {
      queryClient.setQueryData<MessagePage<DmMessageWithSender>>(
        [`/api/dms/${event.conversationId}/messages`],
        (old) => old
          ? {
              ...old,
              messages: old.messages.map((message) =>
                message.id === event.messageId
                  ? {
                      ...message,
                      reactions: applyReactionEvent(message.reactions, event, user.id),
                    }
                  : message,
              ),
            }
          : old,
      );
    };
    const handleGroupChatMessage = ({
      groupChatId,
      message,
    }: {
      groupChatId: string;
      message: GroupChatMessageWithSender;
    }) => {
      queryClient.setQueryData<GroupChatMessageWithSender[]>(
        [`/api/group-chats/${groupChatId}/messages`],
        (old) =>
          old?.some((item) => item.id === message.id)
            ? old
            : old
              ? [...old, message]
              : old,
      );
      void queryClient.invalidateQueries({ queryKey: ["/api/group-chats"] });
    };
    const handleGroupChatUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/group-chats"] });
    };

    socket.on("message:receive", handleMessageReceive);
    socket.on("message:deleted", handleMessageDeleted);
    socket.on("message:reaction", handleMessageReaction);
    socket.on("poll:updated", handlePollUpdated);
    socket.on("message:error", handleMessageError);
    socket.on("dm:message", handleDmMessage);
    socket.on("dm:updated", handleDmUpdated);
    socket.on("dm:reaction", handleDmReaction);
    socket.on("group-chat:message", handleGroupChatMessage);
    socket.on("group-chat:updated", handleGroupChatUpdated);
    socket.on("member:typing", handleTyping);
    socket.on("member:status", handleMemberStatus);
    socket.on("member:updated", handleMemberUpdated);
    socket.on("staff:audit-log", handleStaffAuditLog);
    socket.on("suggestions:created", handleSuggestionsCreated);
    socket.on("channel:created", invalidateServer);
    socket.on("channel:updated", invalidateServer);
    socket.on("channel:deleted", invalidateServer);
    socket.on("server:banned", handleBanned);

    return () => {
      socket.off("message:receive", handleMessageReceive);
      socket.off("connect", handleSocketConnect);
      socket.off("disconnect", handleSocketDisconnect);
      socket.off("message:deleted", handleMessageDeleted);
      socket.off("message:reaction", handleMessageReaction);
      socket.off("poll:updated", handlePollUpdated);
      socket.off("message:error", handleMessageError);
      socket.off("dm:message", handleDmMessage);
      socket.off("dm:updated", handleDmUpdated);
      socket.off("dm:reaction", handleDmReaction);
      socket.off("group-chat:message", handleGroupChatMessage);
      socket.off("group-chat:updated", handleGroupChatUpdated);
      socket.off("member:typing", handleTyping);
      socket.off("member:status", handleMemberStatus);
      socket.off("member:updated", handleMemberUpdated);
      socket.off("staff:audit-log", handleStaffAuditLog);
      socket.off("suggestions:created", handleSuggestionsCreated);
      socket.off("channel:created", invalidateServer);
      socket.off("channel:updated", invalidateServer);
      socket.off("channel:deleted", invalidateServer);
      socket.off("server:banned", handleBanned);
      window.clearInterval(pingInterval);
      socket.disconnect();
    };
  }, [user?.id, queryClient, toast]);

  useLayoutEffect(() => {
    const previous = previousChannelMessagesRef.current;
    const lastMessageId = messages[messages.length - 1]?.id;
    const restore = channelScrollRestoreRef.current;
    if (restore) {
      const scrollHeightDelta = restore.element.scrollHeight - restore.scrollHeight;
      restore.element.scrollTop = restore.scrollTop + scrollHeightDelta;
      channelScrollRestoreRef.current = null;
    } else if (
      !messagesLoading &&
      messages.length > 0 &&
      (previous.channelId !== activeChannelId || previous.lastMessageId !== lastMessageId)
    ) {
      const viewport = channelScrollAreaRef.current?.querySelector<HTMLElement>(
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
    previousChannelMessagesRef.current = { channelId: activeChannelId, lastMessageId };
  }, [messages, activeChannelId, messagesLoading]);

  const loadOlderChannelMessages = async (element: HTMLElement) => {
    if (
      element.scrollTop > 40 ||
      !messagePage?.hasMore ||
      !activeChannelId ||
      loadingOlderChannelRef.current ||
      !messages.length
    ) {
      return;
    }
    const oldestMessage = messages[0];
    if (!oldestMessage.createdAt) return;
    loadingOlderChannelRef.current = true;
    setLoadingOlderChannel(true);
    channelScrollRestoreRef.current = {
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
      const olderPage: MessagePage<ServerMessageWithRelations> = await apiRequest(
        `/api/channels/${activeChannelId}/messages?${params}`,
        "GET",
      );
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${activeChannelId}/messages`],
        (current) => {
          if (!current) return olderPage;
          const existingIds = new Set(current.messages.map((message) => message.id));
          const olderMessages = olderPage.messages.filter((message) => !existingIds.has(message.id));
          return {
            hasMore: olderPage.hasMore,
            messages: [...olderMessages, ...current.messages],
          };
        },
      );
      if (!olderPage.messages.length) channelScrollRestoreRef.current = null;
    } catch (error: any) {
      channelScrollRestoreRef.current = null;
      toast({
        title: "Couldn't load older messages",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      loadingOlderChannelRef.current = false;
      setLoadingOlderChannel(false);
    }
  };

  const jumpToChannelMessage = async (messageId: string) => {
    if (!activeChannelId) return;
    const queryKey = [`/api/channels/${activeChannelId}/messages`];
    let page = queryClient.getQueryData<MessagePage<ServerMessageWithRelations>>(queryKey);
    try {
      while (page?.hasMore && !page.messages.some((message) => message.id === messageId)) {
        const oldestMessage = page.messages[0];
        if (!oldestMessage?.createdAt) break;
        const params = new URLSearchParams({
          limit: String(MESSAGE_PAGE_SIZE),
          beforeCreatedAt: new Date(oldestMessage.createdAt).toISOString(),
          beforeId: oldestMessage.id,
        });
        const olderPage: MessagePage<ServerMessageWithRelations> = await apiRequest(
          `/api/channels/${activeChannelId}/messages?${params}`,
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

  useEffect(() => {
    const audio = new Audio("/dm-notification.mp3");
    audio.volume = user?.username?.toLowerCase() === "sock" ? 1 : 0.25;
    dmNotificationAudioRef.current = audio;
    return () => {
      audio.pause();
      dmNotificationAudioRef.current = null;
    };
  }, [user?.username]);

  const deleteMessageMutation = useMutation({
    mutationFn: (messageId: string) => apiRequest(`/api/messages/${messageId}`, "DELETE"),
    onSuccess: (_, messageId) => {
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${activeChannelId}/messages`],
        (old) => old
          ? { ...old, messages: old.messages.filter((message) => message.id !== messageId) }
          : old,
      );
    },
    onError: (error: any) => {
      toast({
        title: "Couldn't delete message",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const createPoll = async (poll: {
    question: string;
    options: string[];
    allowMultiple: boolean;
  }) => {
    if (!activeChannelId) return;
    setPollCreating(true);
    try {
      const message: ServerMessageWithRelations = await apiRequest(
        `/api/channels/${activeChannelId}/polls`,
        "POST",
        poll,
      );
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${activeChannelId}/messages`],
        (old) => !old
          ? { messages: [message], hasMore: false }
          : old.messages.some((item) => item.id === message.id)
            ? { ...old, messages: old.messages.map((item) => item.id === message.id ? message : item) }
            : { ...old, messages: [...old.messages, message] },
      );
      setPollCreateOpen(false);
    } catch (error: any) {
      toast({
        title: "Couldn't create poll",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setPollCreating(false);
    }
  };

  const voteOnPoll = async (messageId: string, optionIndexes: number[]) => {
    try {
      const message: ServerMessageWithRelations = await apiRequest(
        `/api/polls/${messageId}/votes`,
        "POST",
        { optionIndexes },
      );
      queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
        [`/api/channels/${message.channelId}/messages`],
        (old) => old
          ? { ...old, messages: old.messages.map((item) => item.id === message.id ? message : item) }
          : old,
      );
      return message;
    } catch (error: any) {
      toast({
        title: "Couldn't submit vote",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
      return undefined;
    }
  };

  const toggleMessageReaction = async (channelId: string, messageId: string, emoji: string) => {
    const result: { added: boolean; reactions: MessageReactionSummary[] } = await apiRequest(
      `/api/messages/${messageId}/reactions`,
      "POST",
      { emoji },
    );
    queryClient.setQueryData<MessagePage<ServerMessageWithRelations>>(
      [`/api/channels/${channelId}/messages`],
      (old) => old
        ? {
            ...old,
            messages: old.messages.map((message) =>
              message.id === messageId ? { ...message, reactions: result.reactions } : message,
            ),
          }
        : old,
    );
  };

  const handleAvatarChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_AVATAR_BYTES) {
      toast({
        title: "Profile picture is too large",
        description: "Profile pictures must be smaller than 3 MB.",
        variant: "destructive",
      });
      event.target.value = "";
      return;
    }
    try {
      setAvatarCropSource(await fileToDataUrl(file));
      setAvatarCropOpen(true);
    } catch (error: any) {
      toast({
        title: "Couldn't open profile picture",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      event.target.value = "";
    }
  };

  const handleAvatarCropConfirm = async (croppedImage: string) => {
    try {
      setAvatarUploading(true);
      const updatedUser = await apiRequest("/api/profile/avatar", "POST", {
        dataUrl: croppedImage,
      });
      queryClient.setQueryData(["/api/auth/user"], updatedUser);
      await queryClient.invalidateQueries({ queryKey: ["/api/server"] });
      setAvatarCropSource(null);
      toast({ title: "Profile picture updated" });
    } catch (error: any) {
      toast({
        title: "Couldn't update profile picture",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
      throw error;
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleSendMessage = async (
    content: string,
    file?: File,
    replyToId?: string,
    mentionUserIds: string[] = [],
  ) => {
    if (!activeChannelId || !canSendMessages) return;
    try {
      let attachment;
      if (file) {
        setAttachmentUploading(true);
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
      }
      getSocket().emit("message:send", {
        channelId: activeChannelId,
        content,
        replyToId,
        mentionUserIds,
        ...attachment,
      });
      setReplyingTo(null);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      getSocket().emit("typing:stop", { channelId: activeChannelId });
    } catch (error: any) {
      toast({
        title: "Couldn't send file",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
      throw error;
    } finally {
      if (file) setAttachmentUploading(false);
    }
  };

  const handleSendGif = async (
    gif: GifResult,
    content: string,
    replyToId?: string,
    mentionUserIds: string[] = [],
  ) => {
    if (!activeChannelId || !canSendMessages) return;
    try {
      setAttachmentUploading(true);
      const attachment = await resolveGifAttachment(gif);
      getSocket().emit("message:send", {
        channelId: activeChannelId,
        content: !attachment ? [content, gif.url].filter(Boolean).join("\n") : content,
        replyToId,
        mentionUserIds,
        ...attachment,
      });
      setReplyingTo(null);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      getSocket().emit("typing:stop", { channelId: activeChannelId });
    } catch (error: any) {
      toast({
        title: "Couldn't send GIF",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
      throw error;
    } finally {
      setAttachmentUploading(false);
    }
  };

  const handleTyping = () => {
    if (!activeChannelId || !canSendMessages) return;
    const socket = getSocket();
    socket.emit("typing:start", { channelId: activeChannelId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit("typing:stop", { channelId: activeChannelId });
    }, 2000);
  };

  const staffChatActive =
    !selectedDmId &&
    !selectedGroupChatId &&
    !!activeChannel &&
    (isStaffChannel(activeChannel.name) || isAuditLogChannel(activeChannel.name));
  const visibleMembers = useMemo(
    () =>
      members.filter(
        (member) => !member.isBanned && (!staffChatActive || member.isAdmin),
      ),
    [members, staffChatActive],
  );
  const filteredMembers = useMemo(
    () =>
      visibleMembers.filter(
        (member) =>
          (member.displayName || member.username || member.firstName || "")
            .toLowerCase()
            .includes(memberSearch.toLowerCase()),
      ),
    [visibleMembers, memberSearch],
  );
  const selectedDm = dmConversationsWithBot.find((conversation) => conversation.id === selectedDmId);
  const selectedMemberConversation = selectedMember
    ? dmConversations.find((conversation) => conversation.peer.id === selectedMember.id)
    : undefined;
  const selectedMemberFriend = selectedMemberConversation?.status === "accepted";
  const selectedGroupChat = groupChats.find((groupChat) => groupChat.id === selectedGroupChatId);
  const typingNames = members
    .filter((member) => typingUsers.has(member.id))
    .map((member) => member.displayName || member.username || member.firstName || "Someone");
  const mentionableMembers: MentionMember[] = members
    .filter((member) => !member.isBanned)
    .map((member) => ({
      id: member.id,
      username: member.username,
      displayName: member.displayName,
      firstName: member.firstName,
    }));
  const visibleMessages = messages
    .map((message) => ({ ...message, content: message.content.trim() }))
    .filter(
      (message) =>
        message.content.replace(/[\s\u200B-\u200D\uFEFF]/g, "").length > 0 ||
        Boolean(message.attachmentUrl),
    );

  const friends = dmConversations.filter(
    (conversation) => conversation.status === "accepted" && conversation.peer.id !== currentUserId,
  );
  const messageRequests = dmConversations.filter(
    (conversation) => conversation.status === "pending" && conversation.peer.id !== currentUserId,
  );
  const selfNotesConversation = dmConversations.find(
    (conversation) => conversation.peer.id === currentUserId && conversation.status === "accepted",
  );
  const renderDmConversation = (conversation: DmConversationWithPeer) => {
    const peerName = conversation.peer.id === currentUserId
      ? "Your notes"
      : conversation.id === TITAN_BOT_ID
      ? "Titan Bot"
      : conversation.peer.nickname ||
      conversation.peer.displayName ||
      conversation.peer.username ||
      conversation.peer.firstName ||
      "Member";
    return (
      <button
        key={conversation.id}
        type="button"
        onClick={() => {
          setSelectedGroupChatId(null);
          setLocation(getDmPath(conversation));
          setMobileNavigationOpen(false);
        }}
        data-active={selectedDmId === conversation.id}
        className={`channel-nav-item flex w-full items-center gap-2 px-3 text-left text-sm font-medium ${
          selectedDmId === conversation.id
            ? "font-semibold"
            : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
        }`}
      >
        <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
          {conversation.id === TITAN_BOT_ID ? (
            <TitanBotAvatar className="h-5 w-5" />
          ) : (
            <UserAvatar
              name={peerName}
              avatarUrl={conversation.peer.profileImageUrl || undefined}
              size="sm"
            />
          )}
          {(dmUnreadCounts[conversation.id] || 0) > 0 && (
            <span
              className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-sidebar bg-red-600 px-1 text-[10px] font-bold leading-none text-white"
              aria-label={`${dmUnreadCounts[conversation.id]} unread message${dmUnreadCounts[conversation.id] === 1 ? "" : "s"}`}
            >
              {dmUnreadCounts[conversation.id] > 99 ? "99+" : dmUnreadCounts[conversation.id]}
            </span>
          )}
        </span>
        <span
          className="inline-flex min-w-0 items-center gap-1 truncate"
          style={{ color: conversation.peer.usernameColor }}
        >
          <span className="truncate">{peerName}</span>
          <CodeCoemsCrown username={conversation.peer.username} />
        </span>
        {conversation.status === "pending" && conversation.isIncoming && (
          <span className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
            Friend request
          </span>
        )}
        {conversation.status === "pending" && !conversation.isIncoming && (
          <span className="ml-auto text-[10px]">Pending</span>
        )}
      </button>
    );
  };

  const renderChannel = (channel: Channel) => (
    <button
      key={channel.id}
      type="button"
      onClick={() => {
        setLocation(getChannelPath(channel));
        setMobileNavigationOpen(false);
      }}
      data-active={activeChannelId === channel.id}
      className={`channel-nav-item flex w-full items-center gap-2 px-3 text-left text-sm font-medium ${
        activeChannelId === channel.id
          ? "font-semibold"
          : "text-muted-foreground hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground"
      }`}
    >
      <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
        {channel.type === "voice" ? (
          <Headphones className="h-4 w-4" aria-hidden="true" />
        ) : isRulesChannel(channel.name) ? (
          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
        ) : isAnnouncementsChannel(channel.name) ? (
          <Megaphone className="h-4 w-4" aria-hidden="true" />
        ) : isPollsChannel(channel.name) ? (
          <Vote className="h-4 w-4" aria-hidden="true" />
        ) : isStaffChannel(channel.name) ? (
          <UsersRound className="h-4 w-4" aria-hidden="true" />
        ) : isAuditLogChannel(channel.name) ? (
          <ScrollText className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Hash className="h-4 w-4" />
        )}
        {isAdminOnlyChannel(channel.name) && (
          <LockKeyhole
            className="absolute -bottom-1 -right-1 h-2.5 w-2.5 rounded-full bg-sidebar text-status-busy"
            aria-label="Admins only"
          />
        )}
        {channel.type !== "voice" && (channelUnread[channel.id]?.mentionCount || 0) > 0 ? (
          <span
            className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-sidebar bg-red-600 px-1 text-[10px] font-bold leading-none text-white"
            aria-label={`${channelUnread[channel.id].mentionCount} unread mention${channelUnread[channel.id].mentionCount === 1 ? "" : "s"}`}
          >
            {channelUnread[channel.id].mentionCount > 99
              ? "99+"
              : channelUnread[channel.id].mentionCount}
          </span>
        ) : channel.type !== "voice" && (channelUnread[channel.id]?.messageCount || 0) > 0 ? (
          <span
            className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-sidebar bg-white"
            aria-label="Unread messages"
          />
        ) : null}
      </span>
      <span className="truncate">{channel.name}</span>
    </button>
  );

  const openDirectMessage = async (member: ServerMember) => {
    const existing = dmConversations.find((conversation) => conversation.peer.id === member.id);
    if (existing) {
      setSelectedGroupChatId(null);
      setLocation(getDmPath(existing));
      return;
    }
    try {
      const conversation = await apiRequest("/api/dms", "POST", { recipientId: member.id });
      queryClient.setQueryData<DmConversationWithPeer[]>(["/api/dms"], (current) =>
        current
          ? [conversation, ...current.filter((item) => item.id !== conversation.id)]
          : [conversation],
      );
      setSelectedGroupChatId(null);
      setLocation(getDmPath(conversation));
      await queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
    } catch (error: any) {
      toast({
        title: "Couldn't start direct message",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const openSelfNotes = async () => {
    if (!user) {
      toast({
        title: "Couldn't open your notes",
        description: "Sign in and try again.",
        variant: "destructive",
      });
      return;
    }
    if (selfNotesConversation) {
      setSelectedGroupChatId(null);
      setLocation(getDmPath(selfNotesConversation));
      setMobileNavigationOpen(false);
      return;
    }
    try {
      const conversation: DmConversationWithPeer = await apiRequest("/api/dms", "POST", {
        recipientId: user.id,
      });
      queryClient.setQueryData<DmConversationWithPeer[]>(["/api/dms"], (current) =>
        current
          ? [conversation, ...current.filter((item) => item.id !== conversation.id)]
          : [conversation],
      );
      setSelectedGroupChatId(null);
      setLocation(getDmPath(conversation));
      setMobileNavigationOpen(false);
    } catch (error: any) {
      toast({
        title: "Couldn't open your notes",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const createGroupChat = async () => {
    if (groupChatMemberIds.length < 2 || !groupChatName.trim() || groupChatCreating) return;
    setGroupChatCreating(true);
    try {
      const groupChat: GroupChatWithMembers = await apiRequest("/api/group-chats", "POST", {
        name: groupChatName.trim(),
        memberIds: groupChatMemberIds,
      });
      queryClient.setQueryData<GroupChatWithMembers[]>(["/api/group-chats"], (current) =>
        [groupChat, ...(current || []).filter((item) => item.id !== groupChat.id)],
      );
      setGroupChatCreateOpen(false);
      setGroupChatName("");
      setGroupChatMemberIds([]);
      setSelectedDmId(null);
      setLocation(`/groups/${encodeURIComponent(groupChat.id)}`);
      void queryClient.invalidateQueries({ queryKey: ["/api/group-chats"] });
    } catch (error: any) {
      toast({
        title: "Couldn't create group chat",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setGroupChatCreating(false);
    }
  };

  const saveFriendNickname = async () => {
    if (!selectedDm || nicknameSaving) return;
    setNicknameSaving(true);
    try {
      await apiRequest(`/api/friends/${selectedDm.peer.id}/nickname`, "PUT", {
        nickname: friendNicknameDraft,
      });
      setNicknameDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/group-chats"] });
      await queryClient.invalidateQueries({
        predicate: (query) =>
          typeof query.queryKey[0] === "string" &&
          query.queryKey[0].startsWith("/api/group-chats/") &&
          query.queryKey[0].endsWith("/messages"),
      });
      await queryClient.invalidateQueries({
        predicate: (query) =>
          typeof query.queryKey[0] === "string" &&
          query.queryKey[0].startsWith("/api/dms/") &&
          query.queryKey[0].endsWith("/messages"),
      });
      toast({
        title: friendNicknameDraft.trim()
          ? "Friend nickname saved"
          : "Friend nickname removed",
      });
    } catch (error: any) {
      toast({
        title: "Couldn't save friend nickname",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setNicknameSaving(false);
    }
  };

  const respondToDmRequest = async (accepted: boolean) => {
    if (!selectedDm) return;
    try {
      await apiRequest(`/api/dms/${selectedDm.id}/request`, "PATCH", { accepted });
      if (!accepted && defaultChannel) setLocation(getChannelPath(defaultChannel));
      await queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
    } catch (error: any) {
      toast({
        title: "Couldn't update message request",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const cancelDmRequest = async () => {
    if (!selectedDm || selectedDm.status !== "pending" || selectedDm.isIncoming) return;
    try {
      await apiRequest(`/api/dms/${selectedDm.id}/request`, "DELETE");
      queryClient.setQueryData<DmConversationWithPeer[]>(["/api/dms"], (current) =>
        current?.filter((conversation) => conversation.id !== selectedDm.id) || [],
      );
      if (defaultChannel) setLocation(getChannelPath(defaultChannel));
      await queryClient.invalidateQueries({ queryKey: ["/api/dms"] });
      toast({ title: "Request cancelled" });
    } catch (error: any) {
      toast({
        title: "Couldn't cancel request",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const saveCustomStatus = async (customStatus: string) => {
    setStatusSaving(true);
    try {
      const response = await apiRequest("/api/profile/status", "PATCH", { customStatus });
      const updatedUser: User = await response.json();
      queryClient.setQueryData(["/api/auth/user"], updatedUser);
      void queryClient.invalidateQueries({ queryKey: ["/api/server"] });
      setStatusDraft(updatedUser.customStatus || "");
      setStatusDialogOpen(false);
    } catch (error: any) {
      toast({
        title: "Couldn't update status",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setStatusSaving(false);
    }
  };

  const toggleDoNotDisturb = async () => {
    const enabled = !doNotDisturb;
    setDoNotDisturb(enabled);
    doNotDisturbRef.current = enabled;
    setDndSaving(true);
    try {
      const response = await apiRequest("/api/profile/do-not-disturb", "PATCH", { enabled });
      const updatedUser: User = await response.json();
      queryClient.setQueryData(["/api/auth/user"], updatedUser);
      void queryClient.invalidateQueries({ queryKey: ["/api/server"] });
    } catch (error: any) {
      setDoNotDisturb(!enabled);
      doNotDisturbRef.current = !enabled;
      toast({
        title: "Couldn't update Do Not Disturb",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDndSaving(false);
    }
  };

  if (authLoading || serverLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-muted-foreground">Loading your server...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;
  if (!user.email) {
    return <EmailSetup />;
  }
  if (!user.firstName?.trim() || !user.lastName?.trim()) {
    return <RealNameSetup />;
  }
  if (!serverData) return null;

  return (
    <>
      {!user.username && (
        <UsernameSetup
          open
          onComplete={() => void queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] })}
        />
      )}
      <AvatarCropDialog
        open={avatarCropOpen}
        imageSrc={avatarCropSource}
        onOpenChange={(open) => {
          setAvatarCropOpen(open);
          if (!open) setAvatarCropSource(null);
        }}
        onConfirm={handleAvatarCropConfirm}
      />
      <ServerSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        channels={channels}
        members={members}
        actor={members.find((member) => member.id === user.id) || user}
      />
      <AppearanceSettingsDialog
        open={appearanceOpen}
        onOpenChange={setAppearanceOpen}
        user={user}
      />
      <Dialog
        open={scramjetOpen}
        onOpenChange={(open) => {
          if (open || window.confirm("Close the Scramjet browser?")) {
            setScramjetOpen(open);
          }
        }}
      >
        <DialogContent className="flex h-[calc(100dvh-1rem)] max-h-none w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b px-4 py-3 pr-16">
            <div className="flex items-center justify-between gap-4">
              <DialogTitle>AHS-chat</DialogTitle>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Open AHS-chat in a new tab"
                    title="Open in new tab"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => openBrowserTab(false)}>
                    <ExternalLink className="h-4 w-4" />
                    Open in a new tab
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => openBrowserTab(true)}>
                    <PanelTop className="h-4 w-4" />
                    Open in about:blank
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <DialogDescription className="sr-only">AHS-chat</DialogDescription>
          </DialogHeader>
          <ScramjetBrowserPanel open={scramjetOpen} />
        </DialogContent>
      </Dialog>
      <Dialog open={discordOpen} onOpenChange={setDiscordOpen}>
        <DialogContent className="flex h-[calc(100dvh-1rem)] max-h-none w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b px-4 py-3 pr-16">
            <DialogTitle>Discord</DialogTitle>
            <DialogDescription>
              <a
                href="https://discord.com/app"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
              >
                Open Discord in a new tab
              </a>
            </DialogDescription>
          </DialogHeader>
          <iframe
            src="https://discord.com/app"
            title="Discord"
            className="min-h-0 w-full flex-1 border-0 bg-background"
            allow="clipboard-read; clipboard-write; fullscreen"
            allowFullScreen
          />
        </DialogContent>
      </Dialog>
      <PollCreateDialog
        open={pollCreateOpen}
        isSaving={pollCreating}
        onOpenChange={setPollCreateOpen}
        onCreate={(poll) => void createPoll(poll)}
      />
      <Dialog
        open={statusDialogOpen}
        onOpenChange={(open) => {
          setStatusDialogOpen(open);
          if (open) setStatusDraft(user.customStatus || "");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set a status</DialogTitle>
            <DialogDescription>
              Share a short note with everyone in AHS Chat.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={statusDraft}
            onChange={(event) => setStatusDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void saveCustomStatus(statusDraft);
              }
            }}
            placeholder="What are you up to?"
            maxLength={80}
            aria-label="Custom status"
          />
          <p className="text-right text-xs text-muted-foreground">
            {statusDraft.length}/80
          </p>
          <DialogFooter>
            {user.customStatus && (
              <Button
                type="button"
                variant="ghost"
                disabled={statusSaving}
                onClick={() => void saveCustomStatus("")}
              >
                Clear status
              </Button>
            )}
            <Button
              type="button"
              disabled={statusSaving}
              onClick={() => void saveCustomStatus(statusDraft)}
            >
              {statusSaving ? "Saving..." : "Save status"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={groupChatCreateOpen}
        onOpenChange={(open) => {
          setGroupChatCreateOpen(open);
          if (!open) {
            setGroupChatName("");
            setGroupChatMemberIds([]);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create a group chat</DialogTitle>
            <DialogDescription>
              Choose a name and at least two accepted friends. Friend nicknames remain private to you.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={groupChatName}
            onChange={(event) => setGroupChatName(event.target.value)}
            placeholder="Group chat name"
            maxLength={60}
            aria-label="Group chat name"
          />
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {dmConversations
              .filter((conversation) => conversation.status === "accepted")
              .map((conversation) => {
                const friendId = conversation.peer.id;
                const selected = groupChatMemberIds.includes(friendId);
                const friendName = conversation.peer.nickname ||
                  conversation.peer.displayName ||
                  conversation.peer.username ||
                  "Member";
                return (
                  <button
                    key={friendId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setGroupChatMemberIds((current) =>
                      selected
                        ? current.filter((id) => id !== friendId)
                        : [...current, friendId],
                    )}
                    className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-muted"
                  >
                    <span className={`flex h-5 w-5 items-center justify-center rounded border ${
                      selected ? "border-primary bg-primary text-primary-foreground" : "border-input"
                    }`}>
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                    <UserAvatar
                      name={friendName}
                      avatarUrl={conversation.peer.profileImageUrl || undefined}
                      size="sm"
                    />
                    <span className="truncate">{friendName}</span>
                  </button>
                );
              })}
            {!dmConversations.some((conversation) => conversation.status === "accepted") && (
              <p className="py-3 text-center text-sm text-muted-foreground">
                Accept friend requests before starting a group.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              disabled={
                groupChatCreating ||
                !groupChatName.trim() ||
                groupChatMemberIds.length < 2
              }
              onClick={() => void createGroupChat()}
            >
              {groupChatCreating ? "Creating..." : "Create group"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={nicknameDialogOpen} onOpenChange={setNicknameDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Private friend nickname</DialogTitle>
            <DialogDescription>
              Only you will see this nickname. Leave it blank to use their username.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={friendNicknameDraft}
            onChange={(event) => setFriendNicknameDraft(event.target.value)}
            placeholder={selectedDm?.peer.username || "Friend nickname"}
            maxLength={40}
            aria-label="Private friend nickname"
          />
          <DialogFooter>
            <Button
              disabled={nicknameSaving || friendNicknameDraft.length > 40}
              onClick={() => void saveFriendNickname()}
            >
              {nicknameSaving ? "Saving..." : "Save nickname"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={selectedMember !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedMember(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1">
              {selectedMember?.displayName || selectedMember?.username || "Member profile"}
              <CodeCoemsCrown username={selectedMember?.username} />
            </DialogTitle>
            <DialogDescription>
              {selectedMember?.status === "online" && !selectedMember.isBanned ? "Online" : "Offline"}
              {selectedMember?.customStatus ? ` · ${selectedMember.customStatus}` : ""}
            </DialogDescription>
          </DialogHeader>
          {selectedMember && (user.isOwner || selectedMember.id === user.id) ? (
            <div className="space-y-3 rounded-lg border p-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Real name</p>
                <p>{[selectedMember.firstName, selectedMember.lastName].filter(Boolean).join(" ") || "Not provided"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                <p className="break-all">{selectedMember.email || "Not provided"}</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Real names and email addresses are visible only to owner-role accounts.
            </p>
          )}
          {selectedMember &&
            selectedMember.id !== user.id &&
            !selectedMember.isBanned && (
              <Button
                className="w-full"
                onClick={() => void openDirectMessage(selectedMember)}
              >
                {selectedMemberFriend ? (
                  <MessageSquare className="mr-2 h-4 w-4" />
                ) : (
                  <UserPlus className="mr-2 h-4 w-4" />
                )}
                {selectedMemberFriend
                  ? "Message friend"
                  : selectedMemberConversation
                    ? "View friend request"
                    : "Add friend"}
              </Button>
            )}
        </DialogContent>
      </Dialog>

      <div
        className="app-shell flex min-h-0 overflow-hidden"
        style={{ height: "calc(100dvh - var(--site-announcement-height, 0px))" }}
      >
        {(mobileNavigationOpen || mobileMembersOpen) && (
          <button
            type="button"
            className="fixed inset-0 z-40 bg-black/50 lg:hidden"
            style={{ top: "var(--site-announcement-height, 0px)", bottom: 0 }}
            aria-label="Close navigation"
            onClick={() => {
              setMobileNavigationOpen(false);
              setMobileMembersOpen(false);
            }}
          />
        )}
        <aside
          className={`chat-sidebar glass-panel fixed inset-y-0 left-0 z-50 flex min-h-0 w-[min(280px,88vw)] shrink-0 flex-col border-y-0 border-l-0 border-r border-sidebar-border transition-transform duration-200 lg:static lg:z-auto lg:w-[280px] lg:translate-x-0 ${
            mobileNavigationOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
          }`}
          style={{ top: "var(--site-announcement-height, 0px)", bottom: 0 }}
        >
          <div className="flex flex-col gap-2 border-b border-sidebar-border p-3 sm:p-4">
            <div className="flex min-w-0 items-center gap-3">
              <BrandLogo className="h-10 w-10 shrink-0 object-contain" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold tracking-tight">AHS Chat</p>
                <p className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Titans Academy</p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-1">
              {user.isAdmin && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="Open server settings"
                >
                  <Settings className="h-4 w-4" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setAppearanceOpen(true)}
                aria-label="Open appearance settings"
                title="Appearance settings"
              >
                <Palette className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setScramjetOpen(true)}
                aria-label="Open AHS-chat"
                title="AHS-chat"
                data-testid="button-scramjet-browser"
              >
                <Globe2 className="h-4 w-4" />
              </Button>
              <ThemeToggle />
            </div>
          </div>

          <div className="border-b border-sidebar-border p-4">
            <div className="flex items-center gap-3">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={handleAvatarChange}
                data-testid="input-avatar"
              />
              <button
                type="button"
                className="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarUploading}
                aria-label="Change profile picture"
              >
                <UserAvatar
                  name={user.displayName || user.username || user.firstName || "User"}
                  avatarUrl={user.profileImageUrl || undefined}
                  size="md"
                  showOnlineStatus
                  isOnline={currentStatus === "online"}
                  isDoNotDisturb={doNotDisturb}
                />
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100">
                  <Camera className="h-4 w-4" />
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <p
                  className="flex items-center gap-1 truncate text-sm font-semibold"
                  style={{ color: user.usernameColor }}
                >
                  <span className="truncate">{user.displayName || user.username || user.firstName || "User"}</span>
                  <CodeCoemsCrown username={user.username} />
                </p>
                <button
                  type="button"
                  className="mt-1 flex max-w-full items-center gap-1.5 rounded-md text-left text-xs text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    setStatusDraft(user.customStatus || "");
                    setStatusDialogOpen(true);
                  }}
                  aria-label={user.customStatus ? `Edit status: ${user.customStatus}` : "Set a status"}
                  title="Set a custom status"
                >
                  <Pencil className="h-3 w-3 shrink-0" />
                  <span className="truncate">{user.customStatus || "Set a status"}</span>
                </button>
              </div>
              <Button variant="ghost" size="icon" asChild aria-label="Log out">
                <a href="/api/logout"><LogOut className="h-4 w-4" /></a>
              </Button>
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  currentStatus === "online" && doNotDisturb
                    ? "bg-red-500"
                    : currentStatus === "online"
                      ? "bg-status-online"
                      : "bg-status-offline"
                }`}
              />
              <span>{currentStatus === "online" ? "Online" : "Offline"}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={`ml-auto h-7 gap-1.5 px-2 text-[11px] ${
                  doNotDisturb ? "text-destructive hover:text-destructive" : ""
                }`}
                onClick={() => void toggleDoNotDisturb()}
                disabled={dndSaving}
                aria-pressed={doNotDisturb}
                aria-label={doNotDisturb ? "Turn off Do Not Disturb" : "Turn on Do Not Disturb"}
                title={doNotDisturb ? "Do Not Disturb is on" : "Turn on Do Not Disturb"}
              >
                {doNotDisturb ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
                Do not disturb
              </Button>
            </div>
          </div>

          <a
            href="/features"
            className="channel-nav-item mx-2 mt-4 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground"
            data-testid="link-features"
          >
            <ScrollText className="h-4 w-4" aria-hidden="true" />
            Features &amp; patch notes
          </a>
          <a
            href="/contribute"
            className="channel-nav-item mx-2 mt-1 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground"
            data-testid="link-contribute"
          >
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
            <span>Contribute to the website</span>
            {user.isOwner && (
              <PendingSuggestionBadge count={pendingSuggestionCounts?.total ?? 0} />
            )}
          </a>
          {user.isOwner && pendingSuggestionCountsError && (
            <p role="alert" className="mx-5 mt-1 text-[10px] text-destructive">
              Couldn’t load pending suggestion counts.
            </p>
          )}
          <div className="px-4 pb-2 pt-5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              <span>Text channels</span>
              {user.isAdmin && (
                <button
                  type="button"
                  className="rounded p-1 hover:bg-sidebar-accent"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="Add channel"
                >
                  +
                </button>
              )}
            </div>
          </div>
          <ScrollArea className="min-h-0 flex-1 px-2">
            <div className="space-y-1">
              {regularChannels.map(renderChannel)}
              {user.isAdmin && staffChannels.length > 0 && (
                <>
                  <div className="mb-1 mt-5 flex items-center gap-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                    <span>Staff</span>
                    <span className="h-px flex-1 bg-sidebar-border" />
                  </div>
                  <div className="space-y-1">{staffChannels.map(renderChannel)}</div>
                </>
              )}
            </div>
            <div className="mb-2 mt-5 flex items-center justify-between px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              <span>Voice channels</span>
              <span className="font-normal normal-case tracking-normal">
                {voiceChannels.length || ""}
              </span>
            </div>
            <div className="space-y-1">
              {voiceChannels.map((channel) => (
                <div
                  key={channel.id}
                  className={`flex items-center rounded-md ${
                    activeChannelId === channel.id ? "bg-sidebar-accent/70" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setLocation(getChannelPath(channel));
                      setMobileNavigationOpen(false);
                    }}
                    data-active={activeChannelId === channel.id}
                    className={`channel-nav-item flex min-w-0 flex-1 items-center gap-2 px-3 text-left text-sm font-medium ${
                      activeChannelId === channel.id
                        ? "font-semibold"
                        : "text-muted-foreground hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground"
                    }`}
                  >
                    <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{channel.name}</span>
                  </button>
                  <VoiceJoinButton
                    target={{
                      roomType: "channel",
                      roomId: channel.id,
                      roomLabel: channel.name,
                    }}
                    activeRoom={activeVoiceRoom}
                    onJoin={joinVoiceRoom}
                  />
                </div>
              ))}
              {!voiceChannels.length && (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  An admin can add voice channels in Server settings.
                </p>
              )}
            </div>
            <div className="mb-2 mt-6 flex items-center justify-between px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              <span>Group chats</span>
              <button
                type="button"
                className="rounded p-1 text-sm leading-none hover:bg-sidebar-accent"
                onClick={() => setGroupChatCreateOpen(true)}
                aria-label="Create group chat"
                title="Create group chat"
              >
                +
              </button>
            </div>
            <div className="space-y-1 pb-2">
              {groupChats.map((groupChat) => (
                <button
                  key={groupChat.id}
                  type="button"
                  onClick={() => {
                    setSelectedDmId(null);
                    setLocation(`/groups/${encodeURIComponent(groupChat.id)}`);
                    setMobileNavigationOpen(false);
                  }}
                  data-active={selectedGroupChatId === groupChat.id}
                  className={`channel-nav-item flex w-full items-center gap-2 px-3 text-left text-sm font-medium ${
                    selectedGroupChatId === groupChat.id
                      ? "font-semibold"
                      : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
                  }`}
                >
                  <UserAvatar
                    name={groupChat.name}
                    avatarUrl={groupChat.profileImageUrl || undefined}
                    size="sm"
                  />
                  <span className="truncate">{groupChat.name}</span>
                  <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                    {groupChat.members.length}
                  </span>
                </button>
              ))}
              {!groupChats.length && (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  Create a group with your accepted friends.
                </p>
              )}
            </div>
            <div className="mb-2 mt-6 flex items-center justify-between px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              <span>AI helper</span>
            </div>
            <div className="space-y-1 pb-2">
              {titanBotConversation && renderDmConversation(titanBotConversation)}
            </div>
            <div className="mb-2 mt-4 flex items-center justify-between px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              <span>Your notes</span>
            </div>
            <div className="space-y-1 pb-2">
              {selfNotesConversation ? (
                renderDmConversation(selfNotesConversation)
              ) : (
                <button
                  type="button"
                  onClick={() => void openSelfNotes()}
                  className="channel-nav-item flex w-full items-center gap-2 px-3 text-left text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
                >
                  <StickyNote className="h-4 w-4 shrink-0" />
                  <span className="truncate">Open your private notes</span>
                </button>
              )}
              {user.isOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setDiscordOpen(true);
                    setMobileNavigationOpen(false);
                  }}
                  className="channel-nav-item flex w-full items-center gap-2 px-3 text-left text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" />
                  <span className="truncate">Discord</span>
                </button>
              )}
            </div>
            <div className="mb-2 mt-4 flex items-center justify-between px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              <span>Friends</span>
              <span className="font-normal normal-case tracking-normal">{friends.length || ""}</span>
            </div>
            <div className="space-y-1 pb-2">
              {friends.map(renderDmConversation)}
              {!friends.length && (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  Add someone from the member list to make them your friend.
                </p>
              )}
            </div>
            <div className="mb-2 mt-4 flex items-center justify-between px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              <span>Friend requests</span>
              <span className="font-normal normal-case tracking-normal">
                {messageRequests.length || ""}
              </span>
            </div>
            <div className="space-y-1 pb-2">
              {messageRequests.map(renderDmConversation)}
              {!messageRequests.length && (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  Incoming and sent friend requests will appear here.
                </p>
              )}
            </div>
          </ScrollArea>
          <div className="border-t border-sidebar-border p-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-2" aria-live="polite">
              <ConnectionQualityIcon
                connected={socketConnected}
                bars={connectionPing === null ? 0 : connectionPing <= 150 ? 3 : connectionPing <= 400 ? 2 : 1}
              />
              <span>
                {socketConnected && connectionPing !== null
                  ? `${connectionPing} ms ping`
                  : socketConnected
                    ? "Checking ping..."
                    : "No connection"}
              </span>
            </div>
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {selectedGroupChat ? (
            <GroupChatPanel
              groupChat={selectedGroupChat}
              currentUserId={user.id}
              acceptedFriends={friends}
              activeVoiceRoom={activeVoiceRoom}
              onJoinVoice={joinVoiceRoom}
              onOpenNavigation={() => setMobileNavigationOpen(true)}
              onBack={() => {
                if (defaultChannel) setLocation(getChannelPath(defaultChannel));
              }}
              onDeleted={() => {
                setSelectedGroupChatId(null);
                setSelectedDmId(null);
                setMobileNavigationOpen(false);
                if (defaultChannel) setLocation(getChannelPath(defaultChannel));
              }}
            />
          ) : selectedDm?.id === TITAN_BOT_ID ? (
            <Suspense
              fallback={
                <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                  Loading Titan Bot...
                </div>
              }
            >
              <TitanBotPanel
                currentUserName={user.username || "You"}
                onOpenNavigation={() => setMobileNavigationOpen(true)}
                onBack={() => {
                  if (defaultChannel) setLocation(getChannelPath(defaultChannel));
                }}
              />
            </Suspense>
          ) : selectedDm ? (
            <DirectMessagePanel
              conversation={selectedDm}
              currentUserId={user.id}
              activeVoiceRoom={activeVoiceRoom}
              onJoinVoice={joinVoiceRoom}
              onOpenNavigation={() => setMobileNavigationOpen(true)}
              onBack={() => {
                if (defaultChannel) setLocation(getChannelPath(defaultChannel));
              }}
              onRespond={(accepted) => void respondToDmRequest(accepted)}
              onCancelRequest={() => void cancelDmRequest()}
              onEditNickname={() => {
                setFriendNicknameDraft(selectedDm.peer.nickname || "");
                setNicknameDialogOpen(true);
              }}
            />
          ) : activeChannel ? (
            <>
              <header className="chat-main-header glass-panel flex h-[4.5rem] shrink-0 items-center gap-2 border-x-0 border-t-0 px-3 sm:gap-3 sm:px-8">
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 lg:hidden"
                  onClick={() => setMobileNavigationOpen(true)}
                  aria-label="Open chats and channels"
                >
                  <Menu className="h-5 w-5" />
                </Button>
                <span className="relative flex h-6 w-6 shrink-0 items-center justify-center">
                  {activeChannel.type === "voice" ? (
                    <Headphones className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  ) : isRulesChannel(activeChannel.name) ? (
                    <ClipboardCheck
                      className="h-5 w-5 text-muted-foreground"
                      aria-hidden="true"
                    />
                  ) : isAnnouncementsChannel(activeChannel.name) ? (
                    <Megaphone className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  ) : isPollsChannel(activeChannel.name) ? (
                    <Vote className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  ) : isStaffChannel(activeChannel.name) ? (
                    <UsersRound className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  ) : isAuditLogChannel(activeChannel.name) ? (
                    <ScrollText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <Hash className="h-5 w-5 text-muted-foreground" />
                  )}
                  {adminOnlyChannel && (
                    <LockKeyhole
                      className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full bg-background text-status-busy"
                      aria-label="Admins only"
                    />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h1 className="font-semibold">{activeChannel.name}</h1>
                    {adminOnlyChannel && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-status-busy">
                        <LockKeyhole className="h-3 w-3" />
                        Admins only
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {activeChannel.description || "A place for the community to talk"}
                  </p>
                </div>
                <div className="hidden items-center gap-2 text-sm text-muted-foreground sm:flex">
                  <Users className="h-4 w-4" />
                  {members.filter((member) => !member.isBanned).length}
                </div>
                {activeChannel.type === "voice" && (
                  <VoiceJoinButton
                    target={{
                      roomType: "channel",
                      roomId: activeChannel.id,
                      roomLabel: activeChannel.name,
                    }}
                    activeRoom={activeVoiceRoom}
                    onJoin={joinVoiceRoom}
                  />
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  onClick={() => {
                    if (window.matchMedia("(max-width: 1023px)").matches) {
                      setMobileMembersOpen(true);
                    } else {
                      setMembersOpen((open) => !open);
                    }
                  }}
                  aria-label="Show member list"
                  title="Show member list"
                >
                  <Users className="h-4 w-4" />
                </Button>
              </header>

              {activeChannel.type === "voice" ? (
                <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                    <Headphones className="h-8 w-8 text-primary" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-xl font-semibold">{activeChannel.name}</h2>
                    <p className="max-w-md text-sm text-muted-foreground">
                      {activeChannel.description || "Join to talk, share your screen, or turn on your camera."}
                    </p>
                  </div>
                  <VoiceJoinButton
                    target={{
                      roomType: "channel",
                      roomId: activeChannel.id,
                      roomLabel: activeChannel.name,
                    }}
                    activeRoom={activeVoiceRoom}
                    onJoin={joinVoiceRoom}
                  />
                </section>
              ) : <>
              <ScrollArea
                ref={channelScrollAreaRef}
                className="chat-content min-h-0 flex-1 px-3 py-4 sm:px-8 sm:py-6"
                onScrollCapture={(event) => {
                  void loadOlderChannelMessages(event.target as HTMLElement);
                }}
              >
                <div className="mx-auto max-w-4xl">
                  {loadingOlderChannel && (
                    <p className="mb-4 text-center text-xs text-muted-foreground">Loading older messages...</p>
                  )}
                  {(staffChatActive || auditLogActive) && (
                    <section className="mb-6 rounded-xl border border-border bg-muted/25 p-4">
                      <div className="mb-3 flex items-center gap-2">
                        <ScrollText className="h-4 w-4 text-primary" aria-hidden="true" />
                        <h2 className="text-sm font-semibold">Staff audit log</h2>
                        <span className="text-xs text-muted-foreground">All audit events</span>
                      </div>
                      {staffAuditQuery.isError ? (
                        <div className="flex items-center justify-between gap-3 text-sm text-destructive">
                          <span>Could not load audit logs.</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void staffAuditQuery.refetch()}
                          >
                            Retry
                          </Button>
                        </div>
                      ) : staffAuditQuery.isLoading ? (
                        <p className="text-sm text-muted-foreground">Loading audit logs...</p>
                      ) : staffAuditLogs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No audit events have been logged yet.</p>
                      ) : (
                        <ul className="space-y-2">
                          {staffAuditLogs.map((entry) => (
                            <li key={entry.id} className="border-t border-border/70 pt-2 first:border-0 first:pt-0">
                              <p className="text-sm">
                                <span className="font-medium">{entry.actorName}</span>{" "}
                                {entry.summary || (
                                  entry.action === "message_deleted"
                                    ? `deleted a message${entry.deletedSenderName ? ` from ${entry.deletedSenderName}` : ""}`
                                    : entry.action === "reaction_added"
                                      ? `reacted ${entry.emoji || ""} to a message`
                                      : `removed the ${entry.emoji || ""} reaction from a message`
                                )}
                                {entry.channelName && (
                                  <> in <span className="font-medium">#{entry.channelName}</span></>
                                )}
                              </p>
                              {(entry.details || entry.deletedContent) && (
                                <p className="mt-1 whitespace-pre-wrap break-words rounded bg-muted/50 p-2 text-xs">
                                  {entry.details || entry.deletedContent}
                                </p>
                              )}
                              <p className="text-xs text-muted-foreground">
                                {new Date(entry.timestamp).toLocaleString()}
                                {entry.targetName && <> · {entry.targetName}</>}
                                {entry.targetId && <> · Target {entry.targetId}</>}
                                {entry.messageId && <> · Message {entry.messageId}</>}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}
                  {auditLogActive ? null : rulesChannelActive ? (
                    rulesQuery.isLoading ? (
                      <p className="text-sm text-muted-foreground">Loading rules...</p>
                    ) : rulesQuery.isError ? (
                      <div className="flex items-center justify-between gap-3 text-sm text-destructive">
                        <span>Could not load rules.</span>
                        <Button type="button" variant="ghost" size="sm" onClick={() => void rulesQuery.refetch()}>
                          Retry
                        </Button>
                      </div>
                    ) : publishedRules.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No rules have been published yet.</p>
                    ) : (
                      <ol className="space-y-3">
                        {publishedRules.map((rule, index) => (
                          <li
                            key={rule.id}
                            className="whitespace-pre-wrap break-words rounded-lg border border-black bg-zinc-800 p-4 text-zinc-100 shadow-sm"
                          >
                            <span className="mr-2 font-semibold text-zinc-400">{index + 1}.</span>
                            {rule.content}
                          </li>
                        ))}
                      </ol>
                    )
                  ) : messagesLoading ? (
                    <div className="space-y-4">
                      <div className="h-12 w-2/3 animate-pulse rounded-lg bg-muted" />
                      <div className="ml-auto h-12 w-1/2 animate-pulse rounded-lg bg-muted" />
                    </div>
                  ) : visibleMessages.length === 0 ? (
                    <div className="flex min-h-[45vh] flex-col items-center justify-center text-center">
                      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
                        <Hash className="h-8 w-8 text-primary" />
                      </div>
                      <h2 className="text-xl font-semibold">Welcome to #{activeChannel.name}</h2>
                      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                        This is the start of the channel. Send the first message to get things moving.
                      </p>
                    </div>
                  ) : (
                    visibleMessages.map((message, index) => {
                      const messageDate = message.createdAt ? new Date(message.createdAt) : null;
                      const previousDate =
                        index > 0 && visibleMessages[index - 1].createdAt
                          ? new Date(visibleMessages[index - 1].createdAt!)
                          : null;
                      const isNewDay =
                        !!messageDate &&
                        (!previousDate || messageDate.toDateString() !== previousDate.toDateString());
                      const sender = members.find((member) => member.id === message.senderId);
                      const senderName = sender?.displayName || sender?.username || sender?.firstName || "Member";
                      const attachment =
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
                          : undefined;
                      return (
                        <div key={message.id} data-message-id={message.id}>
                          {isNewDay && messageDate && (
                            <div className="mb-4 mt-7 flex items-center gap-3 text-xs font-medium text-muted-foreground">
                              <span className="h-px flex-1 bg-border" />
                              <span className="shrink-0">
                                {messageDate.toLocaleDateString([], {
                                  weekday: "long",
                                  month: "long",
                                  day: "numeric",
                                  year: "numeric",
                                })}
                              </span>
                              <span className="h-px flex-1 bg-border" />
                            </div>
                          )}
                        {message.pollData && message.pollResults ? (
                          <PollCard
                            poll={message.pollData}
                            results={message.pollResults}
                            senderName={senderName}
                            senderColor={sender?.usernameColor}
                            timestamp={
                              message.createdAt
                                ? new Date(message.createdAt).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "Now"
                            }
                            canDelete={user.isAdmin}
                            canViewVoters={user.isAdmin}
                            isArchived={message.isArchived}
                            onDelete={() => deleteMessageMutation.mutate(message.id)}
                            onReply={() =>
                              setReplyingTo({
                                id: message.id,
                                content: message.content,
                                senderId: message.senderId,
                                senderName,
                              })
                            }
                            onVote={(optionIndexes) => voteOnPoll(message.id, optionIndexes)}
                            reactions={message.reactions}
                            onToggleReaction={(emoji) =>
                              toggleMessageReaction(message.channelId, message.id, emoji)
                            }
                          />
                        ) : <ChatBubble
                          message={message.content}
                          timestamp={
                            message.createdAt
                              ? new Date(message.createdAt).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "Now"
                          }
                          isSent={message.senderId === user.id}
                          senderName={senderName}
                          senderColor={sender?.usernameColor}
                          avatarUrl={sender?.profileImageUrl}
                          isMentionedUser={message.mentionUserIds.includes(user.id)}
                          attachment={attachment}
                          mentionNames={message.mentionUserIds
                            .map((mentionId) => {
                              const mentionedMember = members.find((member) => member.id === mentionId);
                              return mentionedMember?.displayName || mentionedMember?.username || mentionedMember?.firstName || "";
                            })
                            .filter(Boolean)}
                          reply={message.reply}
                          onJumpToReply={jumpToChannelMessage}
                          onReply={() =>
                            setReplyingTo(
                              message.reply || {
                                id: message.id,
                                content: message.content,
                                senderId: message.senderId,
                                senderName,
                              },
                            )
                          }
                          canDelete={user.isAdmin}
                          onDelete={() => deleteMessageMutation.mutate(message.id)}
                          reactions={message.reactions}
                          reactionsDisabled={message.isArchived}
                          onToggleReaction={(emoji) =>
                            toggleMessageReaction(message.channelId, message.id, emoji)
                          }
                        />}
                        </div>
                      );
                    })
                  )}
                  {typingNames.length > 0 && (
                    <div className="mb-4 text-sm italic text-muted-foreground">
                      {typingNames.join(", ")} {typingNames.length === 1 ? "is" : "are"} typing...
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>
              {canSendMessages ? (
                <div onKeyDown={handleTyping}>
                  <MessageInput
                    placeholder={`Message #${activeChannel.name}`}
                    onSendMessage={handleSendMessage}
                    onSendGif={handleSendGif}
                    onCreatePoll={pollsChannel && user.isAdmin ? () => setPollCreateOpen(true) : undefined}
                    isUploading={attachmentUploading}
                    mentionableMembers={mentionableMembers}
                    canUseEveryoneMention={user.isAdmin}
                    replyTo={replyingTo}
                    onCancelReply={() => setReplyingTo(null)}
                    onFileError={(message) =>
                      toast({
                        title: "File not attached",
                        description: message,
                        variant: "destructive",
                      })
                    }
                  />
                </div>
              ) : (
                <div className="border-t border-border bg-muted/30 px-4 py-4 text-center text-sm text-muted-foreground">
                  {auditLogActive
                    ? "This audit log channel is read-only."
                    : rulesChannelActive
                      ? "Rules are published by the site owner."
                    : `Only admins can post in #${activeChannel.name}.`}
                </div>
              )}
              </>}
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-center">
              <div>
                <Hash className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
                <h2 className="text-lg font-semibold">No channels yet</h2>
                <p className="text-sm text-muted-foreground">An admin can create a channel from Server settings.</p>
              </div>
            </div>
          )}
        </main>

        <aside
          className={`glass-panel ${
            mobileMembersOpen
              ? "fixed inset-y-0 right-0 z-50 flex w-[min(20rem,88vw)]"
              : membersOpen
                ? "hidden lg:flex"
                : "hidden"
          } min-h-0 shrink-0 border-y-0 border-r-0 border-l border-border/60 bg-card/95 p-4 lg:static lg:w-64 lg:flex-col lg:bg-card/55`}
          style={{ top: "var(--site-announcement-height, 0px)", bottom: 0 }}
        >
          <div className="mb-4 flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Members</h2>
            <Badge variant="secondary" className="ml-auto">
              {visibleMembers.length}
            </Badge>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => {
                setMembersOpen(false);
                setMobileMembersOpen(false);
              }}
              aria-label="Hide member list"
              title="Hide member list"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={memberSearch}
              onChange={(event) => setMemberSearch(event.target.value)}
              placeholder="Find a member"
              className="pl-9"
              aria-label="Find a member"
            />
          </div>
            <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-1">
              {filteredMembers.map((member) => (
                <div key={member.id} className={`chat-member-row flex items-center gap-2 px-2 py-2 ${member.isBanned ? "opacity-50" : ""}`}>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      setSelectedMember(member);
                      setMobileMembersOpen(false);
                    }}
                    aria-label={`View ${member.displayName || member.username || "member"} profile`}
                  >
                    <UserAvatar
                      name={member.displayName || member.username || "Member"}
                      avatarUrl={member.profileImageUrl || undefined}
                      size="sm"
                      showOnlineStatus
                      isOnline={member.status === "online" && !member.isBanned}
                      isDoNotDisturb={member.status === "online" && member.doNotDisturb}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm" style={{ color: member.usernameColor }}>
                          <span className="inline-flex max-w-full items-center gap-1">
                            <span className="truncate">{member.displayName || member.username || "Member"}</span>
                            <CodeCoemsCrown username={member.username} />
                          </span>
                      </span>
                      {(member.customStatus || member.isOwner || member.isAdmin) && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {member.customStatus || (member.isOwner ? "Owner" : "Admin")}
                        </span>
                      )}
                      {member.roles?.length > 0 && (
                        <span className="flex flex-wrap gap-1 pt-0.5">
                          {member.roles.map((role) => (
                            <span
                              key={role.id}
                              className="rounded border px-1 text-[10px] leading-4"
                              style={{ borderColor: role.color, color: role.color }}
                            >
                              {role.name}
                            </span>
                          ))}
                        </span>
                      )}
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            member.status === "online" && member.doNotDisturb
                              ? "bg-red-500"
                              : member.status === "online" && !member.isBanned
                              ? "bg-status-online"
                              : "bg-status-offline"
                          }`}
                        />
                        {member.isBanned
                          ? "Banned"
                          : member.status === "online" && member.doNotDisturb
                            ? "Do not disturb"
                            : member.status === "online"
                              ? "Online"
                              : "Offline"}
                      </span>
                    </span>
                  </button>
                  {!member.isBanned && member.id !== user.id && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      onClick={() => void openDirectMessage(member)}
                      aria-label={`Message ${member.displayName || member.username || member.firstName || "member"} privately`}
                      title="Send a private message"
                    >
                      <MessageSquare className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </ScrollArea>
        </aside>
      </div>
      {activeVoiceRoom && (
        <VoiceChatRoom
          key={`${activeVoiceRoom.roomType}:${activeVoiceRoom.roomId}`}
          roomType={activeVoiceRoom.roomType}
          roomId={activeVoiceRoom.roomId}
          roomLabel={activeVoiceRoom.roomLabel}
          autoJoin
          onLeave={() => clearVoiceRoom(activeVoiceRoom.roomType, activeVoiceRoom.roomId)}
        />
      )}
    </>
  );
}