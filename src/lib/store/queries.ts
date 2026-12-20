import { defaultAutomation, defaultPersonality, readDb, updateDb } from "./db";
import { buildPreviewComments } from "@/lib/preview";
import { uid } from "@/lib/utils";
import type {
  ActivityEvent,
  AiKey,
  AppNotification,
  AutomationSettings,
  Channel,
  CommentRecord,
  Personality,
  User,
} from "./types";

/* ── Users ────────────────────────────────────────────────────────────────── */

export function findUserByEmail(email: string): User | undefined {
  return readDb().users.find((u) => u.email.toLowerCase() === email.toLowerCase().trim());
}

export function findUserById(id: string): User | undefined {
  return readDb().users.find((u) => u.id === id);
}

export async function createUser(input: {
  name: string;
  email: string;
  passwordHash: string;
}): Promise<User> {
  const user: User = {
    id: uid("usr"),
    email: input.email.trim().toLowerCase(),
    name: input.name.trim(),
    passwordHash: input.passwordHash,
    timezone: "UTC",
    bio: "",
    createdAt: new Date().toISOString(),
    notificationPrefs: {
      emailReplies: true,
      emailDigest: true,
      mentions: true,
      productUpdates: false,
    },
  };
  await updateDb((db) => {
    db.users.push(user);
  });
  return user;
}

/* ── Channels ─────────────────────────────────────────────────────────────── */

export function listChannels(userId: string): Channel[] {
  return readDb()
    .channels.filter((c) => c.userId === userId)
    .sort((a, b) => b.connectedAt.localeCompare(a.connectedAt));
}

export function findChannel(userId: string, channelId: string): Channel | undefined {
  return readDb().channels.find((c) => c.userId === userId && c.id === channelId);
}

export async function createChannel(
  input: Omit<Channel, "id" | "connectedAt" | "avatarHue"> & { avatarHue?: number }
): Promise<Channel> {
  const channel: Channel = {
    ...input,
    id: uid("chn"),
    connectedAt: new Date().toISOString(),
    avatarHue: input.avatarHue ?? Math.floor(Math.random() * 360),
  };
  await updateDb((db) => {
    db.channels.push(channel);
  });
  await ensurePreviewComments(input.userId, channel.id);
  return channel;
}

export async function upsertOAuthChannel(input: {
  userId: string;
  youtubeId: string;
  title: string;
  handle: string;
  subscribers: number;
  accessToken?: string;
  refreshToken?: string;
}): Promise<Channel> {
  let result!: Channel;
  await updateDb((db) => {
    const existing = db.channels.find(
      (c) => c.userId === input.userId && c.youtubeId === input.youtubeId
    );
    if (existing) {
      existing.title = input.title;
      existing.handle = input.handle;
      existing.subscribers = input.subscribers;
      existing.status = "connected";
      existing.source = "oauth";
      result = existing;
    } else {
      const channel: Channel = {
        id: uid("chn"),
        userId: input.userId,
        title: input.title,
        handle: input.handle,
        youtubeId: input.youtubeId,
        subscribers: input.subscribers,
        source: "oauth",
        status: "connected",
        connectedAt: new Date().toISOString(),
        avatarHue: Math.floor(Math.random() * 360),
      };
      db.channels.push(channel);
      result = channel;
    }
  });
  await ensurePreviewComments(input.userId, result.id);
  return result;
}

export async function deleteChannel(userId: string, channelId: string): Promise<boolean> {
  let removed = false;
  await updateDb((db) => {
    const before = db.channels.length;
    db.channels = db.channels.filter((c) => !(c.id === channelId && c.userId === userId));
    removed = db.channels.length < before;
    if (removed) {
      db.comments = db.comments.filter((c) => !(c.channelId === channelId && c.userId === userId));
    }
  });
  return removed;
}

/* ── Comments ─────────────────────────────────────────────────────────────── */

export async function ensurePreviewComments(userId: string, channelId: string): Promise<void> {
  const db = readDb();
  const hasSeed = db.comments.some(
    (c) => c.userId === userId && c.preview && c.channelId === channelId
  );
  if (hasSeed) return;
  const seeds = buildPreviewComments(userId, channelId);
  await updateDb((d) => {
    const exists = d.comments.some(
      (c) => c.userId === userId && c.preview && c.channelId === channelId
    );
    if (!exists) d.comments.push(...seeds);
  });
}

