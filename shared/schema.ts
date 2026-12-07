import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  uniqueIndex,
  customType,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { isValidUsername } from "./username";
export { isValidUsername, USERNAME_PATTERN } from "./username";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

// Session storage table used by express-session.
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// User storage table.
export const users = pgTable(
  "users",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    email: varchar("email").unique(),
    firstName: varchar("first_name"),
    lastName: varchar("last_name"),
    displayName: varchar("display_name", { length: 40 }),
    profileImageUrl: varchar("profile_image_url"),
    customStatus: varchar("custom_status", { length: 80 }),
    doNotDisturb: boolean("do_not_disturb").notNull().default(false),
    themeColor: varchar("theme_color", { length: 7 }).notNull().default("#7c3aed"),
    usernameColor: varchar("username_color", { length: 7 }).notNull().default("#ffffff"),
    username: varchar("username").unique(),
    passwordHash: varchar("password_hash"),
    status: varchar("status").notNull().default("offline"),
    isAdmin: boolean("is_admin").notNull().default(false),
    isOwner: boolean("is_owner").notNull().default(false),
    allowAdminManagement: boolean("allow_admin_management").notNull().default(false),
    lastSeen: timestamp("last_seen").defaultNow(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [uniqueIndex("users_username_lower_unique").on(sql`lower(${table.username})`)],
);

export const servers = pgTable("servers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const customRoles = pgTable(
  "custom_roles",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 32 }).notNull(),
    color: varchar("color", { length: 7 }).notNull().default("#7c3aed"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("custom_roles_name_lower_unique").on(sql`lower(${table.name})`),
  ],
);

