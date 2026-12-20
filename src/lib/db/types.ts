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

export interface CommentReply {
  text: string;
  provider: ProviderId | "manual";
  model: string;
  createdAt: string;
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
  status: "new" | "replied" | "resolved";
  sentiment: "positive" | "neutral" | "negative" | "question";
  preview: boolean;
  youtubeCommentId?: string | null;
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
  | "automation.update"
  | "reply.generate"
  | "comment.resolve"
  | "oauth.connect";

export interface ActivityEvent {
  id: string;
  userId: string;
  type: ActivityType;
  title: string;
  detail?: string | null;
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

export interface Personality {
  userId: string;
  warmth: number;
  humor: number;
  formality: number;
  language: string;
  emojiPolicy: "never" | "occasional" | "frequent";
  signature: string;
  customInstructions: string;
  updatedAt: string;
}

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
  updatedAt: string;
}