export function listComments(
  userId: string,
  filter: { status?: string; q?: string; channelId?: string } = {}
): CommentRecord[] {
  let comments = readDb().comments.filter((c) => c.userId === userId);
  if (filter.status && filter.status !== "all")
    comments = comments.filter((c) => c.status === filter.status);
  if (filter.channelId) comments = comments.filter((c) => c.channelId === filter.channelId);
  if (filter.q) {
    const q = filter.q.toLowerCase();
    comments = comments.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        c.author.toLowerCase().includes(q) ||
        c.videoTitle.toLowerCase().includes(q)
    );
  }
  return comments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function findComment(userId: string, commentId: string): CommentRecord | undefined {
  return readDb().comments.find((c) => c.userId === userId && c.id === commentId);
}

export async function updateComment(
  userId: string,
  commentId: string,
  patch: Partial<CommentRecord>
): Promise<CommentRecord | undefined> {
  let updated: CommentRecord | undefined;
  await updateDb((db) => {
    const comment = db.comments.find((c) => c.userId === userId && c.id === commentId);
    if (comment) {
      Object.assign(comment, patch);
      updated = comment;
    }
  });
  return updated;
}

/* ── AI keys ──────────────────────────────────────────────────────────────── */

export function listAiKeys(userId: string): AiKey[] {
  return readDb()
    .aiKeys.filter((k) => k.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addAiKey(key: AiKey): Promise<void> {
  await updateDb((db) => {
    db.aiKeys.push(key);
  });
}

export async function removeAiKey(userId: string, keyId: string): Promise<boolean> {
  let removed = false;
  await updateDb((db) => {
    const before = db.aiKeys.length;
    db.aiKeys = db.aiKeys.filter((k) => !(k.id === keyId && k.userId === userId));
    removed = db.aiKeys.length < before;
  });
  return removed;
}

export async function touchAiKey(keyId: string): Promise<void> {
  await updateDb((db) => {
    const key = db.aiKeys.find((k) => k.id === keyId);
    if (key) key.lastUsedAt = new Date().toISOString();
  });
}

/* ── Personality & automation ─────────────────────────────────────────────── */

export function getPersonality(userId: string): Personality {
  return readDb().personalities[userId] ?? defaultPersonality(userId);
}

export async function savePersonality(p: Personality): Promise<void> {
  await updateDb((db) => {
    db.personalities[p.userId] = { ...p, updatedAt: new Date().toISOString() };
  });
}

export function getAutomation(userId: string): AutomationSettings {
  return readDb().automations[userId] ?? defaultAutomation(userId);
}

export async function saveAutomation(a: AutomationSettings): Promise<void> {
  await updateDb((db) => {
    db.automations[a.userId] = { ...a, updatedAt: new Date().toISOString() };
  });
}

/* ── Activity & notifications ─────────────────────────────────────────────── */

export function listActivity(userId: string, limit = 100): ActivityEvent[] {
  return readDb()
    .activity.filter((a) => a.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export function listNotifications(userId: string): AppNotification[] {
  return readDb()
    .notifications.filter((n) => n.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function unreadCount(userId: string): number {
  return readDb().notifications.filter((n) => n.userId === userId && !n.read).length;
}

export async function markNotificationsRead(
  userId: string,
  ids?: string[]
): Promise<number> {
  let count = 0;
  await updateDb((db) => {
    for (const n of db.notifications) {
      if (n.userId !== userId || n.read) continue;
      if (!ids || ids.includes(n.id)) {
        n.read = true;
        count++;
      }
    }
  });
  return count;
}

/* ── Account ──────────────────────────────────────────────────────────────── */

export async function updateUser(
  userId: string,
  patch: Partial<Pick<User, "name" | "email" | "timezone" | "bio" | "passwordHash" | "notificationPrefs">>
): Promise<User | undefined> {
  let updated: User | undefined;
  await updateDb((db) => {
    const user = db.users.find((u) => u.id === userId);
    if (user) {
      Object.assign(user, patch);
      updated = user;
    }
  });
  return updated;
}

export async function deleteAccount(userId: string): Promise<void> {
  await updateDb((db) => {
    db.users = db.users.filter((u) => u.id !== userId);
    db.sessions = db.sessions.filter((s) => s.userId !== userId);
    db.channels = db.channels.filter((c) => c.userId !== userId);
    db.aiKeys = db.aiKeys.filter((k) => k.userId !== userId);
    db.comments = db.comments.filter((c) => c.userId !== userId);
    db.activity = db.activity.filter((a) => a.userId !== userId);
    db.notifications = db.notifications.filter((n) => n.userId !== userId);
    delete db.personalities[userId];
    delete db.automations[userId];
  });
}