export const memberCustomRoles = pgTable(
  "member_custom_roles",
  {
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: varchar("role_id")
      .notNull()
      .references(() => customRoles.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("member_custom_roles_user_role_unique").on(table.userId, table.roleId),
    index("member_custom_roles_user_idx").on(table.userId),
    index("member_custom_roles_role_idx").on(table.roleId),
  ],
);

export const customRoleInputSchema = z.object({
  name: z.string().trim().min(1).max(32),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const memberCustomRolesInputSchema = z.object({
  roleIds: z.array(z.string().min(1)).max(50),
}).superRefine(({ roleIds }, context) => {
  if (new Set(roleIds).size !== roleIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["roleIds"],
      message: "A role cannot be assigned more than once",
    });
  }
});

export const siteAnnouncements = pgTable("site_announcements", {
  id: varchar("id").primaryKey(),
  revision: varchar("revision").notNull(),
  message: text("message").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ruleSuggestions = pgTable(
  "rule_suggestions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    suggestion: text("suggestion").notNull(),
    status: varchar("status").notNull().default("pending"),
    resolutionReason: text("resolution_reason"),
    approvedText: text("approved_text"),
    noticeDismissed: boolean("notice_dismissed").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => [
    index("rule_suggestions_user_created_idx").on(table.userId, table.createdAt),
    index("rule_suggestions_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const contributionSuggestions = pgTable(
  "contribution_suggestions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    suggestion: text("suggestion").notNull(),
    status: varchar("status").notNull().default("pending"),
    resolutionReason: text("resolution_reason"),
    noticeDismissed: boolean("notice_dismissed").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => [
    index("contribution_suggestions_user_created_idx").on(table.userId, table.createdAt),
    index("contribution_suggestions_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const publishedRules = pgTable(
  "published_rules",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    content: text("content").notNull(),
    sourceSuggestionId: varchar("source_suggestion_id")
      .references(() => ruleSuggestions.id, { onDelete: "set null" })
      .unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("published_rules_created_idx").on(table.createdAt)],
);

export const createRuleSuggestionSchema = z.object({
  suggestion: z.string().trim().min(10).max(2000),
});

export const ruleContentSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

export const reviewRuleSuggestionSchema = z.object({
  status: z.enum(["approved", "approved_edited", "denied"]),
  reason: z.string().trim().min(1).max(500),
  approvedText: z.string().trim().max(2000).optional(),
}).superRefine((value, context) => {
  if (value.status === "approved_edited" && !value.approvedText) {
    context.addIssue({
      code: "custom",
      path: ["approvedText"],
      message: "Edited rule text is required for approval with edits",
    });
  }
});

export const createContributionSuggestionSchema = z.object({
  suggestion: z.string().trim().min(10).max(2000),
});

export const reviewContributionSuggestionSchema = z.object({
  status: z.enum(["approved", "denied"]),
  reason: z.string().trim().min(1).max(500),
});

export const siteAnnouncementInputSchema = z.object({
  message: z.string().trim().min(1).max(500),
});

export const favoriteGifs = pgTable(
  "favorite_gifs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    url: varchar("url", { length: 2048 }).notNull(),
    previewUrl: varchar("preview_url", { length: 2048 }).notNull(),
    width: integer("width"),
    height: integer("height"),
    attachmentName: varchar("attachment_name", { length: 120 }),
    attachmentMimeType: varchar("attachment_mime_type", { length: 120 }),
    attachmentSize: integer("attachment_size"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("favorite_gifs_user_url_unique").on(table.userId, table.url),
    index("favorite_gifs_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const favoriteGifInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  url: z.string().trim().min(1).max(2048),
  previewUrl: z.string().trim().min(1).max(2048),
  width: z.number().int().positive().max(8192).nullable().optional(),
  height: z.number().int().positive().max(8192).nullable().optional(),
  attachmentName: z.string().trim().min(1).max(120).nullable().optional(),
  attachmentMimeType: z.string().trim().min(1).max(120).nullable().optional(),
  attachmentSize: z.number().int().positive().max(8 * 1024 * 1024).nullable().optional(),
});

export const channels = pgTable("channels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id")
    .notNull()
    .references(() => servers.id, { onDelete: "cascade" }),
  name: varchar("name").notNull(),
  description: text("description"),
  type: varchar("channel_type").$type<"text" | "voice">().notNull().default("text"),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const serverMessages = pgTable("server_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  channelId: varchar("channel_id")
    .notNull()
    .references(() => channels.id, { onDelete: "cascade" }),
  senderId: varchar("sender_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  replyToId: varchar("reply_to_id"),
  content: text("content").notNull(),
  pollData: jsonb("poll_data").$type<PollDefinition | null>(),
  mentionUserIds: jsonb("mention_user_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  attachmentUrl: varchar("attachment_url"),
  attachmentName: varchar("attachment_name"),
  attachmentMimeType: varchar("attachment_mime_type"),
  attachmentSize: integer("attachment_size"),
  createdAt: timestamp("created_at").defaultNow(),
  deletedAt: timestamp("deleted_at"),
  deletedBy: varchar("deleted_by").references(() => users.id, { onDelete: "set null" }),
}, (table) => [
  index("server_messages_channel_created_id_idx").on(
    table.channelId,
    table.createdAt,
    table.id,
  ),
]);

export const pollVotes = pgTable(
  "poll_votes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    messageId: varchar("message_id")
      .notNull()
      .references(() => serverMessages.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    optionIndex: integer("option_index").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("poll_votes_message_user_option_unique").on(
      table.messageId,
      table.userId,
      table.optionIndex,
    ),
    index("poll_votes_message_idx").on(table.messageId),
  ],
);

export const messageReactions = pgTable(
  "message_reactions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    messageId: varchar("message_id")
      .notNull()
      .references(() => serverMessages.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 32 }).notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("message_reactions_message_user_emoji_unique").on(
      table.messageId,
      table.userId,
      table.emoji,
    ),
    index("message_reactions_message_idx").on(table.messageId),
  ],
);

export const dmConversations = pgTable(
  "dm_conversations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    participantOneId: varchar("participant_one_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    participantTwoId: varchar("participant_two_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requesterId: varchar("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status").notNull().default("pending"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("dm_conversations_participants_unique").on(
      table.participantOneId,
      table.participantTwoId,
    ),
    index("dm_conversations_participant_one_idx").on(table.participantOneId),
    index("dm_conversations_participant_two_idx").on(table.participantTwoId),
  ],
);

export const dmMessages = pgTable(
  "dm_messages",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    conversationId: varchar("conversation_id")
      .notNull()
      .references(() => dmConversations.id, { onDelete: "cascade" }),
    senderId: varchar("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    replyToId: varchar("reply_to_id"),
    content: text("content").notNull(),
    attachmentUrl: varchar("attachment_url"),
    attachmentName: varchar("attachment_name"),
    attachmentMimeType: varchar("attachment_mime_type"),
    attachmentSize: integer("attachment_size"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("dm_messages_conversation_created_idx").on(table.conversationId, table.createdAt),
    index("dm_messages_conversation_created_id_idx").on(
      table.conversationId, table.createdAt, table.id,
    ),
  ],
);

export const dmMessageReactions = pgTable(
  "dm_message_reactions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    messageId: varchar("message_id")
      .notNull()
      .references(() => dmMessages.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 32 }).notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("dm_message_reactions_message_user_emoji_unique").on(
      table.messageId,
      table.userId,
      table.emoji,
    ),
    index("dm_message_reactions_message_idx").on(table.messageId),
  ],
);

export const titanBotMessages = pgTable(
  "titan_bot_messages",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role").$type<"user" | "assistant">().notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("titan_bot_messages_user_created_idx").on(table.userId, table.createdAt, table.id),
  ],
);

export const friendNicknames = pgTable(
  "friend_nicknames",
  {
    ownerId: varchar("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    friendId: varchar("friend_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    nickname: varchar("nickname", { length: 40 }).notNull(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("friend_nicknames_owner_friend_unique").on(table.ownerId, table.friendId),
    index("friend_nicknames_owner_idx").on(table.ownerId),
  ],
);

export const groupChats = pgTable("group_chats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 60 }).notNull(),
  profileImageUrl: varchar("profile_image_url"),
  creatorId: varchar("creator_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const groupChatMembers = pgTable(
  "group_chat_members",
  {
    groupChatId: varchar("group_chat_id")
      .notNull()
      .references(() => groupChats.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("group_chat_members_chat_user_unique").on(table.groupChatId, table.userId),
    index("group_chat_members_user_idx").on(table.userId),
  ],
);

export const groupChatMessages = pgTable(
  "group_chat_messages",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    groupChatId: varchar("group_chat_id")
      .notNull()
      .references(() => groupChats.id, { onDelete: "cascade" }),
    senderId: varchar("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("group_chat_messages_chat_created_idx").on(table.groupChatId, table.createdAt),
  ],
);

export const bannedUsers = pgTable("banned_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  bannedBy: varchar("banned_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const uploads = pgTable("uploads", {
  key: varchar("key").primaryKey(),
  mimeType: varchar("mime_type", { length: 120 }).notNull(),
  originalName: varchar("original_name", { length: 120 }).notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertChannelSchema = createInsertSchema(channels).pick({
  serverId: true,
  name: true,
  description: true,
  type: true,
});

export const insertServerMessageSchema = createInsertSchema(serverMessages)
  .pick({
    channelId: true,
    replyToId: true,
    content: true,
    mentionUserIds: true,
    attachmentUrl: true,
    attachmentName: true,
    attachmentMimeType: true,
    attachmentSize: true,
  })
  .extend({
    content: z
      .string()
      .trim()
      .max(2000)
      .default(""),
    replyToId: z.string().min(1).optional(),
    mentionUserIds: z.array(z.string().min(1)).max(20).default([]),
    attachmentUrl: z.string().regex(/^\/uploads\/[a-z]+\/[^/]+$/, "Invalid attachment").optional(),
    attachmentName: z.string().trim().min(1).max(120).optional(),
    attachmentMimeType: z.string().trim().min(1).max(120).optional(),
    attachmentSize: z.number().int().positive().max(8 * 1024 * 1024).optional(),
  })
  .superRefine((message, context) => {
    const hasText = message.content.replace(/[\s\u200B-\u200D\uFEFF]/g, "").length > 0;
    if (!hasText && !message.attachmentUrl) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["content"],
        message: "Message cannot be empty",
      });
    }
    if (message.attachmentUrl && (!message.attachmentName || !message.attachmentMimeType || !message.attachmentSize)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["attachmentUrl"],
        message: "Attachment details are incomplete",
      });
    }
  });

export const insertDmMessageSchema = z.object({
  content: z.string().trim().max(2000).default(""),
  replyToId: z.string().min(1).optional(),
  attachmentUrl: z.string().regex(/^\/uploads\/[a-z]+\/[^/]+$/, "Invalid attachment").optional(),
  attachmentName: z.string().trim().min(1).max(120).optional(),
  attachmentMimeType: z.string().trim().min(1).max(120).optional(),
  attachmentSize: z.number().int().positive().max(8 * 1024 * 1024).optional(),
}).superRefine((message, context) => {
  const hasText = message.content.replace(/[\s\u200B-\u200D\uFEFF]/g, "").length > 0;
  if (!hasText && !message.attachmentUrl) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["content"],
      message: "Message cannot be empty",
    });
  }
  if (message.attachmentUrl && (!message.attachmentName || !message.attachmentMimeType || !message.attachmentSize)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["attachmentUrl"],
      message: "Attachment details are incomplete",
    });
  }
});
export type InsertDmMessage = z.infer<typeof insertDmMessageSchema>;

