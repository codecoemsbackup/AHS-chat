import { randomUUID } from "node:crypto";
import {
  favoriteGifs,
  customRoles,
  memberCustomRoles,
  siteAnnouncements,
  ruleSuggestions,
  contributionSuggestions,
  publishedRules,
  users,
  servers,
  channels,
  serverMessages,
  pollVotes,
  messageReactions,
  dmConversations,
  dmMessages,
  dmMessageReactions,
  titanBotMessages,
  friendNicknames,
  groupChats,
  groupChatMembers,
  groupChatMessages,
  bannedUsers,
  uploads,
  type User,
  type CustomRole,
  type UpsertUser,
  type SiteAnnouncement,
  type RuleSuggestion,
  type ContributionSuggestion,
  type PublishedRule,
  type FavoriteGif,
  type FavoriteGifInput,
  type Server,
  type Channel,
  type ServerMessage,
  type ServerMessageWithRelations,
  type MessageReplyPreview,
  type InsertServerMessage,
  type PollDefinition,
  type PollResults,
  type PollVoter,
  type MessagePage,
  type MessagePagination,
  type DmConversation,
  type DmConversationWithPeer,
  type DmMessage,
  type InsertDmMessage,
  type DmMessageWithSender,
  type TitanBotMessage,
  type GroupChatWithMembers,
  type GroupChatMessageWithSender,
  type MessageReactionSummary,
} from "@shared/schema";
import type * as schema from "@shared/schema";
import { db } from "./db";
import {
  and,
  asc,
  desc,
  eq,
  ExtractTablesWithRelations,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { NodePgTransaction } from "drizzle-orm/node-postgres";
import {
  isMessageArchiveConfigured,
  prepareMessageArchive,
  readArchivedChannelMessage,
  readArchivedChannelMessages,
  writeArchivedUpload,
  removeChannelMessageArchive,
  writeArchivedChannelMessage,
  type ArchivedChannelMessage,
} from "./channelMessageArchive";

export const MAIN_SERVER_ID = "main";
export const DEFAULT_CHANNEL_NAME = "general";
const MAX_DATABASE_MESSAGES_PER_CHANNEL = 500;

type DatabaseTransaction = NodePgTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

export type ServerMember = User & {
  isBanned: boolean;
  banReason: string | null;
  roles: CustomRole[];
};

function summarizeReactions(
  rows: Array<{ emoji: string; userId: string; name: string }>,
  userId: string,
): MessageReactionSummary[] {
  const grouped = new Map<
    string,
    { count: number; reactedByMe: boolean; users: Array<{ userId: string; name: string }> }
  >();
  for (const row of rows) {
    const summary = grouped.get(row.emoji) || { count: 0, reactedByMe: false, users: [] };
    summary.count += 1;
    if (row.userId === userId) summary.reactedByMe = true;
    summary.users.push({ userId: row.userId, name: row.name });
    grouped.set(row.emoji, summary);
  }
  return Array.from(grouped, ([emoji, summary]) => ({ emoji, ...summary }));
}

async function archiveOldestChannelMessage(
  transaction: DatabaseTransaction,
  channelId: string,
) {
  const [message] = await transaction
    .select()
    .from(serverMessages)
    .where(eq(serverMessages.channelId, channelId))
    .orderBy(asc(serverMessages.createdAt), asc(serverMessages.id))
    .limit(1)
    .for("update");
  if (!message) return false;

  const [reactions, votes] = await Promise.all([
    transaction
      .select({
        emoji: messageReactions.emoji,
        userId: messageReactions.userId,
        username: users.username,
        displayName: users.displayName,
        firstName: users.firstName,
      })
      .from(messageReactions)
      .innerJoin(users, eq(users.id, messageReactions.userId))
      .where(eq(messageReactions.messageId, message.id)),
    transaction
      .select({
        userId: pollVotes.userId,
        optionIndex: pollVotes.optionIndex,
        username: users.username,
        displayName: users.displayName,
        firstName: users.firstName,
      })
      .from(pollVotes)
      .innerJoin(users, eq(users.id, pollVotes.userId))
      .where(eq(pollVotes.messageId, message.id)),
  ]);
  const archive: ArchivedChannelMessage = {
    message,
    reactions: reactions.map((reaction) => ({
      emoji: reaction.emoji,
      userId: reaction.userId,
      name: reaction.displayName || reaction.username || reaction.firstName || "Member",
    })),
    votes,
  };
  await writeArchivedChannelMessage(archive);
  const uploadKey = message.attachmentUrl?.replace(/^\/uploads\//, "");
  if (uploadKey?.startsWith("files/")) {
    const [upload] = await transaction
      .select()
      .from(uploads)
      .where(eq(uploads.key, uploadKey));
    if (upload) {
      await writeArchivedUpload({
        key: upload.key,
        mimeType: upload.mimeType,
        originalName: upload.originalName,
        size: upload.size,
        data: upload.data,
      });
      await transaction.delete(uploads).where(eq(uploads.key, uploadKey));
    }
  }
  await transaction.delete(serverMessages).where(eq(serverMessages.id, message.id));
  return true;
}

async function ensureChannelMessageCapacity(
  transaction: DatabaseTransaction,
  channelId: string,
  reserveForNewMessage = true,
) {
  const [result] = await transaction
    .select({ count: sql<number>`count(*)::int` })
    .from(serverMessages)
    .where(eq(serverMessages.channelId, channelId));
  const maxExistingMessages =
    MAX_DATABASE_MESSAGES_PER_CHANNEL - (reserveForNewMessage ? 1 : 0);
  let count = result.count;
  if (count <= maxExistingMessages) return;
  if (!isMessageArchiveConfigured()) {
    throw new Error(
      "Channel message archiving is not configured. Set MESSAGE_ARCHIVE_DIR to a Render Persistent Disk path.",
    );
  }
  while (count > maxExistingMessages) {
    const archived = await archiveOldestChannelMessage(transaction, channelId);
    if (!archived) {
      throw new Error("Could not archive enough channel messages to enforce the database limit.");
    }
    count -= 1;
  }
}

export interface IStorage {
  ensureCustomRolesSchema(): Promise<void>;
  getCustomRoles(): Promise<CustomRole[]>;
  createCustomRole(name: string, color: string): Promise<CustomRole>;
  deleteCustomRole(roleId: string): Promise<boolean>;
  setMemberCustomRoles(userId: string, roleIds: string[]): Promise<void>;
  ensureFavoriteGifsSchema(): Promise<void>;
  getFavoriteGifs(userId: string): Promise<FavoriteGif[]>;
  addFavoriteGif(userId: string, favorite: FavoriteGifInput): Promise<FavoriteGif>;
  removeFavoriteGif(userId: string, favoriteId: string): Promise<boolean>;
  ensureSiteAnnouncementSchema(): Promise<void>;
  getSiteAnnouncement(): Promise<SiteAnnouncement | undefined>;
  publishSiteAnnouncement(message: string): Promise<SiteAnnouncement>;
  clearSiteAnnouncement(): Promise<boolean>;
  ensureRuleSuggestionSchema(): Promise<void>;
  ensureContributionSuggestionSchema(): Promise<void>;
  createContributionSuggestion(userId: string, suggestion: string): Promise<ContributionSuggestion>;
  getContributionSuggestionsByUser(userId: string): Promise<ContributionSuggestion[]>;
  getContributionSuggestionNotices(userId: string): Promise<ContributionSuggestion[]>;
  dismissContributionSuggestionNotice(userId: string, suggestionId: string): Promise<boolean>;
  getPendingContributionSuggestions(): Promise<Array<ContributionSuggestion & { username: string | null }>>;
  getPendingSuggestionCounts(): Promise<{
    ruleSuggestions: number;
    contributionSuggestions: number;
  }>;
  reviewContributionSuggestion(
    suggestionId: string,
    status: "approved" | "denied",
    reason: string,
  ): Promise<ContributionSuggestion | undefined>;
  createRuleSuggestion(userId: string, suggestion: string): Promise<RuleSuggestion>;
  getRuleSuggestionsByUser(userId: string): Promise<RuleSuggestion[]>;
  getRuleSuggestionNotices(userId: string): Promise<RuleSuggestion[]>;
  dismissRuleSuggestionNotice(userId: string, suggestionId: string): Promise<boolean>;
  getPendingRuleSuggestions(): Promise<Array<RuleSuggestion & { username: string | null }>>;
  reviewRuleSuggestion(
    suggestionId: string,
    status: "approved" | "approved_edited" | "denied",
    reason: string,
    approvedText: string | null,
  ): Promise<RuleSuggestion | undefined>;
  unapproveRuleSuggestion(suggestionId: string): Promise<RuleSuggestion | undefined>;
  ensurePublishedRulesSchema(): Promise<void>;
  getPublishedRules(): Promise<PublishedRule[]>;
  createPublishedRule(content: string): Promise<PublishedRule>;
  updatePublishedRule(ruleId: string, content: string): Promise<PublishedRule | undefined>;
  deletePublishedRule(ruleId: string): Promise<boolean>;
  getUser(id: string): Promise<User | undefined>;
  upsertUser(user: UpsertUser): Promise<User>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  updateEmail(userId: string, email: string): Promise<User>;
  createLocalUser(username: string, email: string, passwordHash: string, firstName: string, lastName: string): Promise<User>;
  resetMemberPassword(userId: string, passwordHash: string): Promise<boolean>;
  updateRealName(userId: string, firstName: string, lastName: string): Promise<User>;
  updateUserStatus(userId: string, status: string): Promise<void>;
  updateCustomStatus(userId: string, customStatus: string | null): Promise<User>;
  updateDisplayName(userId: string, displayName: string | null): Promise<User>;
  updateDoNotDisturb(userId: string, enabled: boolean): Promise<User>;
  updateAppearance(userId: string, themeColor: string, usernameColor: string): Promise<User>;
  updateUsername(userId: string, username: string): Promise<User>;
  updateProfileImage(userId: string, profileImageUrl: string): Promise<User>;

  ensureServer(): Promise<Server>;
  ensureChannelTypeSchema(): Promise<void>;
  getChannels(): Promise<Channel[]>;
  getChannel(channelId: string): Promise<Channel | undefined>;
  getChannelForMessage(messageId: string): Promise<Channel | undefined>;
  getMessageForAudit(messageId: string): Promise<ServerMessage | undefined>;
  createChannel(name: string, description?: string, type?: "text" | "voice"): Promise<Channel>;
  updateChannel(channelId: string, name: string, description?: string): Promise<Channel>;
  deleteChannel(channelId: string): Promise<void>;
  archiveOverflowingChannelMessages(): Promise<void>;

  getMembers(): Promise<ServerMember[]>;
  updateAdmin(userId: string, isAdmin: boolean): Promise<User>;
  updateOwner(userId: string, isOwner: boolean): Promise<User>;
  banUser(userId: string, bannedBy: string, reason?: string): Promise<void>;
  unbanUser(userId: string): Promise<void>;
  isUserBanned(userId: string): Promise<boolean>;

  getChannelMessages(
    channelId: string,
    pagination: MessagePagination,
    userId: string,
    includeVoters?: boolean,
  ): Promise<MessagePage<ServerMessageWithRelations>>;
  createPoll(
    channelId: string,
    senderId: string,
    pollData: PollDefinition,
    includeVoters?: boolean,
  ): Promise<ServerMessageWithRelations>;
  voteOnPoll(
    messageId: string,
    userId: string,
    optionIndexes: number[],
    includeVoters?: boolean,
  ): Promise<ServerMessageWithRelations>;
  createMessage(message: InsertServerMessage & { senderId: string }): Promise<ServerMessageWithRelations>;
  deleteMessage(messageId: string, deletedBy: string): Promise<void>;
  getMessageReactions(messageIds: string[], userId: string): Promise<Map<string, MessageReactionSummary[]>>;
  toggleMessageReaction(messageId: string, userId: string, emoji: string): Promise<{
    added: boolean;
    reactions: MessageReactionSummary[];
  }>;

  getDmConversations(userId: string, canViewRealNames?: boolean): Promise<DmConversationWithPeer[]>;
  getDmConversation(conversationId: string, userId: string, canViewRealNames?: boolean): Promise<DmConversationWithPeer | undefined>;
  createDmConversation(requesterId: string, peerId: string, canViewRealNames?: boolean): Promise<DmConversationWithPeer>;
  respondToDmRequest(conversationId: string, userId: string, accepted: boolean): Promise<DmConversation | undefined>;
  cancelDmRequest(conversationId: string, userId: string): Promise<DmConversation | undefined>;
  getDmMessages(
    conversationId: string,
    pagination: MessagePagination,
    userId: string,
    canViewRealNames?: boolean,
  ): Promise<MessagePage<DmMessageWithSender>>;
  getDmMessageInConversation(messageId: string, conversationId: string): Promise<DmMessage | undefined>;
  createDmMessage(
    conversationId: string,
    senderId: string,
    message: InsertDmMessage,
  ): Promise<DmMessageWithSender>;
  getDmMessageReactions(messageIds: string[], userId: string): Promise<Map<string, MessageReactionSummary[]>>;
  toggleDmMessageReaction(conversationId: string, messageId: string, userId: string, emoji: string): Promise<{
    added: boolean;
    reactions: MessageReactionSummary[];
  }>;
  getTitanBotMessages(userId: string, limit?: number): Promise<TitanBotMessage[]>;
  createTitanBotMessage(userId: string, role: "user" | "assistant", content: string): Promise<TitanBotMessage>;
  getFriendNickname(ownerId: string, friendId: string): Promise<string | null>;
  setFriendNickname(ownerId: string, friendId: string, nickname: string): Promise<void>;
  getGroupChats(userId: string): Promise<GroupChatWithMembers[]>;
  getGroupChat(groupChatId: string, userId: string): Promise<GroupChatWithMembers | undefined>;
  createGroupChat(userId: string, name: string, friendIds: string[]): Promise<GroupChatWithMembers>;
  addGroupChatMember(groupChatId: string, ownerId: string, memberId: string): Promise<GroupChatWithMembers | undefined>;
  removeGroupChatMember(groupChatId: string, ownerId: string, memberId: string): Promise<GroupChatWithMembers | undefined>;
  updateGroupChatName(groupChatId: string, userId: string, name: string): Promise<GroupChatWithMembers | undefined>;
  updateGroupChatProfileImage(groupChatId: string, userId: string, profileImageUrl: string): Promise<GroupChatWithMembers | undefined>;
  deleteGroupChat(groupChatId: string, userId: string): Promise<boolean>;
  getGroupChatMessages(groupChatId: string, userId: string): Promise<GroupChatMessageWithSender[]>;
  createGroupChatMessage(groupChatId: string, senderId: string, content: string): Promise<GroupChatMessageWithSender>;
}

export class DatabaseStorage implements IStorage {
  async ensureChannelTypeSchema(): Promise<void> {
    await db.execute(sql`ALTER TABLE channels
      ADD COLUMN IF NOT EXISTS channel_type varchar NOT NULL DEFAULT 'text'`);
  }

  async ensureCustomRolesSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS custom_roles (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      name varchar(32) NOT NULL,
      color varchar(7) NOT NULL DEFAULT '#7c3aed',
      created_at timestamp NOT NULL DEFAULT now()
    )`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS custom_roles_name_lower_unique
      ON custom_roles (lower(name))`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS member_custom_roles (
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id varchar NOT NULL REFERENCES custom_roles(id) ON DELETE CASCADE,
      CONSTRAINT member_custom_roles_user_role_unique UNIQUE (user_id, role_id)
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS member_custom_roles_user_idx
      ON member_custom_roles (user_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS member_custom_roles_role_idx
      ON member_custom_roles (role_id)`);
  }

  async getCustomRoles(): Promise<CustomRole[]> {
    return db.select().from(customRoles).orderBy(asc(customRoles.name));
  }

  async createCustomRole(name: string, color: string): Promise<CustomRole> {
    const [role] = await db.insert(customRoles).values({ name, color }).returning();
    return role;
  }

  async deleteCustomRole(roleId: string): Promise<boolean> {
    const deleted = await db.delete(customRoles)
      .where(eq(customRoles.id, roleId))
      .returning({ id: customRoles.id });
    return deleted.length > 0;
  }

  async setMemberCustomRoles(userId: string, roleIds: string[]): Promise<void> {
    await db.transaction(async (transaction) => {
      await transaction.delete(memberCustomRoles)
        .where(eq(memberCustomRoles.userId, userId));
      if (roleIds.length) {
        await transaction.insert(memberCustomRoles).values(
          roleIds.map((roleId) => ({ userId, roleId })),
        );
      }
    });
  }

  async ensureFavoriteGifsSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS favorite_gifs (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title varchar(200) NOT NULL,
      url varchar(2048) NOT NULL,
      preview_url varchar(2048) NOT NULL,
      width integer,
      height integer,
      attachment_name varchar(120),
      attachment_mime_type varchar(120),
      attachment_size integer,
      created_at timestamp NOT NULL DEFAULT now()
    )`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS favorite_gifs_user_url_unique
      ON favorite_gifs (user_id, url)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS favorite_gifs_user_created_idx
      ON favorite_gifs (user_id, created_at)`);
  }

  async getFavoriteGifs(userId: string): Promise<FavoriteGif[]> {
    return db
      .select()
      .from(favoriteGifs)
      .where(eq(favoriteGifs.userId, userId))
      .orderBy(desc(favoriteGifs.createdAt));
  }

  async addFavoriteGif(userId: string, favorite: FavoriteGifInput): Promise<FavoriteGif> {
    const [saved] = await db
      .insert(favoriteGifs)
      .values({ ...favorite, userId })
      .onConflictDoUpdate({
        target: [favoriteGifs.userId, favoriteGifs.url],
        set: {
          title: favorite.title,
          previewUrl: favorite.previewUrl,
          width: favorite.width ?? null,
          height: favorite.height ?? null,
          attachmentName: favorite.attachmentName ?? null,
          attachmentMimeType: favorite.attachmentMimeType ?? null,
          attachmentSize: favorite.attachmentSize ?? null,
        },
      })
      .returning();
    return saved;
  }

  async removeFavoriteGif(userId: string, favoriteId: string): Promise<boolean> {
    const deleted = await db
      .delete(favoriteGifs)
      .where(and(eq(favoriteGifs.userId, userId), eq(favoriteGifs.id, favoriteId)))
      .returning({ id: favoriteGifs.id });
    return deleted.length > 0;
  }

  async ensureSiteAnnouncementSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS site_announcements (
      id varchar PRIMARY KEY,
      revision varchar NOT NULL,
      message text NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
  }

  async ensureRuleSuggestionSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS rule_suggestions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      suggestion text NOT NULL,
      status varchar NOT NULL DEFAULT 'pending',
      resolution_reason text,
      approved_text text,
      notice_dismissed boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      resolved_at timestamp
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS rule_suggestions_user_created_idx
      ON rule_suggestions (user_id, created_at)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS rule_suggestions_status_created_idx
      ON rule_suggestions (status, created_at)`);
  }

  async ensureContributionSuggestionSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS contribution_suggestions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      suggestion text NOT NULL,
      status varchar NOT NULL DEFAULT 'pending',
      resolution_reason text,
      notice_dismissed boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      resolved_at timestamp
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS contribution_suggestions_user_created_idx
      ON contribution_suggestions (user_id, created_at)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS contribution_suggestions_status_created_idx
      ON contribution_suggestions (status, created_at)`);
  }

  async createContributionSuggestion(
    userId: string,
    suggestion: string,
  ): Promise<ContributionSuggestion> {
    const [created] = await db
      .insert(contributionSuggestions)
      .values({ userId, suggestion })
      .returning();
    return created;
  }

  async getContributionSuggestionsByUser(userId: string): Promise<ContributionSuggestion[]> {
    return db.select()
      .from(contributionSuggestions)
      .where(eq(contributionSuggestions.userId, userId))
      .orderBy(desc(contributionSuggestions.createdAt));
  }

  async getContributionSuggestionNotices(userId: string): Promise<ContributionSuggestion[]> {
    return db.select()
      .from(contributionSuggestions)
      .where(and(
        eq(contributionSuggestions.userId, userId),
        sql`${contributionSuggestions.status} <> 'pending'`,
        eq(contributionSuggestions.noticeDismissed, false),
      ))
      .orderBy(asc(contributionSuggestions.resolvedAt));
  }

  async dismissContributionSuggestionNotice(userId: string, suggestionId: string): Promise<boolean> {
    const updated = await db.update(contributionSuggestions)
      .set({ noticeDismissed: true })
      .where(and(
        eq(contributionSuggestions.id, suggestionId),
        eq(contributionSuggestions.userId, userId),
        sql`${contributionSuggestions.status} <> 'pending'`,
        eq(contributionSuggestions.noticeDismissed, false),
      ))
      .returning({ id: contributionSuggestions.id });
    return updated.length > 0;
  }

  async getPendingContributionSuggestions(): Promise<
    Array<ContributionSuggestion & { username: string | null }>
  > {
    return db.select({
      id: contributionSuggestions.id,
      userId: contributionSuggestions.userId,
      suggestion: contributionSuggestions.suggestion,
      status: contributionSuggestions.status,
      resolutionReason: contributionSuggestions.resolutionReason,
      noticeDismissed: contributionSuggestions.noticeDismissed,
      createdAt: contributionSuggestions.createdAt,
      resolvedAt: contributionSuggestions.resolvedAt,
      username: users.username,
    })
      .from(contributionSuggestions)
      .innerJoin(users, eq(users.id, contributionSuggestions.userId))
      .where(eq(contributionSuggestions.status, "pending"))
      .orderBy(asc(contributionSuggestions.createdAt));
  }

  async getPendingSuggestionCounts(): Promise<{
    ruleSuggestions: number;
    contributionSuggestions: number;
  }> {
    const [ruleResult, contributionResult] = await Promise.all([
      db.select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(ruleSuggestions)
        .where(eq(ruleSuggestions.status, "pending")),
      db.select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(contributionSuggestions)
        .where(eq(contributionSuggestions.status, "pending")),
    ]);
    return {
      ruleSuggestions: ruleResult[0]?.count ?? 0,
      contributionSuggestions: contributionResult[0]?.count ?? 0,
    };
  }

  async reviewContributionSuggestion(
    suggestionId: string,
    status: "approved" | "denied",
    reason: string,
  ): Promise<ContributionSuggestion | undefined> {
    const [updated] = await db.update(contributionSuggestions)
      .set({
        status,
        resolutionReason: reason,
        noticeDismissed: false,
        resolvedAt: new Date(),
      })
      .where(and(
        eq(contributionSuggestions.id, suggestionId),
        eq(contributionSuggestions.status, "pending"),
      ))
      .returning();
    return updated;
  }

  async ensurePublishedRulesSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS published_rules (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      content text NOT NULL,
      source_suggestion_id varchar UNIQUE REFERENCES rule_suggestions(id) ON DELETE SET NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS published_rules_created_idx
      ON published_rules (created_at)`);
    await db.execute(sql`INSERT INTO published_rules (
      content, source_suggestion_id, created_at, updated_at
    )
    SELECT
      CASE WHEN status = 'approved_edited' THEN approved_text ELSE suggestion END,
      id,
      COALESCE(resolved_at, created_at),
      COALESCE(resolved_at, created_at)
    FROM rule_suggestions
    WHERE status IN ('approved', 'approved_edited')
    ON CONFLICT (source_suggestion_id) DO NOTHING`);
  }

  async getPublishedRules(): Promise<PublishedRule[]> {
    return db.select().from(publishedRules).orderBy(asc(publishedRules.createdAt), asc(publishedRules.id));
  }

  async createPublishedRule(content: string): Promise<PublishedRule> {
    const [created] = await db.insert(publishedRules).values({ content }).returning();
    return created;
  }

  async updatePublishedRule(ruleId: string, content: string): Promise<PublishedRule | undefined> {
    const [updated] = await db.update(publishedRules)
      .set({ content, updatedAt: new Date() })
      .where(eq(publishedRules.id, ruleId))
      .returning();
    return updated;
  }

  async deletePublishedRule(ruleId: string): Promise<boolean> {
    const deleted = await db.delete(publishedRules)
      .where(eq(publishedRules.id, ruleId))
      .returning({ id: publishedRules.id });
    return deleted.length > 0;
  }

  async createRuleSuggestion(userId: string, suggestion: string): Promise<RuleSuggestion> {
    const [created] = await db.insert(ruleSuggestions).values({ userId, suggestion }).returning();
    return created;
  }

  async getRuleSuggestionsByUser(userId: string): Promise<RuleSuggestion[]> {
    return db.select().from(ruleSuggestions)
      .where(eq(ruleSuggestions.userId, userId))
      .orderBy(desc(ruleSuggestions.createdAt));
  }

  async getRuleSuggestionNotices(userId: string): Promise<RuleSuggestion[]> {
    return db.select().from(ruleSuggestions)
      .where(and(
        eq(ruleSuggestions.userId, userId),
        sql`${ruleSuggestions.status} <> 'pending'`,
        eq(ruleSuggestions.noticeDismissed, false),
      ))
      .orderBy(asc(ruleSuggestions.resolvedAt));
  }

  async dismissRuleSuggestionNotice(userId: string, suggestionId: string): Promise<boolean> {
    const updated = await db.update(ruleSuggestions)
      .set({ noticeDismissed: true })
      .where(and(
        eq(ruleSuggestions.id, suggestionId),
        eq(ruleSuggestions.userId, userId),
        sql`${ruleSuggestions.status} <> 'pending'`,
        eq(ruleSuggestions.noticeDismissed, false),
      ))
      .returning({ id: ruleSuggestions.id });
    return updated.length > 0;
  }

  async getPendingRuleSuggestions(): Promise<Array<RuleSuggestion & { username: string | null }>> {
    return db.select({
      id: ruleSuggestions.id,
      userId: ruleSuggestions.userId,
      suggestion: ruleSuggestions.suggestion,
      status: ruleSuggestions.status,
      resolutionReason: ruleSuggestions.resolutionReason,
      approvedText: ruleSuggestions.approvedText,
      noticeDismissed: ruleSuggestions.noticeDismissed,
      createdAt: ruleSuggestions.createdAt,
      resolvedAt: ruleSuggestions.resolvedAt,
      username: users.username,
    })
      .from(ruleSuggestions)
      .innerJoin(users, eq(users.id, ruleSuggestions.userId))
      .where(eq(ruleSuggestions.status, "pending"))
      .orderBy(asc(ruleSuggestions.createdAt));
  }

  async reviewRuleSuggestion(
    suggestionId: string,
    status: "approved" | "approved_edited" | "denied",
    reason: string,
    approvedText: string | null,
  ): Promise<RuleSuggestion | undefined> {
    return db.transaction(async (transaction) => {
      const [updated] = await transaction.update(ruleSuggestions)
        .set({
          status,
          resolutionReason: reason,
          approvedText: status === "approved_edited" ? approvedText : null,
          noticeDismissed: false,
          resolvedAt: new Date(),
        })
        .where(and(
          eq(ruleSuggestions.id, suggestionId),
          eq(ruleSuggestions.status, "pending"),
        ))
        .returning();
      if (!updated) return undefined;
      if (status === "approved" || status === "approved_edited") {
        await transaction.insert(publishedRules).values({
          content: status === "approved_edited" ? approvedText! : updated.suggestion,
          sourceSuggestionId: updated.id,
        });
      }
      return updated;
    });
  }

  async unapproveRuleSuggestion(suggestionId: string): Promise<RuleSuggestion | undefined> {
    return db.transaction(async (transaction) => {
      const [updated] = await transaction.update(ruleSuggestions)
        .set({
          status: "unapproved",
          resolutionReason: "The owner withdrew approval for this rule.",
          approvedText: null,
          noticeDismissed: false,
          resolvedAt: new Date(),
        })
        .where(and(
          eq(ruleSuggestions.id, suggestionId),
          inArray(ruleSuggestions.status, ["approved", "approved_edited"]),
        ))
        .returning();
      if (!updated) return undefined;
      await transaction.delete(publishedRules)
        .where(eq(publishedRules.sourceSuggestionId, suggestionId));
      return updated;
    });
  }

  async getSiteAnnouncement(): Promise<SiteAnnouncement | undefined> {
    const [announcement] = await db
      .select()
      .from(siteAnnouncements)
      .where(eq(siteAnnouncements.id, "active"));
    return announcement;
  }

  async publishSiteAnnouncement(message: string): Promise<SiteAnnouncement> {
    const revision = randomUUID();
    const [announcement] = await db
      .insert(siteAnnouncements)
      .values({
        id: "active",
        revision,
        message,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: siteAnnouncements.id,
        set: {
          revision,
          message,
          updatedAt: new Date(),
        },
      })
      .returning();
    return announcement;
  }

  async clearSiteAnnouncement(): Promise<boolean> {
    const deleted = await db
      .delete(siteAnnouncements)
      .where(eq(siteAnnouncements.id, "active"))
      .returning({ id: siteAnnouncements.id });
    return deleted.length > 0;
  }

  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async updateAppearance(
    userId: string,
    themeColor: string,
    usernameColor: string,
  ): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ themeColor, usernameColor, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const [user] = await db
      .insert(users)
      .values({ ...userData, isOwner: false })
      .onConflictDoUpdate({
        target: users.id,
        set: { ...userData, updatedAt: new Date() },
      })
      .returning();
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = lower(${username})`);
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`);
    return user;
  }

  async updateEmail(userId: string, email: string): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ email, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async createLocalUser(
    username: string,
    email: string,
    passwordHash: string,
    firstName: string,
    lastName: string,
  ): Promise<User> {
    const [user] = await db
      .insert(users)
      .values({ username, email, passwordHash, firstName, lastName })
      .returning();
    await this.ensureServer();
    return user;
  }

  async resetMemberPassword(userId: string, passwordHash: string): Promise<boolean> {
    return db.transaction(async (tx) => {
      const [updatedUser] = await tx
        .update(users)
        .set({ passwordHash, updatedAt: new Date() })
        .where(eq(users.id, userId))
        .returning({ id: users.id });
      if (!updatedUser) return false;

      await tx.execute(sql`
        DELETE FROM "sessions"
        WHERE sess -> 'passport' -> 'user' -> 'claims' ->> 'sub' = ${userId}
      `);
      return true;
    });
  }

  async updateRealName(userId: string, firstName: string, lastName: string): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ firstName, lastName, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async updateUserStatus(userId: string, status: string): Promise<void> {
    await db
      .update(users)
      .set({ status, lastSeen: new Date(), updatedAt: new Date() })
      .where(eq(users.id, userId));
  }

  async updateCustomStatus(userId: string, customStatus: string | null): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ customStatus, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async updateDisplayName(userId: string, displayName: string | null): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ displayName, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async updateDoNotDisturb(userId: string, enabled: boolean): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ doNotDisturb: enabled, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async updateUsername(userId: string, username: string): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ username, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    await this.claimOwnerIfNeeded();
    return user;
  }

  async updateProfileImage(userId: string, profileImageUrl: string): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ profileImageUrl, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  private async claimOwnerIfNeeded(): Promise<void> {
    await db
      .update(users)
      .set({
        isOwner: true,
        updatedAt: new Date(),
      })
      .where(sql`lower(${users.username}) = 'codecoems'`);
    await db
      .update(users)
      .set({ isAdmin: true, updatedAt: new Date() })
      .where(sql`lower(${users.username}) = 'codecoems'`);
  }

  async ensureServer(): Promise<Server> {
    await db
      .insert(servers)
      .values({
        id: MAIN_SERVER_ID,
        name: "AHS Chat",
        description: "One community. Every conversation in one place.",
      })
      .onConflictDoNothing();

    const [general] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(sql`${channels.serverId} = ${MAIN_SERVER_ID} AND lower(${channels.name}) = 'general'`)
      .limit(1);
    if (!general) {
      await db.insert(channels).values({
        serverId: MAIN_SERVER_ID,
        name: DEFAULT_CHANNEL_NAME,
        description: "The place where everyone can talk.",
        position: 0,
      });
    }
    const [staff] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(sql`${channels.serverId} = ${MAIN_SERVER_ID} AND lower(btrim(${channels.name})) = 'staff'`)
      .limit(1);
    if (!staff) {
      const [lastChannel] = await db
        .select({ position: channels.position })
        .from(channels)
        .where(eq(channels.serverId, MAIN_SERVER_ID))
        .orderBy(desc(channels.position))
        .limit(1);
      await db.insert(channels).values({
        serverId: MAIN_SERVER_ID,
        name: "staff",
        description: "Private chat for server staff.",
        position: (lastChannel?.position ?? 0) + 1,
      });
    }
    const [auditLog] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(sql`${channels.serverId} = ${MAIN_SERVER_ID} AND lower(btrim(${channels.name})) = 'audit-log'`)
      .limit(1);
    if (!auditLog) {
      const [lastChannel] = await db
        .select({ position: channels.position })
        .from(channels)
        .where(eq(channels.serverId, MAIN_SERVER_ID))
        .orderBy(desc(channels.position))
        .limit(1);
      await db.insert(channels).values({
        serverId: MAIN_SERVER_ID,
        name: "audit-log",
        description: "Private read-only log of staff message actions.",
        position: (lastChannel?.position ?? 0) + 1,
      });
    }
    await this.claimOwnerIfNeeded();
    const [server] = await db.select().from(servers).where(eq(servers.id, MAIN_SERVER_ID));
    return server;
  }

  async ensureDmSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS dm_conversations (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      participant_one_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      participant_two_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      requester_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status varchar NOT NULL DEFAULT 'pending',
      created_at timestamp DEFAULT now(),
      updated_at timestamp DEFAULT now()
    )`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS dm_conversations_participants_unique
      ON dm_conversations (participant_one_id, participant_two_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dm_conversations_participant_one_idx
      ON dm_conversations (participant_one_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dm_conversations_participant_two_idx
      ON dm_conversations (participant_two_id)`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS dm_messages (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id varchar NOT NULL REFERENCES dm_conversations(id) ON DELETE CASCADE,
      sender_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reply_to_id varchar,
      content text NOT NULL,
      attachment_url varchar,
      attachment_name varchar,
      attachment_mime_type varchar,
      attachment_size integer,
      created_at timestamp DEFAULT now()
    )`);
    await db.execute(sql`ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS reply_to_id varchar`);
    await db.execute(sql`ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS attachment_url varchar`);
    await db.execute(sql`ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS attachment_name varchar`);
    await db.execute(sql`ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS attachment_mime_type varchar`);
    await db.execute(sql`ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS attachment_size integer`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dm_messages_conversation_created_idx
      ON dm_messages (conversation_id, created_at)`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS titan_bot_messages (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role varchar NOT NULL,
      content text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT titan_bot_messages_role_check CHECK (role IN ('user', 'assistant'))
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS titan_bot_messages_user_created_idx
      ON titan_bot_messages (user_id, created_at, id)`);
  }

  async ensureFriendsAndGroupChatsSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS friend_nicknames (
      owner_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nickname varchar(40) NOT NULL,
      updated_at timestamp DEFAULT now(),
      CONSTRAINT friend_nicknames_owner_friend_unique UNIQUE (owner_id, friend_id)
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS friend_nicknames_owner_idx
      ON friend_nicknames (owner_id)`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS group_chats (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      name varchar(60) NOT NULL,
      profile_image_url varchar,
      creator_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp DEFAULT now(),
      updated_at timestamp DEFAULT now()
    )`);
    await db.execute(sql`ALTER TABLE group_chats
      ADD COLUMN IF NOT EXISTS profile_image_url varchar`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS group_chat_members (
      group_chat_id varchar NOT NULL REFERENCES group_chats(id) ON DELETE CASCADE,
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at timestamp DEFAULT now(),
      CONSTRAINT group_chat_members_chat_user_unique UNIQUE (group_chat_id, user_id)
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS group_chat_members_user_idx
      ON group_chat_members (user_id)`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS group_chat_messages (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      group_chat_id varchar NOT NULL REFERENCES group_chats(id) ON DELETE CASCADE,
      sender_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content text NOT NULL,
      created_at timestamp DEFAULT now()
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS group_chat_messages_chat_created_idx
      ON group_chat_messages (group_chat_id, created_at)`);
  }

  async ensureUploadsSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS uploads (
      key varchar PRIMARY KEY,
      mime_type varchar(120) NOT NULL,
      original_name varchar(120) NOT NULL,
      size integer NOT NULL,
      data bytea NOT NULL,
      created_at timestamp DEFAULT now()
    )`);
  }

  async ensureCustomStatusSchema(): Promise<void> {
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_status varchar(80)`);
  }

  async ensureDisplayNameSchema(): Promise<void> {
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name varchar(40)`);
  }

  async ensureDoNotDisturbSchema(): Promise<void> {
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS do_not_disturb boolean NOT NULL DEFAULT false`);
  }

  async ensureAppearanceSchema(): Promise<void> {
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS theme_color varchar(7) NOT NULL DEFAULT '#7c3aed'`);
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS username_color varchar(7) NOT NULL DEFAULT '#ffffff'`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS app_migrations (
      name varchar(255) PRIMARY KEY,
      applied_at timestamp NOT NULL DEFAULT now()
    )`);
    await db.execute(sql`WITH applied AS (
      INSERT INTO app_migrations (name)
      VALUES ('username-color-white-default')
      ON CONFLICT DO NOTHING
      RETURNING name
    )
    UPDATE users
    SET username_color = '#ffffff'
    WHERE username_color = '#7c3aed'
      AND EXISTS (SELECT 1 FROM applied)`);
    await db.execute(sql`ALTER TABLE users ALTER COLUMN username_color SET DEFAULT '#ffffff'`);
  }

  async ensureMessagePaginationIndexes(): Promise<void> {
    await db.execute(sql`CREATE INDEX IF NOT EXISTS server_messages_channel_created_id_idx
      ON server_messages (channel_id, created_at, id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dm_messages_conversation_created_id_idx
      ON dm_messages (conversation_id, created_at, id)`);
  }

  async ensurePollsSchema(): Promise<void> {
    await db.execute(sql`ALTER TABLE server_messages ADD COLUMN IF NOT EXISTS poll_data jsonb`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS poll_votes (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      message_id varchar NOT NULL REFERENCES server_messages(id) ON DELETE CASCADE,
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_index integer NOT NULL,
      created_at timestamp DEFAULT now(),
      CONSTRAINT poll_votes_message_user_option_unique UNIQUE (message_id, user_id, option_index)
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS poll_votes_message_idx ON poll_votes (message_id)`);
  }

  async ensureMessageReactionsSchema(): Promise<void> {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS message_reactions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      message_id varchar NOT NULL REFERENCES server_messages(id) ON DELETE CASCADE,
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji varchar(32) NOT NULL,
      created_at timestamp DEFAULT now(),
      CONSTRAINT message_reactions_message_user_emoji_unique UNIQUE (message_id, user_id, emoji)
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS message_reactions_message_idx
      ON message_reactions (message_id)`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS dm_message_reactions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      message_id varchar NOT NULL REFERENCES dm_messages(id) ON DELETE CASCADE,
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji varchar(32) NOT NULL,
      created_at timestamp DEFAULT now(),
      CONSTRAINT dm_message_reactions_message_user_emoji_unique UNIQUE (message_id, user_id, emoji)
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dm_message_reactions_message_idx
      ON dm_message_reactions (message_id)`);
  }

  async getChannels(): Promise<Channel[]> {
    await this.ensureServer();
    return db
      .select()
      .from(channels)
      .where(eq(channels.serverId, MAIN_SERVER_ID))
      .orderBy(asc(channels.position), asc(channels.createdAt));
  }

  async getChannel(channelId: string): Promise<Channel | undefined> {
    const [channel] = await db.select().from(channels).where(eq(channels.id, channelId));
    return channel;
  }

  async getChannelForMessage(messageId: string): Promise<Channel | undefined> {
    const [channel] = await db
      .select({ channel: channels })
      .from(serverMessages)
      .innerJoin(channels, eq(channels.id, serverMessages.channelId))
      .where(eq(serverMessages.id, messageId));
    if (channel) return channel.channel;
    for (const candidate of await this.getChannels()) {
      if (await readArchivedChannelMessage(candidate.id, messageId)) return candidate;
    }
    return undefined;
  }

  async getMessageForAudit(messageId: string): Promise<ServerMessage | undefined> {
    const [message] = await db
      .select()
      .from(serverMessages)
      .where(eq(serverMessages.id, messageId));
    if (message) return message;

    for (const channel of await this.getChannels()) {
      const archived = await readArchivedChannelMessage(channel.id, messageId);
      if (archived) return archived.message;
    }
    return undefined;
  }

  async createChannel(
    name: string,
    description?: string,
    type: "text" | "voice" = "text",
  ): Promise<Channel> {
    const reservedName = name.trim().toLowerCase();
    if (reservedName === "staff") {
      throw new Error("The staff channel is reserved");
    }
    if (reservedName === "audit-log") {
      throw new Error("The audit log channel is reserved");
    }
    const existing = await db
      .select({ position: channels.position })
      .from(channels)
      .where(eq(channels.serverId, MAIN_SERVER_ID))
      .orderBy(desc(channels.position))
      .limit(1);
    const [channel] = await db
      .insert(channels)
      .values({
        serverId: MAIN_SERVER_ID,
        name,
        description: description || null,
        type,
        position: (existing[0]?.position ?? -1) + 1,
      })
      .returning();
    return channel;
  }

  async updateChannel(channelId: string, name: string, description?: string): Promise<Channel> {
    const reservedName = name.trim().toLowerCase();
    if (reservedName === "staff") {
      throw new Error("The staff channel name is reserved");
    }
    if (reservedName === "audit-log") {
      throw new Error("The audit log channel name is reserved");
    }
    const existingChannel = await this.getChannel(channelId);
    const existingName = existingChannel?.name.trim().toLowerCase();
    if (existingName === "staff") {
      throw new Error("The staff channel cannot be renamed");
    }
    if (existingName === "audit-log") {
      throw new Error("The audit log channel cannot be renamed");
    }
    const [channel] = await db
      .update(channels)
      .set({ name, description: description || null, updatedAt: new Date() })
      .where(eq(channels.id, channelId))
      .returning();
    return channel;
  }

  async deleteChannel(channelId: string): Promise<void> {
    const channel = await this.getChannel(channelId);
    if (!channel) throw new Error("Channel not found");
    if (channel.name.toLowerCase() === DEFAULT_CHANNEL_NAME) {
      throw new Error("The general channel cannot be deleted");
    }
    if (channel.name.trim().toLowerCase() === "staff") {
      throw new Error("The staff channel cannot be deleted");
    }
    if (channel.name.trim().toLowerCase() === "audit-log") {
      throw new Error("The audit log channel cannot be deleted");
    }
    await db.delete(channels).where(eq(channels.id, channelId));
    await removeChannelMessageArchive(channelId);
  }

  async getMembers(): Promise<ServerMember[]> {
    const rows = await db
      .select({ user: users, ban: bannedUsers })
      .from(users)
      .leftJoin(bannedUsers, eq(users.id, bannedUsers.userId))
      .orderBy(asc(users.username), asc(users.createdAt));
    const roleRows = rows.length
      ? await db.select({
          userId: memberCustomRoles.userId,
          role: customRoles,
        })
          .from(memberCustomRoles)
          .innerJoin(customRoles, eq(customRoles.id, memberCustomRoles.roleId))
      : [];
    const rolesByUser = new Map<string, CustomRole[]>();
    for (const row of roleRows) {
      const current = rolesByUser.get(row.userId) || [];
      current.push(row.role);
      rolesByUser.set(row.userId, current);
    }
    return rows.map(({ user, ban }) => ({
      ...user,
      isBanned: !!ban,
      banReason: ban?.reason ?? null,
      roles: rolesByUser.get(user.id) || [],
    }));
  }

  async updateAdmin(userId: string, isAdmin: boolean): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ isAdmin, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async updateOwner(userId: string, isOwner: boolean): Promise<User> {
    const [user] = await db
      .update(users)
      .set({
        isOwner,
        ...(isOwner ? { isAdmin: true } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async banUser(userId: string, bannedBy: string, reason?: string): Promise<void> {
    await db
      .insert(bannedUsers)
      .values({ userId, bannedBy, reason: reason || null })
      .onConflictDoUpdate({
        target: bannedUsers.userId,
        set: { bannedBy, reason: reason || null, createdAt: new Date() },
      });
  }

  async unbanUser(userId: string): Promise<void> {
    await db.delete(bannedUsers).where(eq(bannedUsers.userId, userId));
  }

  async isUserBanned(userId: string): Promise<boolean> {
    const [ban] = await db
      .select({ id: bannedUsers.id })
      .from(bannedUsers)
      .where(eq(bannedUsers.userId, userId));
    return !!ban;
  }

  async getChannelMessages(
    channelId: string,
    pagination: MessagePagination,
    userId: string,
    includeVoters = false,
  ): Promise<MessagePage<ServerMessageWithRelations>> {
    const conditions = [
      eq(serverMessages.channelId, channelId),
      isNull(serverMessages.deletedAt),
      sql`(
        btrim(${serverMessages.content}) <> ''
        OR ${serverMessages.attachmentUrl} IS NOT NULL
      )`,
    ];
    if (pagination.beforeCreatedAt && pagination.beforeId) {
      const beforeDate = new Date(pagination.beforeCreatedAt);
      conditions.push(
        or(
          lt(serverMessages.createdAt, beforeDate),
          and(
            eq(serverMessages.createdAt, beforeDate),
            lt(serverMessages.id, pagination.beforeId),
          ),
        )!,
      );
    }
    const databaseMessages = await db
      .select()
      .from(serverMessages)
      .where(and(...conditions))
      .orderBy(desc(serverMessages.createdAt), desc(serverMessages.id))
      .limit(pagination.limit + 1);
    let messages: Array<ServerMessage & { isArchived?: boolean }> = databaseMessages;
    let archiveRecords: ArchivedChannelMessage[] = [];
    if (databaseMessages.length <= pagination.limit) {
      const oldestDatabaseMessage = databaseMessages[databaseMessages.length - 1];
      const beforeCreatedAt = oldestDatabaseMessage?.createdAt
        ? new Date(oldestDatabaseMessage.createdAt)
        : pagination.beforeCreatedAt
          ? new Date(pagination.beforeCreatedAt)
          : undefined;
      const beforeId = oldestDatabaseMessage?.id || pagination.beforeId;
      archiveRecords = await readArchivedChannelMessages(
        channelId,
        beforeCreatedAt,
        beforeId,
        pagination.limit + 1,
      );
      const seenMessageIds = new Set(databaseMessages.map((message) => message.id));
      messages = [
        ...databaseMessages,
        ...archiveRecords
          .map(({ message }) => ({ ...message, isArchived: true }))
          .filter((message) => !seenMessageIds.has(message.id)),
      ].sort((a, b) => {
        const timeDifference =
          (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0);
        return timeDifference || b.id.localeCompare(a.id);
      });
    }
    const hasMore = messages.length > pagination.limit;
    const visibleMessages = messages
      .slice(0, pagination.limit)
      .filter(
        (message) =>
          message.content.replace(/[\s\u200B-\u200D\uFEFF]/g, "").length > 0 ||
          Boolean(message.attachmentUrl),
      )
      .reverse();
    const pollMessageIds = visibleMessages
      .filter((message) => message.pollData && !message.isArchived)
      .map((message) => message.id);
    const votes = pollMessageIds.length
      ? await db
          .select({
            userId: pollVotes.userId,
            messageId: pollVotes.messageId,
            optionIndex: pollVotes.optionIndex,
            username: users.username,
            displayName: users.displayName,
            firstName: users.firstName,
          })
          .from(pollVotes)
          .innerJoin(users, eq(users.id, pollVotes.userId))
          .where(inArray(pollVotes.messageId, pollMessageIds))
      : [];
    const votesByMessage = new Map<string, typeof votes>();
    for (const vote of votes) {
      const current = votesByMessage.get(vote.messageId) || [];
      current.push(vote);
      votesByMessage.set(vote.messageId, current);
    }
    const archiveRecordByMessageId = new Map(
      archiveRecords.map((record) => [record.message.id, record]),
    );
    for (const message of visibleMessages) {
      if (!message.isArchived) continue;
      const archivedRecord = archiveRecordByMessageId.get(message.id);
      if (!archivedRecord) continue;
      votesByMessage.set(
        message.id,
        archivedRecord.votes.map((vote) => ({
          ...vote,
          displayName: vote.displayName ?? null,
          messageId: message.id,
        })),
      );
    }
    const reactionsByMessage = await this.getMessageReactions(
      visibleMessages.filter((message) => !message.isArchived).map((message) => message.id),
      userId,
    );
    for (const message of visibleMessages) {
      if (!message.isArchived) continue;
      const archivedRecord = archiveRecordByMessageId.get(message.id);
      if (!archivedRecord) continue;
      reactionsByMessage.set(
        message.id,
        summarizeReactions(archivedRecord.reactions, userId),
      );
    }
    const formattedMessages = await Promise.all(
      visibleMessages.map(async (message) => {
        const withReply = await this.withReplyPreview(message);
        if (!message.pollData) {
          return {
            ...withReply,
            reactions: reactionsByMessage.get(message.id) || [],
          };
        }
        return {
          ...withReply,
          reactions: reactionsByMessage.get(message.id) || [],
          pollResults: this.buildPollResults(
            message.pollData,
            votesByMessage.get(message.id) || [],
            userId,
            includeVoters,
          ),
        };
      }),
    );
    return { messages: formattedMessages, hasMore };
  }

  async archiveOverflowingChannelMessages(): Promise<void> {
    if (!isMessageArchiveConfigured()) return;
    await prepareMessageArchive();
    const channelList = await this.getChannels();
    for (const channel of channelList) {
      await db.transaction(async (transaction) => {
        const [lockedChannel] = await transaction
          .select({ id: channels.id })
          .from(channels)
          .where(eq(channels.id, channel.id))
          .for("update");
        if (!lockedChannel) return;
        await ensureChannelMessageCapacity(transaction, channel.id, false);
      });
    }
  }

  async createPoll(
    channelId: string,
    senderId: string,
    pollData: PollDefinition,
    includeVoters = false,
  ): Promise<ServerMessageWithRelations> {
    const message = await db.transaction(async (transaction) => {
      const [lockedChannel] = await transaction
        .select({ id: channels.id })
        .from(channels)
        .where(eq(channels.id, channelId))
        .for("update");
      if (!lockedChannel) throw new Error("Channel not found");
      await ensureChannelMessageCapacity(transaction, channelId);
      const [createdMessage] = await transaction
        .insert(serverMessages)
        .values({
          channelId,
          senderId,
          content: pollData.question,
          pollData,
        })
        .returning();
      return createdMessage;
    });
    return this.getPollMessage(message, senderId, includeVoters);
  }

  async voteOnPoll(
    messageId: string,
    userId: string,
    optionIndexes: number[],
    includeVoters = false,
  ): Promise<ServerMessageWithRelations> {
    const [message] = await db
      .select()
      .from(serverMessages)
      .where(and(eq(serverMessages.id, messageId), isNull(serverMessages.deletedAt)));
    if (!message?.pollData) throw new Error("Poll not found");
    if (optionIndexes.some((index) => index >= message.pollData!.options.length)) {
      throw new Error("Selected poll option does not exist");
    }
    if (!message.pollData.allowMultiple && optionIndexes.length !== 1) {
      throw new Error("Choose exactly one option for this poll");
    }

    await db.transaction(async (transaction) => {
      await transaction
        .delete(pollVotes)
        .where(and(eq(pollVotes.messageId, messageId), eq(pollVotes.userId, userId)));
      await transaction.insert(pollVotes).values(
        optionIndexes.map((optionIndex) => ({ messageId, userId, optionIndex })),
      );
    });
    return this.getPollMessage(message, userId, includeVoters);
  }

  private async getPollMessage(
    message: ServerMessage,
    userId?: string,
    includeVoters = false,
  ): Promise<ServerMessageWithRelations> {
    const [withReply, votes, reactionsByMessage] = await Promise.all([
      this.withReplyPreview(message),
      db
        .select({
          userId: pollVotes.userId,
          optionIndex: pollVotes.optionIndex,
          username: users.username,
          displayName: users.displayName,
          firstName: users.firstName,
        })
        .from(pollVotes)
        .innerJoin(users, eq(users.id, pollVotes.userId))
        .where(eq(pollVotes.messageId, message.id)),
      this.getMessageReactions([message.id], userId || ""),
    ]);
    if (!message.pollData) {
      return { ...withReply, reactions: reactionsByMessage.get(message.id) || [] };
    }
    return {
      ...withReply,
      reactions: reactionsByMessage.get(message.id) || [],
      pollResults: this.buildPollResults(message.pollData, votes, userId, includeVoters),
    };
  }

  private buildPollResults(
    pollData: PollDefinition,
    votes: Array<{
      userId: string;
      optionIndex: number;
      username: string | null;
      displayName: string | null;
      firstName: string | null;
    }>,
    userId?: string,
    includeVoters = false,
  ): PollResults {
    const counts = pollData.options.map(() => 0);
    const userOptionIndexes: number[] = [];
    const voters = new Set<string>();
    const votersByOption: PollVoter[][] = pollData.options.map(() => []);
    for (const vote of votes) {
      if (vote.optionIndex < 0 || vote.optionIndex >= counts.length) continue;
      counts[vote.optionIndex] += 1;
      voters.add(vote.userId);
      if (vote.userId === userId) userOptionIndexes.push(vote.optionIndex);
      if (includeVoters) {
        votersByOption[vote.optionIndex].push({
          userId: vote.userId,
          name: vote.displayName || vote.username || "Member",
        });
      }
    }
    return {
      counts,
      totalVoters: voters.size,
      userOptionIndexes,
      ...(includeVoters ? { votersByOption } : {}),
    };
  }

  async createMessage(
    message: InsertServerMessage & { senderId: string },
  ): Promise<ServerMessageWithRelations> {
    const newMessage = await db.transaction(async (transaction) => {
      const [lockedChannel] = await transaction
        .select({ id: channels.id })
        .from(channels)
        .where(eq(channels.id, message.channelId))
        .for("update");
      if (!lockedChannel) throw new Error("Channel not found");
      await ensureChannelMessageCapacity(transaction, message.channelId);
      const [createdMessage] = await transaction
        .insert(serverMessages)
        .values(message)
        .returning();
      return createdMessage;
    });
    return this.withReplyPreview(newMessage);
  }

  private async withReplyPreview(message: ServerMessage): Promise<ServerMessageWithRelations> {
    if (!message.replyToId) return message;
    const [row] = await db
      .select({
        message: serverMessages,
        sender: users,
      })
      .from(serverMessages)
      .innerJoin(users, eq(users.id, serverMessages.senderId))
      .where(eq(serverMessages.id, message.replyToId));
    if (!row) {
      const archived = await readArchivedChannelMessage(
        message.channelId,
        message.replyToId,
      );
      if (!archived) return message;
      const [sender] = await db
        .select({ username: users.username, displayName: users.displayName })
        .from(users)
        .where(eq(users.id, archived.message.senderId));
      const reply: MessageReplyPreview = {
        id: archived.message.id,
        content: archived.message.content,
        senderId: archived.message.senderId,
        senderName: sender?.displayName || sender?.username || "Member",
      };
      return { ...message, reply };
    }
    const reply: MessageReplyPreview = {
      id: row.message.id,
      content: row.message.content,
      senderId: row.message.senderId,
      senderName: row.sender.displayName || row.sender.username || "Member",
    };
    return { ...message, reply };
  }

  async deleteMessage(messageId: string, deletedBy: string): Promise<void> {
    const [updatedMessage] = await db
      .update(serverMessages)
      .set({ deletedAt: new Date(), deletedBy })
      .where(eq(serverMessages.id, messageId))
      .returning({ id: serverMessages.id });
    if (updatedMessage) return;
    for (const channel of await this.getChannels()) {
      const archived = await readArchivedChannelMessage(channel.id, messageId);
      if (!archived) continue;
      archived.message.deletedAt = new Date();
      archived.message.deletedBy = deletedBy;
      await writeArchivedChannelMessage(archived);
      return;
    }
    throw new Error("Message not found");
  }

  async getMessageReactions(
    messageIds: string[],
    userId: string,
  ): Promise<Map<string, MessageReactionSummary[]>> {
    if (!messageIds.length) return new Map();
    const rows = await db
      .select({
        messageId: messageReactions.messageId,
        emoji: messageReactions.emoji,
        userId: messageReactions.userId,
        username: users.username,
        displayName: users.displayName,
        firstName: users.firstName,
      })
      .from(messageReactions)
      .innerJoin(users, eq(users.id, messageReactions.userId))
      .where(inArray(messageReactions.messageId, messageIds));
    const grouped = new Map<string, Array<{ emoji: string; userId: string; name: string }>>();
    for (const row of rows) {
      const current = grouped.get(row.messageId) || [];
      current.push({
        emoji: row.emoji,
        userId: row.userId,
        name: row.displayName || row.username || row.firstName || "Member",
      });
      grouped.set(row.messageId, current);
    }
    return new Map(
      Array.from(grouped, ([id, reactions]) => [id, summarizeReactions(reactions, userId)]),
    );
  }

  async toggleMessageReaction(
    messageId: string,
    userId: string,
    emoji: string,
  ): Promise<{ added: boolean; reactions: MessageReactionSummary[] }> {
    let added = false;
    await db.transaction(async (transaction) => {
      const [message] = await transaction
        .select({ id: serverMessages.id })
        .from(serverMessages)
        .where(and(eq(serverMessages.id, messageId), isNull(serverMessages.deletedAt)))
        .for("update");
      if (!message) throw new Error("Message not found");

      const [existing] = await transaction
        .select({ id: messageReactions.id })
        .from(messageReactions)
        .where(
          and(
            eq(messageReactions.messageId, messageId),
            eq(messageReactions.userId, userId),
            eq(messageReactions.emoji, emoji),
          ),
        );
      if (existing) {
        await transaction.delete(messageReactions).where(eq(messageReactions.id, existing.id));
        return;
      }

      const [count] = await transaction
        .select({ count: sql<number>`count(*)::int` })
        .from(messageReactions)
        .where(
          and(
            eq(messageReactions.messageId, messageId),
            eq(messageReactions.userId, userId),
          ),
        );
      if (count.count >= 10) throw new Error("You can add up to 10 reactions per message");
      await transaction.insert(messageReactions).values({ messageId, userId, emoji });
      added = true;
    });
    const reactionsByMessage = await this.getMessageReactions([messageId], userId);
    return { added, reactions: reactionsByMessage.get(messageId) || [] };
  }

  async getDmConversations(
    userId: string,
    canViewRealNames = false,
  ): Promise<DmConversationWithPeer[]> {
    const rows = await db
      .select({ conversation: dmConversations, peer: users })
      .from(dmConversations)
      .innerJoin(
        users,
        sql`${users.id} = CASE
          WHEN ${dmConversations.participantOneId} = ${userId}
          THEN ${dmConversations.participantTwoId}
          ELSE ${dmConversations.participantOneId}
        END`,
      )
      .where(
        sql`(${dmConversations.participantOneId} = ${userId}
          OR ${dmConversations.participantTwoId} = ${userId})
          AND ${dmConversations.status} NOT IN ('declined', 'cancelled')`,
      )
      .orderBy(desc(dmConversations.updatedAt));
    const nicknames = rows.length
      ? await db
          .select({ friendId: friendNicknames.friendId, nickname: friendNicknames.nickname })
          .from(friendNicknames)
          .where(eq(friendNicknames.ownerId, userId))
      : [];
    const nicknameByFriendId = new Map(
      nicknames.map(({ friendId, nickname }) => [friendId, nickname]),
    );
    return rows.map(({ conversation, peer }) => ({
      ...conversation,
      peer: {
        id: peer.id,
        username: peer.username,
        displayName: peer.displayName,
        firstName: canViewRealNames || peer.id === userId ? peer.firstName : null,
        profileImageUrl: peer.profileImageUrl,
        status: peer.status,
        customStatus: peer.customStatus,
        isOwner: peer.isOwner,
        usernameColor: peer.usernameColor,
        nickname: nicknameByFriendId.get(peer.id) || null,
      },
      isIncoming: conversation.requesterId !== userId,
    }));
  }

  async getFriendNickname(ownerId: string, friendId: string): Promise<string | null> {
    const [row] = await db
      .select({ nickname: friendNicknames.nickname })
      .from(friendNicknames)
      .where(and(
        eq(friendNicknames.ownerId, ownerId),
        eq(friendNicknames.friendId, friendId),
      ));
    return row?.nickname || null;
  }

  async setFriendNickname(ownerId: string, friendId: string, nickname: string): Promise<void> {
    const [conversation] = await db
      .select({ id: dmConversations.id })
      .from(dmConversations)
      .where(and(
        eq(dmConversations.status, "accepted"),
        sql`(
          (${dmConversations.participantOneId} = ${ownerId}
            AND ${dmConversations.participantTwoId} = ${friendId})
          OR (${dmConversations.participantTwoId} = ${ownerId}
            AND ${dmConversations.participantOneId} = ${friendId})
        )`,
      ))
      .limit(1);
    if (!conversation) throw new Error("You can only nickname an accepted friend");
    if (!nickname) {
      await db.delete(friendNicknames).where(and(
        eq(friendNicknames.ownerId, ownerId),
        eq(friendNicknames.friendId, friendId),
      ));
      return;
    }
    await db
      .insert(friendNicknames)
      .values({ ownerId, friendId, nickname, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [friendNicknames.ownerId, friendNicknames.friendId],
        set: { nickname, updatedAt: new Date() },
      });
  }

  async getGroupChats(userId: string): Promise<GroupChatWithMembers[]> {
    const rows = await db
      .select({ groupChat: groupChats })
      .from(groupChatMembers)
      .innerJoin(groupChats, eq(groupChats.id, groupChatMembers.groupChatId))
      .where(eq(groupChatMembers.userId, userId))
      .orderBy(desc(groupChats.updatedAt));
    const groups = await Promise.all(rows.map(({ groupChat }) =>
      this.getGroupChat(groupChat.id, userId),
    ));
    return groups.filter((group): group is GroupChatWithMembers => !!group);
  }

  async getGroupChat(
    groupChatId: string,
    userId: string,
  ): Promise<GroupChatWithMembers | undefined> {
    const [groupChat] = await db
      .select({ groupChat: groupChats })
      .from(groupChatMembers)
      .innerJoin(groupChats, eq(groupChats.id, groupChatMembers.groupChatId))
      .where(and(
        eq(groupChats.id, groupChatId),
        eq(groupChatMembers.userId, userId),
      ));
    if (!groupChat) return undefined;
    const members = await db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        profileImageUrl: users.profileImageUrl,
        usernameColor: users.usernameColor,
        nickname: friendNicknames.nickname,
      })
      .from(groupChatMembers)
      .innerJoin(users, eq(users.id, groupChatMembers.userId))
      .leftJoin(
        friendNicknames,
        and(
          eq(friendNicknames.friendId, users.id),
          eq(friendNicknames.ownerId, userId),
        ),
      )
      .where(eq(groupChatMembers.groupChatId, groupChatId));
    return { ...groupChat.groupChat, members };
  }

  async createGroupChat(
    userId: string,
    name: string,
    friendIds: string[],
  ): Promise<GroupChatWithMembers> {
    if (friendIds.includes(userId) || new Set(friendIds).size !== friendIds.length) {
      throw new Error("Choose unique friends other than yourself");
    }
    const groupChat = await db.transaction(async (transaction) => {
      for (const friendId of friendIds) {
        const [bannedFriend] = await transaction
          .select({ id: bannedUsers.id })
          .from(bannedUsers)
          .where(eq(bannedUsers.userId, friendId))
          .limit(1);
        if (bannedFriend) throw new Error("Banned members cannot be added to group chats");
        const [friendship] = await transaction
          .select({ id: dmConversations.id })
          .from(dmConversations)
          .where(and(
            eq(dmConversations.status, "accepted"),
            sql`(
              (${dmConversations.participantOneId} = ${userId}
                AND ${dmConversations.participantTwoId} = ${friendId})
              OR (${dmConversations.participantTwoId} = ${userId}
                AND ${dmConversations.participantOneId} = ${friendId})
            )`,
          ))
          .limit(1);
        if (!friendship) throw new Error("Groups can only include accepted friends");
      }
      const [created] = await transaction
        .insert(groupChats)
        .values({ name, creatorId: userId })
        .returning();
      await transaction.insert(groupChatMembers).values(
        [userId, ...friendIds].map((memberId) => ({
          groupChatId: created.id,
          userId: memberId,
        })),
      );
      return created;
    });
    const result = await this.getGroupChat(groupChat.id, userId);
    if (!result) throw new Error("Failed to load group chat");
    return result;
  }

  async addGroupChatMember(
    groupChatId: string,
    ownerId: string,
    memberId: string,
  ): Promise<GroupChatWithMembers | undefined> {
    if (memberId === ownerId) throw new Error("The group creator is already a member");
    const added = await db.transaction(async (transaction) => {
      const [groupChat] = await transaction
        .select({ id: groupChats.id })
        .from(groupChats)
        .where(and(
          eq(groupChats.id, groupChatId),
          eq(groupChats.creatorId, ownerId),
        ))
        .for("update");
      if (!groupChat) return false;

      const [member] = await transaction
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, memberId));
      if (!member) throw new Error("Member not found");

      const [bannedMember] = await transaction
        .select({ id: bannedUsers.id })
        .from(bannedUsers)
        .where(eq(bannedUsers.userId, memberId))
        .limit(1);
      if (bannedMember) throw new Error("Banned members cannot be added to group chats");

      const [friendship] = await transaction
        .select({ id: dmConversations.id })
        .from(dmConversations)
        .where(and(
          eq(dmConversations.status, "accepted"),
          sql`(
            (${dmConversations.participantOneId} = ${ownerId}
              AND ${dmConversations.participantTwoId} = ${memberId})
            OR (${dmConversations.participantTwoId} = ${ownerId}
              AND ${dmConversations.participantOneId} = ${memberId})
          )`,
        ))
        .limit(1);
      if (!friendship) throw new Error("Groups can only include accepted friends of the creator");

      const currentMembers = await transaction
        .select({ userId: groupChatMembers.userId })
        .from(groupChatMembers)
        .where(eq(groupChatMembers.groupChatId, groupChatId));
      if (currentMembers.some((current) => current.userId === memberId)) {
        throw new Error("Member is already in this group chat");
      }
      if (currentMembers.length >= 21) {
        throw new Error("Group chats can have at most 21 members");
      }

      await transaction.insert(groupChatMembers).values({ groupChatId, userId: memberId });
      await transaction
        .update(groupChats)
        .set({ updatedAt: new Date() })
        .where(eq(groupChats.id, groupChatId));
      return true;
    });
    return added ? this.getGroupChat(groupChatId, ownerId) : undefined;
  }

  async removeGroupChatMember(
    groupChatId: string,
    ownerId: string,
    memberId: string,
  ): Promise<GroupChatWithMembers | undefined> {
    if (memberId === ownerId) throw new Error("The group creator cannot be removed");
    const removed = await db.transaction(async (transaction) => {
      const [groupChat] = await transaction
        .select({ id: groupChats.id })
        .from(groupChats)
        .where(and(
          eq(groupChats.id, groupChatId),
          eq(groupChats.creatorId, ownerId),
        ))
        .for("update");
      if (!groupChat) return false;

      const deleted = await transaction
        .delete(groupChatMembers)
        .where(and(
          eq(groupChatMembers.groupChatId, groupChatId),
          eq(groupChatMembers.userId, memberId),
        ))
        .returning({ userId: groupChatMembers.userId });
      if (!deleted.length) throw new Error("Member is not in this group chat");

      await transaction
        .update(groupChats)
        .set({ updatedAt: new Date() })
        .where(eq(groupChats.id, groupChatId));
      return true;
    });
    return removed ? this.getGroupChat(groupChatId, ownerId) : undefined;
  }

  async updateGroupChatName(
    groupChatId: string,
    userId: string,
    name: string,
  ): Promise<GroupChatWithMembers | undefined> {
    const [updated] = await db
      .update(groupChats)
      .set({ name, updatedAt: new Date() })
      .where(and(
        eq(groupChats.id, groupChatId),
        eq(groupChats.creatorId, userId),
      ))
      .returning({ id: groupChats.id });
    return updated ? this.getGroupChat(updated.id, userId) : undefined;
  }

  async updateGroupChatProfileImage(
    groupChatId: string,
    userId: string,
    profileImageUrl: string,
  ): Promise<GroupChatWithMembers | undefined> {
    const [updated] = await db
      .update(groupChats)
      .set({ profileImageUrl, updatedAt: new Date() })
      .where(and(
        eq(groupChats.id, groupChatId),
        eq(groupChats.creatorId, userId),
      ))
      .returning({ id: groupChats.id });
    return updated ? this.getGroupChat(updated.id, userId) : undefined;
  }

  async deleteGroupChat(groupChatId: string, userId: string): Promise<boolean> {
    const deleted = await db
      .delete(groupChats)
      .where(and(
        eq(groupChats.id, groupChatId),
        eq(groupChats.creatorId, userId),
      ))
      .returning({ id: groupChats.id });
    return deleted.length > 0;
  }

  async getGroupChatMessages(
    groupChatId: string,
    userId: string,
  ): Promise<GroupChatMessageWithSender[]> {
    const rows = await db
      .select({ message: groupChatMessages, sender: users, nickname: friendNicknames.nickname })
      .from(groupChatMessages)
      .innerJoin(users, eq(users.id, groupChatMessages.senderId))
      .leftJoin(
        friendNicknames,
        and(
          eq(friendNicknames.friendId, users.id),
          eq(friendNicknames.ownerId, userId),
        ),
      )
      .where(eq(groupChatMessages.groupChatId, groupChatId))
      .orderBy(desc(groupChatMessages.createdAt), desc(groupChatMessages.id))
      .limit(100);
    return rows.reverse().map(({ message, sender, nickname }) => ({
      ...message,
      sender: {
        id: sender.id,
        username: sender.username,
        displayName: sender.displayName,
        profileImageUrl: sender.profileImageUrl,
        usernameColor: sender.usernameColor,
        nickname: nickname || null,
      },
    }));
  }

  async createGroupChatMessage(
    groupChatId: string,
    senderId: string,
    content: string,
  ): Promise<GroupChatMessageWithSender> {
    const [message] = await db
      .insert(groupChatMessages)
      .values({ groupChatId, senderId, content })
      .returning();
    await db.update(groupChats)
      .set({ updatedAt: new Date() })
      .where(eq(groupChats.id, groupChatId));
    const [sender] = await db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        profileImageUrl: users.profileImageUrl,
        usernameColor: users.usernameColor,
      })
      .from(users)
      .where(eq(users.id, senderId));
    return {
      ...message,
      sender: { ...sender, nickname: null },
    };
  }

  async getDmConversation(
    conversationId: string,
    userId: string,
    canViewRealNames = false,
  ): Promise<DmConversationWithPeer | undefined> {
    const [row] = await db
      .select({ conversation: dmConversations, peer: users })
      .from(dmConversations)
      .innerJoin(
        users,
        sql`${users.id} = CASE
          WHEN ${dmConversations.participantOneId} = ${userId}
          THEN ${dmConversations.participantTwoId}
          ELSE ${dmConversations.participantOneId}
        END`,
      )
      .where(
        and(
          eq(dmConversations.id, conversationId),
          sql`(${dmConversations.participantOneId} = ${userId}
            OR ${dmConversations.participantTwoId} = ${userId})`,
        ),
      );
    if (!row) return undefined;
    const nickname = await this.getFriendNickname(userId, row.peer.id);
    return {
      ...row.conversation,
      peer: {
        id: row.peer.id,
        username: row.peer.username,
        displayName: row.peer.displayName,
        firstName: canViewRealNames || row.peer.id === userId ? row.peer.firstName : null,
        profileImageUrl: row.peer.profileImageUrl,
        status: row.peer.status,
        customStatus: row.peer.customStatus,
        isOwner: row.peer.isOwner,
        usernameColor: row.peer.usernameColor,
        nickname,
      },
      isIncoming: row.conversation.requesterId !== userId,
    };
  }

  async createDmConversation(
    requesterId: string,
    peerId: string,
    canViewRealNames = false,
  ): Promise<DmConversationWithPeer> {
    const [participantOneId, participantTwoId] = [requesterId, peerId].sort();
    const [existing] = await db
      .select()
      .from(dmConversations)
      .where(
        and(
          eq(dmConversations.participantOneId, participantOneId),
          eq(dmConversations.participantTwoId, participantTwoId),
        ),
      );

    let conversation = existing;
    if (requesterId === peerId && conversation && conversation.status !== "accepted") {
      [conversation] = await db
        .update(dmConversations)
        .set({ requesterId, status: "accepted", updatedAt: new Date() })
        .where(eq(dmConversations.id, conversation.id))
        .returning();
    } else if (conversation?.status === "declined" || conversation?.status === "cancelled") {
      [conversation] = await db
        .update(dmConversations)
        .set({ requesterId, status: "pending", updatedAt: new Date() })
        .where(eq(dmConversations.id, conversation.id))
        .returning();
    } else if (!conversation) {
      const [created] = await db
        .insert(dmConversations)
        .values({
          participantOneId,
          participantTwoId,
          requesterId,
          ...(requesterId === peerId ? { status: "accepted" } : {}),
        })
        .onConflictDoNothing()
        .returning();
      conversation = created;
      if (!conversation) {
        [conversation] = await db
          .select()
          .from(dmConversations)
          .where(
            and(
              eq(dmConversations.participantOneId, participantOneId),
              eq(dmConversations.participantTwoId, participantTwoId),
            ),
          );
      }
    }

    if (!conversation) throw new Error("Failed to create direct message conversation");
    const result = await this.getDmConversation(conversation.id, requesterId, canViewRealNames);
    if (!result) throw new Error("Failed to load direct message conversation");
    return result;
  }

  async respondToDmRequest(
    conversationId: string,
    userId: string,
    accepted: boolean,
  ): Promise<DmConversation | undefined> {
    const [conversation] = await db
      .update(dmConversations)
      .set({ status: accepted ? "accepted" : "declined", updatedAt: new Date() })
      .where(
        and(
          eq(dmConversations.id, conversationId),
          sql`${dmConversations.requesterId} <> ${userId}`,
          eq(dmConversations.status, "pending"),
          sql`(${dmConversations.participantOneId} = ${userId}
            OR ${dmConversations.participantTwoId} = ${userId})`,
        ),
      )
      .returning();
    return conversation;
  }

  async cancelDmRequest(
    conversationId: string,
    userId: string,
  ): Promise<DmConversation | undefined> {
    const [conversation] = await db
      .update(dmConversations)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(dmConversations.id, conversationId),
          eq(dmConversations.requesterId, userId),
          eq(dmConversations.status, "pending"),
          sql`(${dmConversations.participantOneId} = ${userId}
            OR ${dmConversations.participantTwoId} = ${userId})`,
        ),
      )
      .returning();
    return conversation;
  }

  async getDmMessages(
    conversationId: string,
    pagination: MessagePagination,
    userId: string,
    canViewRealNames = false,
  ): Promise<MessagePage<DmMessageWithSender>> {
    const conditions = [eq(dmMessages.conversationId, conversationId)];
    if (pagination.beforeCreatedAt && pagination.beforeId) {
      const beforeDate = new Date(pagination.beforeCreatedAt);
      conditions.push(
        or(
          lt(dmMessages.createdAt, beforeDate),
          and(
            eq(dmMessages.createdAt, beforeDate),
            lt(dmMessages.id, pagination.beforeId),
          ),
        )!,
      );
    }
    const rows = await db
      .select({
        message: dmMessages,
        sender: users,
        nickname: friendNicknames.nickname,
      })
      .from(dmMessages)
      .innerJoin(users, eq(users.id, dmMessages.senderId))
      .leftJoin(
        friendNicknames,
        and(
          eq(friendNicknames.ownerId, userId),
          eq(friendNicknames.friendId, dmMessages.senderId),
        ),
      )
      .where(and(...conditions))
      .orderBy(desc(dmMessages.createdAt), desc(dmMessages.id))
      .limit(pagination.limit + 1);
    const hasMore = rows.length > pagination.limit;
    const pageRows = rows.slice(0, pagination.limit).reverse();
    const reactionsByMessage = await this.getDmMessageReactions(
      pageRows.map(({ message }) => message.id),
      userId,
    );
    return {
      messages: await Promise.all(pageRows.map(async ({ message, sender, nickname }) => ({
        ...await this.withDmReplyPreview(message, userId),
        sender: {
          id: sender.id,
          username: sender.username,
          displayName: sender.displayName,
          firstName: canViewRealNames || sender.id === userId ? sender.firstName : null,
          profileImageUrl: sender.profileImageUrl,
          usernameColor: sender.usernameColor,
          nickname: sender.id === userId ? null : nickname,
        },
        reactions: reactionsByMessage.get(message.id) || [],
      }))),
      hasMore,
    };
  }

  async getDmMessageInConversation(
    messageId: string,
    conversationId: string,
  ): Promise<DmMessage | undefined> {
    const [message] = await db
      .select()
      .from(dmMessages)
      .where(and(eq(dmMessages.id, messageId), eq(dmMessages.conversationId, conversationId)));
    return message;
  }

  private async withDmReplyPreview(
    message: DmMessage,
    viewerId: string,
  ): Promise<DmMessage & { reply?: MessageReplyPreview }> {
    if (!message.replyToId) return message;
    const [row] = await db
      .select({
        message: dmMessages,
        sender: users,
        nickname: friendNicknames.nickname,
      })
      .from(dmMessages)
      .innerJoin(users, eq(users.id, dmMessages.senderId))
      .leftJoin(
        friendNicknames,
        and(
          eq(friendNicknames.ownerId, viewerId),
          eq(friendNicknames.friendId, dmMessages.senderId),
        ),
      )
      .where(and(
        eq(dmMessages.id, message.replyToId),
        eq(dmMessages.conversationId, message.conversationId),
      ));
    if (!row) return message;
    const reply: MessageReplyPreview = {
      id: row.message.id,
      content: row.message.content,
      senderId: row.message.senderId,
      senderName: row.nickname || row.sender.displayName || row.sender.username || "Member",
    };
    return { ...message, reply };
  }

  async createDmMessage(
    conversationId: string,
    senderId: string,
    messageData: InsertDmMessage,
  ): Promise<DmMessageWithSender> {
    const [message] = await db
      .insert(dmMessages)
      .values({ conversationId, senderId, ...messageData })
      .returning();
    await db
      .update(dmConversations)
      .set({ updatedAt: new Date() })
      .where(eq(dmConversations.id, conversationId));
    const [sender] = await db
      .select()
      .from(users)
      .where(eq(users.id, senderId));
    return {
      ...await this.withDmReplyPreview(message, senderId),
      sender: {
        id: sender.id,
        username: sender.username,
        displayName: sender.displayName,
        firstName: sender.firstName,
        profileImageUrl: sender.profileImageUrl,
        usernameColor: sender.usernameColor,
        nickname: null,
      },
    };
  }

  async getDmMessageReactions(
    messageIds: string[],
    userId: string,
  ): Promise<Map<string, MessageReactionSummary[]>> {
    if (!messageIds.length) return new Map();
    const rows = await db
      .select({
        messageId: dmMessageReactions.messageId,
        emoji: dmMessageReactions.emoji,
        userId: dmMessageReactions.userId,
        username: users.username,
        displayName: users.displayName,
      })
      .from(dmMessageReactions)
      .innerJoin(users, eq(users.id, dmMessageReactions.userId))
      .where(inArray(dmMessageReactions.messageId, messageIds));
    const grouped = new Map<string, Array<{ emoji: string; userId: string; name: string }>>();
    for (const row of rows) {
      const current = grouped.get(row.messageId) || [];
      current.push({
        emoji: row.emoji,
        userId: row.userId,
        name: row.displayName || row.username || "Member",
      });
      grouped.set(row.messageId, current);
    }
    return new Map(
      Array.from(grouped, ([id, reactions]) => [id, summarizeReactions(reactions, userId)]),
    );
  }

  async toggleDmMessageReaction(
    conversationId: string,
    messageId: string,
    userId: string,
    emoji: string,
  ): Promise<{ added: boolean; reactions: MessageReactionSummary[] }> {
    let added = false;
    await db.transaction(async (transaction) => {
      const [message] = await transaction
        .select({ id: dmMessages.id })
        .from(dmMessages)
        .where(and(eq(dmMessages.id, messageId), eq(dmMessages.conversationId, conversationId)))
        .for("update");
      if (!message) throw new Error("Message not found");

      const [existing] = await transaction
        .select({ id: dmMessageReactions.id })
        .from(dmMessageReactions)
        .where(
          and(
            eq(dmMessageReactions.messageId, messageId),
            eq(dmMessageReactions.userId, userId),
            eq(dmMessageReactions.emoji, emoji),
          ),
        );
      if (existing) {
        await transaction.delete(dmMessageReactions).where(eq(dmMessageReactions.id, existing.id));
        return;
      }

      const [count] = await transaction
        .select({ count: sql<number>`count(*)::int` })
        .from(dmMessageReactions)
        .where(
          and(
            eq(dmMessageReactions.messageId, messageId),
            eq(dmMessageReactions.userId, userId),
          ),
        );
      if (count.count >= 10) throw new Error("You can add up to 10 reactions per message");
      await transaction.insert(dmMessageReactions).values({ messageId, userId, emoji });
      added = true;
    });
    const reactionsByMessage = await this.getDmMessageReactions([messageId], userId);
    return { added, reactions: reactionsByMessage.get(messageId) || [] };
  }

  async getTitanBotMessages(userId: string, limit = 100): Promise<TitanBotMessage[]> {
    const rows = await db
      .select()
      .from(titanBotMessages)
      .where(eq(titanBotMessages.userId, userId))
      .orderBy(desc(titanBotMessages.createdAt), desc(titanBotMessages.id))
      .limit(Math.min(Math.max(limit, 1), 100));
    return rows.reverse();
  }

  async createTitanBotMessage(
    userId: string,
    role: "user" | "assistant",
    content: string,
  ): Promise<TitanBotMessage> {
    const [message] = await db
      .insert(titanBotMessages)
      .values({ userId, role, content })
      .returning();
    return message;
  }
}

export const storage = new DatabaseStorage();