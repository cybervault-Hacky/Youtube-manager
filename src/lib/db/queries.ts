import "server-only";
import { createClient } from "@/lib/supabase/server";
import { buildPreviewComments } from "@/lib/preview";
import { decrypt, encrypt } from "@/lib/crypto";
import { defaultAutomation, defaultPersonality } from "@/lib/db/defaults";
import type {
  ActivityEvent,
  ActivityType,
  AiKey,
  AppNotification,
  AutomationSettings,
  Channel,
  CommentClassification,
  CommentRecord,
  CommentReply,
  CommentStatus,
  EncryptedBlob,
  ExistingReply,
  Personality,
  ProviderId,
  ReplyStatus,
  User,
} from "@/lib/db/types";

/**
 * Data access layer — Supabase (Postgres) backed.
 *
 * Every function is server-only, takes an explicit userId, scopes the query to
 * that user (`.eq('user_id', …)`) AND runs under the caller's JWT so Row
 * Level Security enforces isolation a second time at the database.
 */

async function db() {
  const supabase = await createClient();
  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
    );
  }
  return supabase;
}

function mapError(error: { message: string; code?: string } | null): Error {
  return new Error(error?.message ?? "Database error");
}

/* ── Row shapes (snake_case from PostgREST) ─────────────────────────────── */

interface ProfileRow {
  id: string;
  email: string;
  name: string;
  bio: string;
  timezone: string;
  avatar_hue: number;
  notification_prefs: User["notificationPrefs"];
  created_at: string;
}

interface ChannelRow {
  id: string;
  user_id: string;
  title: string;
  handle: string;
  youtube_id: string | null;
  subscribers: number;
  thumbnail_url: string | null;
  subscribers_hidden: boolean;
  source: "oauth" | "manual";
  status: "connected" | "pending";
  avatar_hue: number;
  connected_at: string;
}

interface CommentRow {
  id: string;
  user_id: string;
  channel_id: string | null;
  author: string;
  author_handle: string;
  avatar_hue: number;
  text: string;
  video_title: string;
  likes: number;
  status: CommentRecord["status"];
  sentiment: CommentRecord["sentiment"];
  preview: boolean;
  youtube_comment_id: string | null;
  created_at: string;
  video_id: string | null;
  author_channel_id: string | null;
  published_at: string | null;
  classification: CommentClassification | null;
  classified_at: string | null;
  existing_replies: ExistingReply[];
  synced_at: string | null;
}

interface ReplyRow {
  id: string;
  user_id: string;
  comment_id: string;
  provider: ProviderId | "manual";
  model: string;
  text: string;
  status: ReplyStatus;
  published_reply_id: string | null;
  sent: boolean;
  created_at: string;
  updated_at: string;
}

interface AiKeyRow {
  id: string;
  user_id: string;
  provider: ProviderId;
  label: string;
  model: string;
  credential_enc: EncryptedBlob;
  masked: string;
  status: "untested" | "ok" | "error";
  last_test_at: string | null;
  last_error: string | null;
  created_at: string;
  last_used_at: string | null;
}

interface PersonalityRow {
  user_id: string;
  warmth: number;
  humor: number;
  formality: number;
  language: string;
  emoji_policy: Personality["emojiPolicy"];
  signature: string;
  custom_instructions: string;
  updated_at: string;
}

interface AutomationRow {
  user_id: string;
  auto_reply: boolean;
  auto_resolve: boolean;
  review_before_send: boolean;
  sentiment_threshold: number;
  max_replies_per_day: number;
  quiet_hours_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
  blocked_words: string[];
  keywords: string[];
  updated_at: string;
}

interface ActivityRow {
  id: string;
  user_id: string;
  type: ActivityType;
  title: string;
  detail: string | null;
  created_at: string;
}

interface NotificationRow {
  id: string;
  user_id: string;
  type: AppNotification["type"];
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  created_at: string;
}

/* ── Profiles ───────────────────────────────────────────────────────────── */

const DEFAULT_PREFS = {
  emailReplies: true,
  emailDigest: true,
  mentions: true,
  productUpdates: false,
};

function mapProfile(row: ProfileRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    bio: row.bio,
    timezone: row.timezone,
    avatarHue: row.avatar_hue,
    notificationPrefs: { ...DEFAULT_PREFS, ...(row.notification_prefs ?? {}) },
    createdAt: row.created_at,
  };
}