export const sendTitanBotMessageSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

export const toggleMessageReactionSchema = z.object({
  emoji: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .refine((emoji) => {
      const graphemes = Array.from(
        new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(emoji),
      );
      return (
        graphemes.length === 1 &&
        new RegExp("[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20e3]", "u").test(emoji)
      );
    }, "Choose one emoji"),
});

export const createDmConversationSchema = z.object({
  recipientId: z.string().min(1),
});

export const respondToDmRequestSchema = z.object({
  accepted: z.boolean(),
});

export const updateFriendNicknameSchema = z.object({
  nickname: z.string().trim().max(40),
});

export const createGroupChatSchema = z.object({
  name: z.string().trim().min(1).max(60),
  memberIds: z.array(z.string().min(1)).min(2).max(20),
}).superRefine(({ memberIds }, context) => {
  if (new Set(memberIds).size !== memberIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Group members must be unique",
      path: ["memberIds"],
    });
  }
});

export const updateGroupChatSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

export const updateGroupChatMemberSchema = z.object({
  memberId: z.string().min(1),
});

export const insertGroupChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

export const updateUsernameSchema = z.object({
  username: z.string().trim().refine(isValidUsername, "Use 3-20 letters or numbers from any language, or underscores."),
});

export const updateCustomStatusSchema = z.object({
  customStatus: z.string().trim().max(80),
});

