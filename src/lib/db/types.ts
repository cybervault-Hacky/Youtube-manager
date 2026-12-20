export type ProviderId = "openai" | "anthropic" | "google";

export interface NotificationPrefs {
  emailReplies: boolean;
  emailDigest: boolean;
  mentions: boolean;
  productUpdates: boolean;
}

/** Authenticated user + their profile row. */
export interface User {
  id: string;
  email: string;
  name: string;
  bio: string;
  timezone: string;
  avatarHue: number;
  notificationPrefs: NotificationPrefs;
  createdAt: string;
}

export interface Channel {
  id: string;
  userId: string;
  title: string;
  handle: string;
  youtubeId?: string | null;
  subscribers: number;
  /** Channel avatar from YouTube (i.ytimg.com/yt3.ggpht.com), null for manual entries. */
  thumbnailUrl?: string | null;
  /** True when the channel hides its subscriber count on YouTube. */
  subscribersHidden: boolean;
  source: "oauth" | "manual";
  status: "connected" | "pending";
  /** False = the engine never syncs or replies on this channel. */
  automationEnabled: boolean;
  /** Last successful comment sync (engine schedules re-syncs from here). */
  lastSyncedAt: string | null;
  connectedAt: string;
  avatarHue: number;
}

export interface EncryptedBlob {
  iv: string;
  tag: string;
  data: string;
}

export type AiKeyStatus = "untested" | "ok" | "error";

export interface AiKey {
  id: string;
  userId: string;
  provider: ProviderId;
  label: string;
  model: string;
  encrypted: EncryptedBlob;
  masked: string;
  /** Result of the server-side connection test (never key material). */
  status: AiKeyStatus;
  lastTestAt?: string | null;
  lastError?: string | null;
  createdAt: string;
  lastUsedAt?: string | null;
}

/** AI analysis labels for a comment (7 classes). */
export type CommentClassification =
  | "positive"
  | "question"
  | "suggestion"
  | "negative"
  | "spam"
  | "abusive"
  | "unclear";

export type CommentStatus = "new" | "replied" | "resolved" | "skipped";

/** Approval workflow for a generated reply. */
export type ReplyStatus = "draft" | "approved" | "rejected" | "published";

/** A reply that already exists on the YouTube comment thread (fetched, read-only). */
export interface ExistingReply {
  id: string;
  author: string;
  text: string;
  publishedAt: string;
  likes: number;
}

export interface CommentReply {
  text: string;
  provider: ProviderId | "manual";
  model: string;
  createdAt: string;
  status: ReplyStatus;
  /** engine = drafted by the automation engine, manual = created by a human. */
  source?: "manual" | "engine";
  /** YouTube comment id of OUR published reply — set once, never twice. */
  publishedReplyId?: string | null;
}

export interface CommentRecord {
  id: string;
  userId: string;
  channelId: string | null;
  author: string;
  authorHandle: string;
  avatarHue: number;
  text: string;
  videoTitle: string;
  likes: number;
  createdAt: string;
  status: CommentStatus;
  sentiment: "positive" | "neutral" | "negative" | "question";
  preview: boolean;
  youtubeCommentId?: string | null;
  /** YouTube video the comment belongs to (synced comments). */
  videoId?: string | null;
  /** When the comment was posted on YouTube (falls back to createdAt for display). */
  publishedAt?: string | null;
  classification?: CommentClassification | null;
  classifiedAt?: string | null;
  /** Replies already present on the thread, fetched from YouTube during sync. */
  existingReplies?: ExistingReply[];
  syncedAt?: string | null;
  /** AI generation attempts the engine has spent on this comment. */
  automationAttempts?: number;
  reply?: CommentReply;
}

export type ActivityType =
  | "account.register"
  | "account.login"
  | "account.update"
  | "account.delete"
  | "channel.connect"
  | "channel.add"
  | "channel.remove"
  | "ai_key.add"
  | "ai_key.update"
  | "ai_key.remove"
  | "ai_key.test"
  | "personality.update"
  | "personality.preview"
  | "automation.update"
  | "reply.generate"
  | "reply.regenerate"
  | "reply.edit"
  | "reply.approve"
  | "reply.reject"
  | "reply.publish"
  | "comment.resolve"
  | "comment.skip"
  | "comment.sync"
  | "comment.classify"
  | "comment.detected"
  | "api.error"
  | "automation.stop"
  | "automation.resume"
  | "automation.recover"
  | "oauth.connect";