export async function getProfile(userId: string): Promise<User | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapProfile(data as ProfileRow) : null;
}

/** Fallback profile creation when the DB trigger has not run (defensive). */
export async function ensureProfile(input: {
  id: string;
  email: string;
  name?: string;
}): Promise<User | null> {
  const existing = await getProfile(input.id);
  if (existing) {
    if (input.name && !existing.name) {
      const supabase = await db();
      await supabase.from("profiles").update({ name: input.name }).eq("id", input.id);
      return getProfile(input.id);
    }
    return existing;
  }
  const supabase = await db();
  const { error } = await supabase.from("profiles").insert({
    id: input.id,
    email: input.email,
    name: input.name ?? "",
  });
  if (error && error.code !== "23505") throw mapError(error);
  return getProfile(input.id);
}

export async function updateProfile(
  userId: string,
  patch: Partial<{
    name: string;
    email: string;
    bio: string;
    timezone: string;
    notificationPrefs: User["notificationPrefs"];
  }>
): Promise<User | null> {
  const supabase = await db();
  const row: Record<string, unknown> = {};
  if (patch.name !== undefined) row.name = patch.name;
  if (patch.email !== undefined) row.email = patch.email;
  if (patch.bio !== undefined) row.bio = patch.bio;
  if (patch.timezone !== undefined) row.timezone = patch.timezone;
  if (patch.notificationPrefs !== undefined)
    row.notification_prefs = patch.notificationPrefs;
  if (Object.keys(row).length > 0) {
    const { error } = await supabase.from("profiles").update(row).eq("id", userId);
    if (error) throw mapError(error);
  }
  return getProfile(userId);
}

/* ── Channels ───────────────────────────────────────────────────────────── */

function mapChannel(row: ChannelRow): Channel {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    handle: row.handle,
    youtubeId: row.youtube_id,
    subscribers: row.subscribers,
    thumbnailUrl: row.thumbnail_url,
    subscribersHidden: row.subscribers_hidden ?? false,
    source: row.source,
    status: row.status,
    connectedAt: row.connected_at,
    avatarHue: row.avatar_hue,
  };
}

export async function listChannels(userId: string): Promise<Channel[]> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("youtube_channels")
    .select("*")
    .eq("user_id", userId)
    .order("connected_at", { ascending: false });
  if (error) throw mapError(error);
  return ((data ?? []) as ChannelRow[]).map(mapChannel);
}

export async function findChannel(
  userId: string,
  channelId: string
): Promise<Channel | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("youtube_channels")
    .select("*")
    .eq("user_id", userId)
    .eq("id", channelId)
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapChannel(data as ChannelRow) : null;
}

export async function createChannel(input: {
  userId: string;
  title: string;
  handle: string;
  subscribers: number;
  source: "oauth" | "manual";
  status: "connected" | "pending";
  youtubeId?: string | null;
  thumbnailUrl?: string | null;
  subscribersHidden?: boolean;
}): Promise<Channel | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("youtube_channels")
    .insert({
      user_id: input.userId,
      title: input.title,
      handle: input.handle,
      youtube_id: input.youtubeId ?? null,
      subscribers: input.subscribers,
      thumbnail_url: input.thumbnailUrl ?? null,
      subscribers_hidden: input.subscribersHidden ?? false,
      source: input.source,
      status: input.status,
      avatar_hue: Math.floor(Math.random() * 360),
    })
    .select("*")
    .maybeSingle();
  if (error) throw mapError(error);
  const channel = data ? mapChannel(data as ChannelRow) : null;
  if (channel) await ensurePreviewComments(input.userId, channel.id);
  return channel;
}