export const updateDisplayNameSchema = z.object({
  displayName: z.string().trim().max(40),
});

export const updateDoNotDisturbSchema = z.object({
  enabled: z.boolean(),
});

export const updateAppearanceSchema = z.object({
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  usernameColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const updateChannelSchema = z.object({
  name: z.string().trim().min(1).max(40).regex(/^[a-zA-Z0-9][a-zA-Z0-9-_ ]*$/),
  description: z.string().trim().max(120).optional(),
});

export const createChannelSchema = updateChannelSchema.extend({
  type: z.enum(["text", "voice"]).default("text"),
});

export const updateAdminSchema = z.object({
  isAdmin: z.boolean(),
});

export const updateOwnerSchema = z.object({
  isOwner: z.boolean(),
});

export const resetMemberPasswordSchema = z.object({
  password: z.string().min(8).max(128),
});

export const banUserSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

const pisdEmailSchema = z.string().trim().email().refine(
  (email) => /^(?:[^@.]+(?:\.[^@.]+)*\.\d+@mypisd\.net|[^@]+@pisd\.edu)$/i.test(email),
  "Use a PISD email ending in .<number>@mypisd.net or @pisd.edu",
).transform((email) => email.toLowerCase());

export const localSignupSchema = z.object({
  username: z.string().trim().refine(isValidUsername, "Use 3-20 letters or numbers from any language, or underscores."),
  email: pisdEmailSchema,
  password: z.string().min(8).max(128),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
});

export const updateEmailSchema = z.object({
  email: pisdEmailSchema,
});

export const updateRealNameSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
});

export const localLoginSchema = z.object({
  username: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
});

export const createPollSchema = z.object({
  question: z.string().trim().min(1).max(200),
  options: z.array(z.string().trim().min(1).max(80)).min(2).max(10),
  allowMultiple: z.boolean(),
}).superRefine(({ options }, context) => {
  const uniqueOptions = new Set(options.map((option) => option.toLowerCase()));
  if (uniqueOptions.size !== options.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Poll options must be unique",
      path: ["options"],
    });
  }
});

export const voteOnPollSchema = z.object({
  optionIndexes: z.array(z.number().int().min(0)).min(1).max(10),
}).superRefine(({ optionIndexes }, context) => {
  if (new Set(optionIndexes).size !== optionIndexes.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Poll options cannot be selected more than once",
      path: ["optionIndexes"],
    });
  }
});

export const messagePaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(30),
  beforeCreatedAt: z.string().datetime().optional(),
  beforeId: z.string().min(1).max(100).optional(),
}).superRefine(({ beforeCreatedAt, beforeId }, context) => {
  if (Boolean(beforeCreatedAt) !== Boolean(beforeId)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Both cursor fields must be provided together",
    });
  }
});