export interface ActivityEvent {
  id: string;
  userId: string;
  type: ActivityType;
  title: string;
  detail?: string | null;
  /** Channel this event belongs to (null = account-wide / legacy rows). */
  channelId?: string | null;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: "welcome" | "info" | "success" | "warning";
  title: string;
  body: string;
  href?: string | null;
  read: boolean;
  createdAt: string;
}

/** One-tap starting points; every preset is fully editable afterwards. */
export type PersonalityPreset =
  | "friendly"
  | "funny"
  | "professional"
  | "casual"
  | "custom";

/** How long AI replies should be. */
export type ReplyLength = "short" | "medium" | "detailed";

export interface Personality {
  userId: string;
  /** null = account default; a channel id = override scoped to that channel. */
  channelId: string | null;
  preset: PersonalityPreset;
  warmth: number;
  humor: number;
  formality: number;
  language: string;
  emojiPolicy: "never" | "occasional" | "frequent";
  /** Mirror the comment's language instead of forcing `language`. */
  autoLanguage: boolean;
  /** Allow natural casual slang in replies. */
  casualSlang: boolean;
  /** Forbid canned/repeated phrasing across replies. */
  avoidRepetitive: boolean;
  replyLength: ReplyLength;
  signature: string;
  customInstructions: string;
  updatedAt: string;
}

/** Per-classification engine action: auto-publish (Mode 1), queue for
 * approval, or never touch the comment. */
export type CategoryAction = "auto" | "queue" | "skip";
export type CategoryRules = Record<CommentClassification, CategoryAction>;

export const CATEGORY_KEYS: CommentClassification[] = [
  "positive",
  "question",
  "suggestion",
  "negative",
  "spam",
  "abusive",
  "unclear",
];

export interface AutomationSettings {
  userId: string;
  autoReply: boolean;
  autoResolve: boolean;
  reviewBeforeSend: boolean;
  sentimentThreshold: number;
  maxRepliesPerDay: number;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  blockedWords: string[];
  keywords: string[];
  /** Master engine switch: background discovery + generation. */
  engineEnabled: boolean;
  /** Kill switch: the engine enqueues nothing and publishes nothing. */
  emergencyStop: boolean;
  /** What to do per classification once the AI has labelled a comment. */
  categoryRules: CategoryRules;
  /** Spam is never auto-published while true (drafts go to review). */
  reviewSpam: boolean;
  /** Abusive is never auto-published while true (drafts go to review). */
  reviewAbusive: boolean;
  /** Minimum seconds between engine-published replies (API pacing). */
  minDelaySeconds: number;
  /** Max AI generation attempts per comment before the engine gives up. */
  maxGenerationRetries: number;
  /** Minutes between automatic channel re-syncs. */
  syncIntervalMinutes: number;
  /** Preferred AI key for the engine (null = most recently created). */
  aiKeyId: string | null;
  /** When the engine last published a reply (drives the min-delay gap). */
  lastPublishAt: string | null;
  updatedAt: string;
}

export type JobType = "sync_channel" | "process_comment" | "publish_reply";
export type JobStatus = "pending" | "running" | "succeeded" | "failed";

export interface AutomationJob {
  id: string;
  userId: string;
  type: JobType;
  status: JobStatus;
  payload: Record<string, string>;
  dedupKey: string;
  runAfter: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Derived engine mode: off / Mode 2 approval queue / Mode 1 automatic. */
export type EngineMode = "off" | "approval" | "automatic";

export interface AutomationStatus {
  mode: EngineMode;
  engineEnabled: boolean;
  emergencyStop: boolean;
  queue: { pending: number; running: number; failed: number };
  /** Most recent engine failure — surfaced verbatim in the dashboard. */
  lastError: { type: JobType; message: string; at: string } | null;
  recentFailures: { type: JobType; message: string; at: string }[];
  lastTickAt: string | null;
  scheduler: { running: boolean; intervalMs: number; startedAt: string | null };
  /** Configuration problems worth acting on (missing key, no channel, ...). */
  warnings: string[];
}