export async function upsertOAuthChannel(input: {
  userId: string;
  youtubeId: string;
  title: string;
  handle: string;
  subscribers: number;
  thumbnailUrl?: string | null;
  subscribersHidden?: boolean;
}): Promise<Channel | null> {
  const supabase = await db();
  const { data: existing, error: findError } = await supabase
    .from("youtube_channels")
    .select("*")
    .eq("user_id", input.userId)
    .eq("youtube_id", input.youtubeId)
    .maybeSingle();
  if (findError) throw mapError(findError);

  if (existing) {
    const { data, error } = await supabase
      .from("youtube_channels")
      .update({
        title: input.title,
        handle: input.handle,
        subscribers: input.subscribers,
        thumbnail_url: input.thumbnailUrl ?? null,
        subscribers_hidden: input.subscribersHidden ?? false,
        status: "connected",
        source: "oauth",
      })
      .eq("user_id", input.userId)
      .eq("id", (existing as ChannelRow).id)
      .select("*")
      .maybeSingle();
    if (error) throw mapError(error);
    const channel = data ? mapChannel(data as ChannelRow) : null;
    if (channel) await ensurePreviewComments(input.userId, channel.id);
    return channel;
  }

  return createChannel({
    userId: input.userId,
    title: input.title,
    handle: input.handle,
    subscribers: input.subscribers,
    source: "oauth",
    status: "connected",
    youtubeId: input.youtubeId,
    thumbnailUrl: input.thumbnailUrl,
    subscribersHidden: input.subscribersHidden,
  });
}

export async function deleteChannel(userId: string, channelId: string): Promise<boolean> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("youtube_channels")
    .delete()
    .eq("user_id", userId)
    .eq("id", channelId)
    .select("id");
  if (error) throw mapError(error);
  return (data ?? []).length > 0;
}

/* ── OAuth tokens (ciphertext only) ─────────────────────────────────────── */

export async function saveChannelTokens(
  userId: string,
  channelId: string,
  tokens: {
    accessToken?: string;
    refreshToken?: string;
    scope?: string;
    expiresAt?: string | null;
  }
): Promise<void> {
  const supabase = await db();
  const row: Record<string, unknown> = {
    user_id: userId,
    channel_id: channelId,
    provider: "youtube",
    scope: tokens.scope ?? null,
    expires_at: tokens.expiresAt ?? null,
  };
  if (tokens.accessToken) row.access_token_enc = encrypt(tokens.accessToken);
  if (tokens.refreshToken) row.refresh_token_enc = encrypt(tokens.refreshToken);

  const { data: existing } = await supabase
    .from("oauth_tokens")
    .select("id")
    .eq("user_id", userId)
    .eq("channel_id", channelId)
    .eq("provider", "youtube")
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("oauth_tokens")
      .update(row)
      .eq("user_id", userId)
      .eq("channel_id", channelId)
      .eq("provider", "youtube");
    if (error) throw mapError(error);
  } else {
    const { error } = await supabase.from("oauth_tokens").insert(row);
    if (error) throw mapError(error);
  }
}

export async function getChannelTokens(
  userId: string,
  channelId: string
): Promise<{
  accessToken?: string;
  refreshToken?: string;
  scope?: string | null;
  expiresAt?: string | null;
} | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("oauth_tokens")
    .select("*")
    .eq("user_id", userId)
    .eq("channel_id", channelId)
    .eq("provider", "youtube")
    .maybeSingle();
  if (error) throw mapError(error);
  if (!data) return null;
  const row = data as {
    access_token_enc: EncryptedBlob | null;
    refresh_token_enc: EncryptedBlob | null;
    scope: string | null;
    expires_at: string | null;
  };
  return {
    accessToken: row.access_token_enc ? decrypt(row.access_token_enc) : undefined,
    refreshToken: row.refresh_token_enc ? decrypt(row.refresh_token_enc) : undefined,
    scope: row.scope,
    expiresAt: row.expires_at,
  };
}

/* ── Preview (sample) comments ──────────────────────────────────────────── */

export async function ensurePreviewComments(userId: string, channelId: string): Promise<void> {
  const supabase = await db();
  const { data: existing, error } = await supabase
    .from("comments")
    .select("id")
    .eq("user_id", userId)
    .eq("channel_id", channelId)
    .eq("preview", true)
    .limit(1);
  if (error) throw mapError(error);
  if ((existing ?? []).length > 0) return;

  const seeds = buildPreviewComments(userId, channelId).map((c) => ({
    id: crypto.randomUUID(),
    user_id: userId,
    channel_id: channelId,
    author: c.author,
    author_handle: c.authorHandle,
    avatar_hue: c.avatarHue,
    text: c.text,
    video_title: c.videoTitle,
    likes: c.likes,
    status: c.status,
    sentiment: c.sentiment,
    preview: true,
    created_at: c.createdAt,
  }));
  const { error: insertError } = await supabase.from("comments").insert(seeds);
  if (insertError) throw mapError(insertError);
}

/* ── Comments ───────────────────────────────────────────────────────────── */