export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;
export type Server = typeof servers.$inferSelect;
export type CustomRole = typeof customRoles.$inferSelect;
export type SiteAnnouncement = typeof siteAnnouncements.$inferSelect;
export type RuleSuggestion = typeof ruleSuggestions.$inferSelect;
export type ContributionSuggestion = typeof contributionSuggestions.$inferSelect;
export type PublishedRule = typeof publishedRules.$inferSelect;
export type FavoriteGif = typeof favoriteGifs.$inferSelect;
export type FavoriteGifInput = z.infer<typeof favoriteGifInputSchema>;
export type Channel = typeof channels.$inferSelect;
export type InsertChannel = z.infer<typeof insertChannelSchema>;
export type ServerMessage = typeof serverMessages.$inferSelect;
export type InsertServerMessage = z.infer<typeof insertServerMessageSchema>;
export type MessageReplyPreview = {
  id: string;
  content: string;
  senderId: string;
  senderName: string;
};
export type ServerMessageWithRelations = ServerMessage & {
  isArchived?: boolean;
  reply?: MessageReplyPreview;
  pollResults?: PollResults;
  reactions?: MessageReactionSummary[];
};
export type PollDefinition = {
  question: string;
  options: string[];
  allowMultiple: boolean;
};
export type PollResults = {
  counts: number[];
  totalVoters: number;
  userOptionIndexes: number[];
  votersByOption?: PollVoter[][];
};
export type PollVoter = {
  userId: string;
  name: string;
};
export type MessagePage<T> = {
  messages: T[];
  hasMore: boolean;
};
export type MessageReactionSummary = {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  users?: MessageReactionUser[];
};
export type MessageReactionUser = {
  userId: string;
  name: string;
};
export type MessageReactionEvent = {
  messageId: string;
  emoji: string;
  count: number;
  userId: string;
  added: boolean;
  reactionDetails?: Array<{
    emoji: string;
    count: number;
    users: MessageReactionUser[];
  }>;
};
export type StaffAuditLog = {
  id: string;
  timestamp: string;
  action:
    | "message_deleted"
    | "reaction_added"
    | "reaction_removed"
    | "channel_created"
    | "channel_updated"
    | "channel_deleted"
    | "admin_permission_changed"
    | "owner_permission_changed"
    | "member_renamed"
    | "member_password_reset"
    | "member_banned"
    | "member_unbanned"
    | "poll_created"
    | "admin_message_posted"
    | "group_created"
    | "group_member_added"
    | "group_member_removed"
    | "group_updated"
    | "group_avatar_updated"
    | "group_deleted"
    | "site_announcement_published"
    | "site_announcement_cleared";
  actorName: string;
  actorId?: string;
  summary?: string;
  details?: string;
  targetId?: string;
  targetName?: string;
  channelId?: string;
  channelName?: string;
  messageId?: string;
  messageSenderName?: string;
  deletedSenderName?: string;
  deletedContent?: string;
  emoji?: string;
};
export type MessagePagination = z.infer<typeof messagePaginationSchema>;
export type DmConversation = typeof dmConversations.$inferSelect;
export type DmMessage = typeof dmMessages.$inferSelect;
export type TitanBotMessage = typeof titanBotMessages.$inferSelect;
export type DmConversationWithPeer = DmConversation & {
  peer: Pick<User, "id" | "username" | "displayName" | "firstName" | "profileImageUrl" | "status" | "customStatus" | "isOwner" | "usernameColor"> & {
    nickname?: string | null;
  };
  isIncoming: boolean;
};
export type DmMessageWithSender = DmMessage & {
  sender: Pick<User, "id" | "username" | "displayName" | "firstName" | "profileImageUrl" | "usernameColor"> & {
    nickname?: string | null;
  };
  reply?: MessageReplyPreview;
  reactions?: MessageReactionSummary[];
};
export type GroupChat = typeof groupChats.$inferSelect;
export type GroupChatMember = Pick<User, "id" | "username" | "displayName" | "profileImageUrl" | "usernameColor"> & {
  nickname: string | null;
};
export type GroupChatWithMembers = GroupChat & { members: GroupChatMember[] };
export type GroupChatMessage = typeof groupChatMessages.$inferSelect;
export type GroupChatMessageWithSender = GroupChatMessage & {
  sender: Pick<User, "id" | "username" | "displayName" | "profileImageUrl" | "usernameColor"> & {
    nickname: string | null;
  };
};
export type CreateGroupChat = z.infer<typeof createGroupChatSchema>;
export type InsertGroupChatMessage = z.infer<typeof insertGroupChatMessageSchema>;
export type BannedUser = typeof bannedUsers.$inferSelect;
