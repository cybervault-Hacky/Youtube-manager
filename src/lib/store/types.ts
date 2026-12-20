export type ProviderId = "openai" | "anthropic" | "google";

export interface NotificationPrefs {
  emailReplies: boolean;
  emailDigest: boolean;
  mentions: boolean;
  productUpdates: boolean;
}

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  timezone: string;
  bio: string;
  createdAt: string;
  notificationPrefs: NotificationPrefs;
}

export interface Session {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface Channel {
  id: string;
  userId: string;
  title: string;
  handle: string;
  youtubeId?: string;
  subscribers: number;
  source: "oauth" | "manual";
  status: "connected" | "pending";
  connectedAt: string;
  avatarHue: number;
  accessTokenEnc?: EncryptedBlob;
  refreshTokenEnc?: EncryptedBlob;
}

export interface EncryptedBlob {
  iv: string;
  tag: string;
  data: string;
}

export interface AiKey {
  id: string;
  userId: string;
  provider: ProviderId;
  label: string;
  model: string;
  encrypted: EncryptedBlob;
  masked: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface CommentReply {
  text: string;
  provider: ProviderId;
  model: string;
  createdAt: string;
  draft?: boolean;
}

export interface CommentRecord {
  id: string;
  userId: string;
  channelId: string;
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
  youtubeCommentId?: string;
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
  | "ai_key.remove"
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
  detail?: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: "welcome" | "info" | "success" | "warning";
  title: string;
  body: string;
  href?: string;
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

export interface DbShape {
  version: number;
  users: User[];
  sessions: Session[];
  channels: Channel[];
  aiKeys: AiKey[];
  comments: CommentRecord[];
  activity: ActivityEvent[];
  notifications: AppNotification[];
  personalities: Record<string, Personality>;
  automations: Record<string, AutomationSettings>;
}