function mapComment(row: CommentRow, reply?: CommentReply): CommentRecord {
  return {
    id: row.id,
    userId: row.user_id,
    channelId: row.channel_id,
    author: row.author,
    authorHandle: row.author_handle,
    avatarHue: row.avatar_hue,
    text: row.text,
    videoTitle: row.video_title,
    likes: row.likes,
    createdAt: row.created_at,
    status: row.status,
    sentiment: row.sentiment,
    preview: row.preview,
    youtubeCommentId: row.youtube_comment_id,
    videoId: row.video_id ?? null,
    publishedAt: row.published_at ?? null,
    classification: row.classification ?? null,
    classifiedAt: row.classified_at ?? null,
    existingReplies: Array.isArray(row.existing_replies) ? row.existing_replies : [],
    syncedAt: row.synced_at ?? null,
    reply,
  };
}

async function attachReplies(userId: string, comments: CommentRecord[]): Promise<CommentRecord[]> {
  if (comments.length === 0) return comments;
  const supabase = await db();
  const ids = comments.map((c) => c.id);
  const { data, error } = await supabase
    .from("generated_replies")
    .select("*")
    .eq("user_id", userId)
    .in("comment_id", ids)
    .order("created_at", { ascending: true });
  if (error) throw mapError(error);

  const latest = new Map<string, ReplyRow>();
  for (const row of (data ?? []) as ReplyRow[]) latest.set(row.comment_id, row);

  return comments.map((c) => {
    const row = latest.get(c.id);
    if (!row) return c;
    return {
      ...c,
      reply: {
        text: row.text,
        provider: row.provider,
        model: row.model,
        createdAt: row.created_at,
        status: row.status ?? "draft",
        publishedReplyId: row.published_reply_id ?? null,
      },
    };
  });
}

export async function listComments(
  userId: string,
  filter: { status?: string; q?: string; channelId?: string } = {}
): Promise<CommentRecord[]> {
  const supabase = await db();
  let query = supabase
    .from("comments")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(500);

  if (filter.status && filter.status !== "all") query = query.eq("status", filter.status);
  if (filter.channelId) query = query.eq("channel_id", filter.channelId);

  const { data, error } = await query;
  if (error) throw mapError(error);

  let comments = ((data ?? []) as CommentRow[]).map((r) => mapComment(r));

  if (filter.q) {
    const q = filter.q.toLowerCase();
    comments = comments.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        c.author.toLowerCase().includes(q) ||
        c.videoTitle.toLowerCase().includes(q)
    );
  }

  return attachReplies(userId, comments);
}

export async function findComment(
  userId: string,
  commentId: string
): Promise<CommentRecord | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("comments")
    .select("*")
    .eq("user_id", userId)
    .eq("id", commentId)
    .maybeSingle();
  if (error) throw mapError(error);
  if (!data) return null;
  const [withReply] = await attachReplies(userId, [mapComment(data as CommentRow)]);
  return withReply ?? null;
}

export async function updateCommentStatus(
  userId: string,
  commentId: string,
  status: CommentStatus
): Promise<CommentRecord | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("comments")
    .update({ status })
    .eq("user_id", userId)
    .eq("id", commentId)
    .select("*")
    .maybeSingle();
  if (error) throw mapError(error);
  if (!data) return null;
  const [withReply] = await attachReplies(userId, [mapComment(data as CommentRow)]);
  return withReply ?? null;
}

export async function saveReply(
  userId: string,
  commentId: string,
  reply: {
    text: string;
    provider: ProviderId | "manual";
    model: string;
    /** Set when our reply was posted to YouTube (its comment id). */
    publishedReplyId?: string | null;
  }
): Promise<CommentRecord | null> {
  const supabase = await db();

  const { data: replyRow, error: replyError } = await supabase
    .from("generated_replies")
    .insert({
      user_id: userId,
      comment_id: commentId,
      provider: reply.provider,
      model: reply.model,
      text: reply.text,
      status: "published",
      published_reply_id: reply.publishedReplyId ?? null,
      sent: true,
    })
    .select("*")
    .maybeSingle();
  if (replyError) throw mapError(replyError);

  const { data: commentRow, error: commentError } = await supabase
    .from("comments")
    .update({ status: "replied" })
    .eq("user_id", userId)
    .eq("id", commentId)
    .select("*")
    .maybeSingle();
  if (commentError) throw mapError(commentError);
  if (!commentRow) return null;

  const row = replyRow as ReplyRow;
  return mapComment(commentRow as CommentRow, {
    text: row.text,
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
    status: row.status,
    publishedReplyId: row.published_reply_id,
  });
}

/* ── Comment sync (YouTube Data API → Supabase) ─────────────────────────── */

export interface SyncedCommentInput {
  youtubeCommentId: string;
  channelId: string;
  videoId: string | null;
  videoTitle: string;
  author: string;
  authorHandle: string;
  authorChannelId: string | null;
  avatarHue: number;
  text: string;
  likes: number;
  publishedAt: string | null;
  existingReplies: ExistingReply[];
}

/**
 * Inserts new YouTube comments and refreshes the mutable fields of ones we
 * already stored — workflow state (status, classification, replies) is never
 * touched by a re-sync, and `youtube_comment_id` uniqueness makes sync
 * idempotent ("already processed" detection).
 */
export async function upsertSyncedComments(
  userId: string,
  inputs: SyncedCommentInput[]
): Promise<{ inserted: number; updated: number; repliesFetched: number }> {
  if (inputs.length === 0) return { inserted: 0, updated: 0, repliesFetched: 0 };
  const supabase = await db();

  const ytIds = inputs.map((i) => i.youtubeCommentId);
  const { data: existingRows, error: selectError } = await supabase
    .from("comments")
    .select("id, youtube_comment_id")
    .eq("user_id", userId)
    .in("youtube_comment_id", ytIds);
  if (selectError) throw mapError(selectError);

  const existingById = new Map<string, string>(
    ((existingRows ?? []) as { id: string; youtube_comment_id: string }[]).map((r) => [
      r.youtube_comment_id,
      r.id,
    ])
  );

  const now = new Date().toISOString();
  const toInsert: Record<string, unknown>[] = [];
  const toUpdate: { id: string; row: Record<string, unknown> }[] = [];
  let repliesFetched = 0;

  for (const input of inputs) {
    repliesFetched += input.existingReplies.length;
    const common = {
      channel_id: input.channelId,
      video_id: input.videoId,
      video_title: input.videoTitle,
      author: input.author,
      author_handle: input.authorHandle,
      author_channel_id: input.authorChannelId,
      avatar_hue: input.avatarHue,
      text: input.text,
      likes: input.likes,
      published_at: input.publishedAt,
      existing_replies: input.existingReplies,
      synced_at: now,
    };
    const rowId = existingById.get(input.youtubeCommentId);
    if (rowId) {
      toUpdate.push({ id: rowId, row: common });
    } else {
      toInsert.push({
        ...common,
        user_id: userId,
        youtube_comment_id: input.youtubeCommentId,
        status: "new",
        preview: false,
      });
    }
  }

  let inserted = 0;
  if (toInsert.length > 0) {
    const { data, error } = await supabase.from("comments").insert(toInsert).select("id");
    if (error) throw mapError(error);
    inserted = (data ?? []).length;
  }

  for (const update of toUpdate) {
    const { error } = await supabase
      .from("comments")
      .update(update.row)
      .eq("user_id", userId)
      .eq("id", update.id);
    if (error) throw mapError(error);
  }

  return { inserted, updated: toUpdate.length, repliesFetched };
}

/** Persists the AI classification for one comment. */
export async function setCommentClassification(
  userId: string,
  commentId: string,
  classification: CommentClassification
): Promise<CommentRecord | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("comments")
    .update({ classification, classified_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("id", commentId)
    .select("*")
    .maybeSingle();
  if (error) throw mapError(error);
  if (!data) return null;
  const [withReply] = await attachReplies(userId, [mapComment(data as CommentRow)]);
  return withReply ?? null;
}

/* ── Reply approval workflow (draft → approved → published) ─────────────── */

/** Latest reply row for a comment (any status) — the "active" reply. */
async function findActiveReplyRow(
  userId: string,
  commentId: string
): Promise<ReplyRow | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("generated_replies")
    .select("*")
    .eq("user_id", userId)
    .eq("comment_id", commentId)
    .order("created_at", { ascending: true });
  if (error) throw mapError(error);
  const rows = (data ?? []) as ReplyRow[];
  return rows.length > 0 ? rows[rows.length - 1] : null;
}

/**
 * Saves (or replaces) the working draft for a comment. A rejected draft is
 * revived; a published reply is never overwritten (callers guard with 409).
 */
export async function saveDraftReply(
  userId: string,
  commentId: string,
  reply: { text: string; provider: ProviderId | "manual"; model: string }
): Promise<CommentRecord | null> {
  const supabase = await db();
  const active = await findActiveReplyRow(userId, commentId);

  if (active && active.status !== "published") {
    const { error } = await supabase
      .from("generated_replies")
      .update({
        text: reply.text,
        provider: reply.provider,
        model: reply.model,
        status: "draft",
      })
      .eq("user_id", userId)
      .eq("id", active.id);
    if (error) throw mapError(error);
  } else if (!active) {
    const { error } = await supabase.from("generated_replies").insert({
      user_id: userId,
      comment_id: commentId,
      provider: reply.provider,
      model: reply.model,
      text: reply.text,
      status: "draft",
      sent: false,
    });
    if (error) throw mapError(error);
  }

  return findComment(userId, commentId);
}

/** Edits the working draft's text (draft/approved only). */
export async function updateReplyDraftText(
  userId: string,
  commentId: string,
  text: string
): Promise<CommentRecord | null> {
  const active = await findActiveReplyRow(userId, commentId);
  if (!active || active.status === "published" || active.status === "rejected") {
    return null;
  }
  const supabase = await db();
  const { error } = await supabase
    .from("generated_replies")
    .update({ text })
    .eq("user_id", userId)
    .eq("id", active.id);
  if (error) throw mapError(error);
  return findComment(userId, commentId);
}

/** Moves the active reply through approved / rejected. Returns null if there is nothing to move. */
export async function setReplyWorkflowStatus(
  userId: string,
  commentId: string,
  status: "approved" | "rejected"
): Promise<CommentRecord | null> {
  const active = await findActiveReplyRow(userId, commentId);
  if (!active || active.status === "published") return null;
  const supabase = await db();
  const { error } = await supabase
    .from("generated_replies")
    .update({ status })
    .eq("user_id", userId)
    .eq("id", active.id);
  if (error) throw mapError(error);
  return findComment(userId, commentId);
}

/**
 * Marks the active reply as published and the comment as replied.
 * Guarded by a partial unique index — a comment can only be published once.
 */
export async function markReplyPublished(
  userId: string,
  commentId: string,
  publishedReplyId: string | null
): Promise<CommentRecord | null> {
  const active = await findActiveReplyRow(userId, commentId);
  if (!active) return null;
  const supabase = await db();

  const { error: replyError } = await supabase
    .from("generated_replies")
    .update({
      status: "published",
      published_reply_id: publishedReplyId,
      sent: true,
    })
    .eq("user_id", userId)
    .eq("id", active.id);
  if (replyError) throw mapError(replyError);

  const { error: commentError } = await supabase
    .from("comments")
    .update({ status: "replied" })
    .eq("user_id", userId)
    .eq("id", commentId);
  if (commentError) throw mapError(commentError);

  return findComment(userId, commentId);
}

/* ── Paginated comment list (server-side filters + search + counts) ─────── */

export interface CommentPageFilter {
  status?: string;
  classification?: string;
  channelId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface CommentCounts {
  all: number;
  new: number;
  replied: number;
  resolved: number;
  skipped: number;
}

export interface CommentPage {
  items: CommentRecord[];
  total: number;
  page: number;
  pageSize: number;
  counts: CommentCounts;
}

/** Strips characters that would break PostgREST `or=` filter syntax. */
function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export async function listCommentsPage(
  userId: string,
  filter: CommentPageFilter = {}
): Promise<CommentPage> {
  const supabase = await db();
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filter.pageSize ?? 20)));
  const from = (page - 1) * pageSize;

  let query = supabase
    .from("comments")
    .select("*", { count: "exact" })
    .eq("user_id", userId);

  if (filter.status && filter.status !== "all") query = query.eq("status", filter.status);
  if (filter.channelId) query = query.eq("channel_id", filter.channelId);
  if (filter.classification === "unclassified") {
    query = query.is("classification", null);
  } else if (filter.classification && filter.classification !== "all") {
    query = query.eq("classification", filter.classification);
  }

  const q = filter.q ? sanitizeSearchTerm(filter.q) : "";
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    query = query.or(
      `text.ilike.${pattern},author.ilike.${pattern},video_title.ilike.${pattern}`
    );
  }

  const { data, error, count } = await query
    .order("published_at", { ascending: false, nullsFirst: false })
    .range(from, from + pageSize - 1);
  if (error) throw mapError(error);

  const comments = ((data ?? []) as CommentRow[]).map((r) => mapComment(r));
  const items = await attachReplies(userId, comments);

  // Status counts for the filter chips (head counts — no rows transferred).
  const countStatus = async (status?: CommentStatus): Promise<number> => {
    let cq = supabase
      .from("comments")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    if (status) cq = cq.eq("status", status);
    const { count: n, error: cErr } = await cq;
    if (cErr) throw mapError(cErr);
    return n ?? 0;
  };

  const [all, fresh, replied, resolved, skipped] = await Promise.all([
    countStatus(),
    countStatus("new"),
    countStatus("replied"),
    countStatus("resolved"),
    countStatus("skipped"),
  ]);

  return {
    items,
    total: count ?? items.length,
    page,
    pageSize,
    counts: { all, new: fresh, replied, resolved, skipped },
  };
}

/** Published replies today (UTC) — enforces the daily automation cap. */
export async function countPublishedRepliesToday(userId: string): Promise<number> {
  const supabase = await db();
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const { count, error } = await supabase
    .from("generated_replies")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "published")
    .gte("created_at", startOfDay.toISOString());
  if (error) throw mapError(error);
  return count ?? 0;
}

/* ── AI provider keys (ciphertext only) ─────────────────────────────────── */

function mapAiKey(row: AiKeyRow): AiKey {
  return {
    id: row.id,
    userId: row.user_id,
    provider: row.provider,
    label: row.label,
    model: row.model,
    encrypted: row.credential_enc,
    masked: row.masked,
    status: row.status ?? "untested",
    lastTestAt: row.last_test_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

export async function listAiKeys(userId: string): Promise<AiKey[]> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("ai_providers")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw mapError(error);
  return ((data ?? []) as AiKeyRow[]).map(mapAiKey);
}

export async function addAiKey(key: {
  userId: string;
  provider: ProviderId;
  label: string;
  model: string;
  encrypted: EncryptedBlob;
  masked: string;
}): Promise<AiKey | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("ai_providers")
    .insert({
      user_id: key.userId,
      provider: key.provider,
      label: key.label,
      model: key.model,
      credential_enc: key.encrypted,
      masked: key.masked,
    })
    .select("*")
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapAiKey(data as AiKeyRow) : null;
}

/**
 * Updates a stored key's mutable fields. Passing a new `credential` re-encrypts
 * and resets the connection status (the old secret is replaced atomically).
 */
export async function updateAiKey(
  userId: string,
  keyId: string,
  patch: {
    label?: string;
    model?: string;
    credential?: { encrypted: EncryptedBlob; masked: string };
    status?: "untested" | "ok" | "error";
    lastTestAt?: string | null;
    lastError?: string | null;
  }
): Promise<AiKey | null> {
  const supabase = await db();
  const row: Record<string, unknown> = {};
  if (patch.label !== undefined) row.label = patch.label;
  if (patch.model !== undefined) row.model = patch.model;
  if (patch.credential) {
    row.credential_enc = patch.credential.encrypted;
    row.masked = patch.credential.masked;
  }
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.lastTestAt !== undefined) row.last_test_at = patch.lastTestAt;
  if (patch.lastError !== undefined) row.last_error = patch.lastError;

  if (Object.keys(row).length === 0) return findAiKey(userId, keyId);

  const { data, error } = await supabase
    .from("ai_providers")
    .update(row)
    .eq("user_id", userId)
    .eq("id", keyId)
    .select("*")
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapAiKey(data as AiKeyRow) : null;
}

export async function findAiKey(userId: string, keyId: string): Promise<AiKey | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("ai_providers")
    .select("*")
    .eq("user_id", userId)
    .eq("id", keyId)
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapAiKey(data as AiKeyRow) : null;
}

export async function removeAiKey(userId: string, keyId: string): Promise<boolean> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("ai_providers")
    .delete()
    .eq("user_id", userId)
    .eq("id", keyId)
    .select("id");
  if (error) throw mapError(error);
  return (data ?? []).length > 0;
}

export async function touchAiKey(userId: string, keyId: string): Promise<void> {
  const supabase = await db();
  await supabase
    .from("ai_providers")
    .update({ last_used_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("id", keyId);
}

/* ── Personality ────────────────────────────────────────────────────────── */

function mapPersonality(row: PersonalityRow): Personality {
  return {
    userId: row.user_id,
    warmth: row.warmth,
    humor: row.humor,
    formality: row.formality,
    language: row.language,
    emojiPolicy: row.emoji_policy,
    signature: row.signature,
    customInstructions: row.custom_instructions,
    updatedAt: row.updated_at,
  };
}

export async function getPersonality(userId: string): Promise<Personality> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("ai_personalities")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapPersonality(data as PersonalityRow) : defaultPersonality(userId);
}

export async function savePersonality(p: Personality): Promise<void> {
  const supabase = await db();
  const row = {
    warmth: p.warmth,
    humor: p.humor,
    formality: p.formality,
    language: p.language,
    emoji_policy: p.emojiPolicy,
    signature: p.signature,
    custom_instructions: p.customInstructions,
  };
  const { data: existing } = await supabase
    .from("ai_personalities")
    .select("user_id")
    .eq("user_id", p.userId)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("ai_personalities")
      .update(row)
      .eq("user_id", p.userId);
    if (error) throw mapError(error);
  } else {
    const { error } = await supabase
      .from("ai_personalities")
      .insert({ user_id: p.userId, ...row });
    if (error) throw mapError(error);
  }
}

/* ── Automation ─────────────────────────────────────────────────────────── */

function mapAutomation(row: AutomationRow): AutomationSettings {
  return {
    userId: row.user_id,
    autoReply: row.auto_reply,
    autoResolve: row.auto_resolve,
    reviewBeforeSend: row.review_before_send,
    sentimentThreshold: row.sentiment_threshold,
    maxRepliesPerDay: row.max_replies_per_day,
    quietHoursEnabled: row.quiet_hours_enabled,
    quietStart: row.quiet_start,
    quietEnd: row.quiet_end,
    blockedWords: row.blocked_words ?? [],
    keywords: row.keywords ?? [],
    updatedAt: row.updated_at,
  };
}

export async function getAutomation(userId: string): Promise<AutomationSettings> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("automation_rules")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapAutomation(data as AutomationRow) : defaultAutomation(userId);
}

export async function saveAutomation(a: AutomationSettings): Promise<void> {
  const supabase = await db();
  const row = {
    auto_reply: a.autoReply,
    auto_resolve: a.autoResolve,
    review_before_send: a.reviewBeforeSend,
    sentiment_threshold: a.sentimentThreshold,
    max_replies_per_day: a.maxRepliesPerDay,
    quiet_hours_enabled: a.quietHoursEnabled,
    quiet_start: a.quietStart,
    quiet_end: a.quietEnd,
    blocked_words: a.blockedWords,
    keywords: a.keywords,
  };
  const { data: existing } = await supabase
    .from("automation_rules")
    .select("user_id")
    .eq("user_id", a.userId)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("automation_rules")
      .update(row)
      .eq("user_id", a.userId);
    if (error) throw mapError(error);
  } else {
    const { error } = await supabase
      .from("automation_rules")
      .insert({ user_id: a.userId, ...row });
    if (error) throw mapError(error);
  }
}

/* ── Activity ───────────────────────────────────────────────────────────── */

function mapActivity(row: ActivityRow): ActivityEvent {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    detail: row.detail,
    createdAt: row.created_at,
  };
}

export async function listActivity(userId: string, limit = 100): Promise<ActivityEvent[]> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("activity_logs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw mapError(error);
  return ((data ?? []) as ActivityRow[]).map(mapActivity);
}

/* ── Notifications ──────────────────────────────────────────────────────── */

function mapNotification(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body,
    href: row.href,
    read: row.read,
    createdAt: row.created_at,
  };
}

export async function listNotifications(userId: string): Promise<AppNotification[]> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw mapError(error);
  return ((data ?? []) as NotificationRow[]).map(mapNotification);
}

export async function unreadCount(userId: string): Promise<number> {
  const rows = await listNotifications(userId);
  return rows.filter((n) => !n.read).length;
}

export async function markNotificationsRead(
  userId: string,
  ids?: string[]
): Promise<number> {
  const supabase = await db();
  let query = supabase
    .from("notifications")
    .update({ read: true })
    .eq("user_id", userId)
    .eq("read", false)
    .select("id");
  if (ids && ids.length > 0) query = query.in("id", ids);
  const { data, error } = await query;
  if (error) throw mapError(error);
  return (data ?? []).length;
}
