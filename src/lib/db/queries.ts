import "server-only";
import { createClient } from "@/lib/supabase/server";
import { buildPreviewComments } from "@/lib/preview";
import { decrypt, encrypt } from "@/lib/crypto";
import { defaultAutomation, defaultCategoryRules, defaultPersonality } from "@/lib/db/defaults";
import type {
  ActivityEvent,
  ActivityType,
  AiKey,
  AppNotification,
  AutomationJob,
  AutomationSettings,
  Channel,
  CategoryRules,
  CommentClassification,
  CommentRecord,
  CommentReply,
  CommentStatus,
  EncryptedBlob,
  ExistingReply,
  JobStatus,
  JobType,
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
  automation_enabled: boolean;
  last_synced_at: string | null;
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
  automation_attempts: number;
}

interface ReplyRow {
  id: string;
  user_id: string;
  comment_id: string;
  provider: ProviderId | "manual";
  model: string;
  text: string;
  status: ReplyStatus;
  source: "manual" | "engine";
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
  channel_id: string | null;
  preset: Personality["preset"];
  warmth: number;
  humor: number;
  formality: number;
  language: string;
  emoji_policy: Personality["emojiPolicy"];
  auto_language: boolean;
  casual_slang: boolean;
  avoid_repetitive: boolean;
  reply_length: Personality["replyLength"];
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
  engine_enabled: boolean;
  emergency_stop: boolean;
  category_rules: CategoryRules;
  review_spam: boolean;
  review_abusive: boolean;
  min_delay_seconds: number;
  max_generation_retries: number;
  sync_interval_minutes: number;
  ai_key_id: string | null;
  last_publish_at: string | null;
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
  // Seed the automation row alongside the profile so every account is
  // visible to the background scheduler (safe approval-mode defaults).
  await ensureAutomationRow(input.id);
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
    automationEnabled: row.automation_enabled ?? true,
    lastSyncedAt: row.last_synced_at ?? null,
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
    automationAttempts: row.automation_attempts ?? 0,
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
        source: row.source ?? "manual",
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
): Promise<{
  inserted: number;
  updated: number;
  repliesFetched: number;
  /** Row ids of newly inserted comments — the engine enqueues these. */
  insertedIds: string[];
}> {
  if (inputs.length === 0) {
    return { inserted: 0, updated: 0, repliesFetched: 0, insertedIds: [] };
  }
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
  const insertedIds: string[] = [];
  if (toInsert.length > 0) {
    const { data, error } = await supabase.from("comments").insert(toInsert).select("id");
    if (error) throw mapError(error);
    inserted = (data ?? []).length;
    for (const row of (data ?? []) as { id: string }[]) insertedIds.push(row.id);
  }

  for (const update of toUpdate) {
    const { error } = await supabase
      .from("comments")
      .update(update.row)
      .eq("user_id", userId)
      .eq("id", update.id);
    if (error) throw mapError(error);
  }

  return { inserted, updated: toUpdate.length, repliesFetched, insertedIds };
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
  reply: {
    text: string;
    provider: ProviderId | "manual";
    model: string;
    /** Who wrote it — the engine tags its own drafts for the queue UI. */
    source?: "manual" | "engine";
  }
): Promise<CommentRecord | null> {
  const supabase = await db();
  const active = await findActiveReplyRow(userId, commentId);
  const source = reply.source ?? "manual";

  if (active && active.status !== "published") {
    const { error } = await supabase
      .from("generated_replies")
      .update({
        text: reply.text,
        provider: reply.provider,
        model: reply.model,
        status: "draft",
        source,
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
      source,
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
  /** "draft" = the approval queue: comments whose reply awaits review. */
  replyStatus?: string;
}

export interface CommentCounts {
  all: number;
  new: number;
  replied: number;
  resolved: number;
  skipped: number;
  /** Comments with a draft reply waiting in the approval queue. */
  pending: number;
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

  // Approval queue: restrict to comments whose reply is in that workflow
  // state (resolved in a separate query — no cross-table or-filters).
  if (filter.replyStatus && filter.replyStatus !== "all") {
    const { data: replyRows, error: rqErr } = await supabase
      .from("generated_replies")
      .select("comment_id")
      .eq("user_id", userId)
      .eq("status", filter.replyStatus)
      .limit(500);
    if (rqErr) throw mapError(rqErr);
    const ids = ((replyRows ?? []) as { comment_id: string }[]).map((r) => r.comment_id);
    if (ids.length === 0) {
      // Nothing in the queue — short-circuit to an empty page with counts.
      return { items: [], total: 0, page, pageSize, counts: await commentCounts(userId) };
    }
    query = query.in("id", ids);
  }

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

  const [all, fresh, replied, resolved, skipped, pending] = await Promise.all([
    countStatus(),
    countStatus("new"),
    countStatus("replied"),
    countStatus("resolved"),
    countStatus("skipped"),
    countDraftReplies(userId),
  ]);

  return {
    items,
    total: count ?? items.length,
    page,
    pageSize,
    counts: { all, new: fresh, replied, resolved, skipped, pending },
  };
}

/** Head count of draft replies (approval queue depth). */
export async function countDraftReplies(userId: string): Promise<number> {
  const supabase = await db();
  const { count, error } = await supabase
    .from("generated_replies")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "draft");
  if (error) throw mapError(error);
  return count ?? 0;
}

/** All status counts in one place (used by the queue short-circuit path). */
async function commentCounts(userId: string): Promise<CommentCounts> {
  const supabase = await db();
  const head = async (status?: CommentStatus): Promise<number> => {
    let q = supabase
      .from("comments")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    if (status) q = q.eq("status", status);
    const { count, error } = await q;
    if (error) throw mapError(error);
    return count ?? 0;
  };
  const [all, fresh, replied, resolved, skipped, pending] = await Promise.all([
    head(),
    head("new"),
    head("replied"),
    head("resolved"),
    head("skipped"),
    countDraftReplies(userId),
  ]);
  return { all, new: fresh, replied, resolved, skipped, pending };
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
    channelId: row.channel_id ?? null,
    preset: row.preset ?? "custom",
    warmth: row.warmth,
    humor: row.humor,
    formality: row.formality,
    language: row.language,
    emojiPolicy: row.emoji_policy,
    autoLanguage: row.auto_language ?? true,
    casualSlang: row.casual_slang ?? false,
    avoidRepetitive: row.avoid_repetitive ?? true,
    replyLength: row.reply_length ?? "medium",
    signature: row.signature,
    customInstructions: row.custom_instructions,
    updatedAt: row.updated_at,
  };
}

/**
 * Resolves the personality for a scope: a channel's override when it
 * exists, otherwise the account default, otherwise built-in defaults.
 * Reply generation passes the comment's channel so each channel can sound
 * different while sharing one account profile.
 */
export async function getPersonality(
  userId: string,
  channelId?: string | null
): Promise<Personality> {
  const supabase = await db();

  if (channelId) {
    const { data: override, error: oErr } = await supabase
      .from("ai_personalities")
      .select("*")
      .eq("user_id", userId)
      .eq("channel_id", channelId)
      .maybeSingle();
    if (oErr) throw mapError(oErr);
    if (override) return mapPersonality(override as PersonalityRow);
  }

  // Fallback is ALWAYS the account-default row (channel_id IS NULL) — the
  // override branch above already handled the channel-scoped lookup.
  const { data, error } = await supabase
    .from("ai_personalities")
    .select("*")
    .eq("user_id", userId)
    .is("channel_id", null)
    .maybeSingle();
  if (error) throw mapError(error);
  // Built-in fallback is always the ACCOUNT default shape (channelId null)
  // — an unsaved channel must not report itself as an override.
  return data ? mapPersonality(data as PersonalityRow) : defaultPersonality(userId, null);
}

export async function savePersonality(p: Personality): Promise<void> {
  const supabase = await db();
  const channelId = p.channelId ?? null;
  const row = {
    channel_id: channelId,
    preset: p.preset,
    warmth: p.warmth,
    humor: p.humor,
    formality: p.formality,
    language: p.language,
    emoji_policy: p.emojiPolicy,
    auto_language: p.autoLanguage,
    casual_slang: p.casualSlang,
    avoid_repetitive: p.avoidRepetitive,
    reply_length: p.replyLength,
    signature: p.signature,
    custom_instructions: p.customInstructions,
  };

  let existingQuery = supabase
    .from("ai_personalities")
    .select("user_id")
    .eq("user_id", p.userId);
  existingQuery = channelId
    ? existingQuery.eq("channel_id", channelId)
    : existingQuery.is("channel_id", null);
  const { data: existing } = await existingQuery.maybeSingle();

  if (existing) {
    let updateQuery = supabase
      .from("ai_personalities")
      .update(row)
      .eq("user_id", p.userId);
    updateQuery = channelId
      ? updateQuery.eq("channel_id", channelId)
      : updateQuery.is("channel_id", null);
    const { error } = await updateQuery;
    if (error) throw mapError(error);
  } else {
    const { error } = await supabase
      .from("ai_personalities")
      .insert({ user_id: p.userId, ...row });
    if (error) throw mapError(error);
  }
}

/** Removes a channel override so the channel falls back to the default. */
export async function deleteChannelPersonality(
  userId: string,
  channelId: string
): Promise<boolean> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("ai_personalities")
    .delete()
    .eq("user_id", userId)
    .eq("channel_id", channelId)
    .select("user_id");
  if (error) throw mapError(error);
  return (data ?? []).length > 0;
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
    engineEnabled: row.engine_enabled ?? true,
    emergencyStop: row.emergency_stop ?? false,
    categoryRules: { ...defaultCategoryRules(), ...(row.category_rules ?? {}) },
    reviewSpam: row.review_spam ?? true,
    reviewAbusive: row.review_abusive ?? true,
    minDelaySeconds: row.min_delay_seconds ?? 60,
    maxGenerationRetries: row.max_generation_retries ?? 2,
    syncIntervalMinutes: row.sync_interval_minutes ?? 15,
    aiKeyId: row.ai_key_id ?? null,
    lastPublishAt: row.last_publish_at ?? null,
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
    engine_enabled: a.engineEnabled,
    // NOTE: emergency_stop is managed only via POST /api/automation/emergency
    // (audited kill switch), and last_publish_at only by the engine itself.
    category_rules: a.categoryRules,
    review_spam: a.reviewSpam,
    review_abusive: a.reviewAbusive,
    min_delay_seconds: a.minDelaySeconds,
    max_generation_retries: a.maxGenerationRetries,
    sync_interval_minutes: a.syncIntervalMinutes,
    ai_key_id: a.aiKeyId,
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

/**
 * Ensures the per-user automation_rules row exists (registration seeds it;
 * this is the belt-and-braces path for older accounts and first runs).
 * All engine columns come from the migration defaults = approval mode.
 */
export async function ensureAutomationRow(userId: string): Promise<void> {
  const supabase = await db();
  const { data: existing } = await supabase
    .from("automation_rules")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) return;
  const d = defaultAutomation(userId);
  const { error } = await supabase.from("automation_rules").insert({
    user_id: userId,
    auto_reply: d.autoReply,
    auto_resolve: d.autoResolve,
    review_before_send: d.reviewBeforeSend,
    sentiment_threshold: d.sentimentThreshold,
    max_replies_per_day: d.maxRepliesPerDay,
    quiet_hours_enabled: d.quietHoursEnabled,
    quiet_start: d.quietStart,
    quiet_end: d.quietEnd,
    blocked_words: d.blockedWords,
    keywords: d.keywords,
    engine_enabled: d.engineEnabled,
    emergency_stop: d.emergencyStop,
    category_rules: d.categoryRules,
    review_spam: d.reviewSpam,
    review_abusive: d.reviewAbusive,
    min_delay_seconds: d.minDelaySeconds,
    max_generation_retries: d.maxGenerationRetries,
    sync_interval_minutes: d.syncIntervalMinutes,
    ai_key_id: d.aiKeyId,
    last_publish_at: d.lastPublishAt,
  });
  if (error) {
    if ((error as { code?: string }).code === "23505") return; // concurrent ensure
    throw mapError(error);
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

/* ══════════════════════════════════════════════════════════════════════
   Automation engine — durable job queue (DB-backed, NOT browser timers)
   ══════════════════════════════════════════════════════════════════════ */

interface JobRow {
  id: string;
  user_id: string;
  type: JobType;
  status: JobStatus;
  payload: Record<string, string>;
  dedup_key: string;
  run_after: string;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function mapJob(row: JobRow): AutomationJob {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    status: row.status,
    payload: row.payload ?? {},
    dedupKey: row.dedup_key,
    runAfter: row.run_after,
    // ?? 0 / ?? 3: rows must be well-formed even if a column was omitted
    // (and NaN attempts would poison every backoff computation downstream).
    attempts: row.attempts ?? 0,
    maxAttempts: row.max_attempts ?? 3,
    lastError: row.last_error ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Enqueues a job idempotently: while a job with the same dedup_key is
 * pending/running, another enqueue is a no-op (returns null). A failed or
 * succeeded job does NOT block future work for the same target.
 */
export async function enqueueJob(
  userId: string,
  input: {
    type: JobType;
    payload: Record<string, string>;
    dedupKey: string;
    runAfter?: string;
    maxAttempts?: number;
  }
): Promise<AutomationJob | null> {
  const supabase = await db();

  const { data: existing, error: checkErr } = await supabase
    .from("automation_jobs")
    .select("id")
    .eq("user_id", userId)
    .eq("dedup_key", input.dedupKey)
    .in("status", ["pending", "running"])
    .limit(1);
  if (checkErr) throw mapError(checkErr);
  if ((existing ?? []).length > 0) return null;

  const { data, error } = await supabase
    .from("automation_jobs")
    .insert({
      user_id: userId,
      type: input.type,
      payload: input.payload,
      dedup_key: input.dedupKey,
      run_after: input.runAfter ?? new Date().toISOString(),
      attempts: 0,
      max_attempts: input.maxAttempts ?? 3,
      last_error: null,
      status: "pending",
    })
    .select("*")
    .maybeSingle();
  if (error) {
    // 23505 = partial unique index raced with a concurrent enqueue — the
    // other enqueue won, which is exactly what idempotency means.
    if ((error as { code?: string }).code === "23505") return null;
    throw mapError(error);
  }
  return data ? mapJob(data as JobRow) : null;
}

/**
 * Atomically claims up to `limit` due jobs (pending, run_after <= now) by
 * flipping them to `running` with a status='pending' guard — concurrent
 * claimers can never take the same job twice.
 */
export async function claimJobs(userId: string, limit: number): Promise<AutomationJob[]> {
  const supabase = await db();
  const nowIso = new Date().toISOString();

  const { data, error } = await supabase
    .from("automation_jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "pending")
    .lte("run_after", nowIso)
    .order("run_after", { ascending: true })
    .limit(limit);
  if (error) throw mapError(error);

  const claimed: AutomationJob[] = [];
  for (const row of (data ?? []) as JobRow[]) {
    const { data: updated, error: claimErr } = await supabase
      .from("automation_jobs")
      .update({ status: "running", locked_at: nowIso })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();
    if (claimErr) throw mapError(claimErr);
    if (updated) claimed.push(mapJob(updated as JobRow));
  }
  return claimed;
}

export async function succeedJob(userId: string, jobId: string): Promise<void> {
  const supabase = await db();
  const { error } = await supabase
    .from("automation_jobs")
    .update({ status: "succeeded", locked_at: null, last_error: null })
    .eq("user_id", userId)
    .eq("id", jobId);
  if (error) throw mapError(error);
}

/**
 * Records a failure. Retries with exponential backoff until maxAttempts,
 * then parks the job as `failed` with its error for the dashboard to show.
 * `terminal` fails immediately (config errors, gone resources).
 */
export async function failJob(
  userId: string,
  job: AutomationJob,
  message: string,
  opts: { retryAt?: string; terminal?: boolean } = {}
): Promise<void> {
  const supabase = await db();
  const prev = Number.isFinite(job.attempts) && job.attempts >= 0 ? job.attempts : 0;
  const attempts = prev + 1;
  const maxAttempts =
    Number.isFinite(job.maxAttempts) && job.maxAttempts >= 1 ? job.maxAttempts : 3;
  const terminal = opts.terminal === true || attempts >= maxAttempts;

  const patch: Record<string, unknown> = {
    attempts,
    last_error: message.slice(0, 500),
    locked_at: null,
    status: terminal ? "failed" : "pending",
  };
  if (!terminal) {
    if (opts.retryAt) {
      patch.run_after = opts.retryAt;
    } else {
      const base = Number(process.env.AUTOMATION_RETRY_BACKOFF_MS ?? 5000);
      const delay = Math.min(60_000, (Number.isFinite(base) && base > 0 ? base : 5000) * 2 ** (attempts - 1));
      patch.run_after = new Date(Date.now() + delay).toISOString();
    }
  }

  const { error } = await supabase
    .from("automation_jobs")
    .update(patch)
    .eq("user_id", userId)
    .eq("id", job.id);
  if (error) throw mapError(error);
}

/**
 * Puts a claimed job back on the queue for a later time WITHOUT burning an
 * attempt (emergency stop, quiet hours, daily cap, min-delay pacing).
 */
export async function deferJob(
  userId: string,
  jobId: string,
  runAfter: string
): Promise<void> {
  const supabase = await db();
  const { error } = await supabase
    .from("automation_jobs")
    .update({ status: "pending", run_after: runAfter, locked_at: null })
    .eq("user_id", userId)
    .eq("id", jobId);
  if (error) throw mapError(error);
}

export interface JobStats {
  pending: number;
  running: number;
  failed: number;
  recentFailures: { type: JobType; message: string; at: string }[];
}

export async function jobStats(userId: string): Promise<JobStats> {
  const supabase = await db();
  const head = async (status: JobStatus): Promise<number> => {
    const { count, error } = await supabase
      .from("automation_jobs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", status);
    if (error) throw mapError(error);
    return count ?? 0;
  };

  const { data: failedRows, error: failErr } = await supabase
    .from("automation_jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "failed")
    .order("updated_at", { ascending: false })
    .limit(3);
  if (failErr) throw mapError(failErr);

  const [pending, running, failed] = await Promise.all([
    head("pending"),
    head("running"),
    head("failed"),
  ]);

  return {
    pending,
    running,
    failed,
    recentFailures: ((failedRows ?? []) as JobRow[]).map((r) => ({
      type: r.type,
      message: r.last_error ?? "Unknown engine error",
      at: r.updated_at,
    })),
  };
}

/* ── Engine-side row updates ─────────────────────────────────────────────── */

/** Sets the per-channel engine switch. */
export async function setChannelAutomation(
  userId: string,
  channelId: string,
  enabled: boolean
): Promise<Channel | null> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("youtube_channels")
    .update({ automation_enabled: enabled })
    .eq("user_id", userId)
    .eq("id", channelId)
    .select("*")
    .maybeSingle();
  if (error) throw mapError(error);
  return data ? mapChannel(data as ChannelRow) : null;
}

/** Records a successful sync time (drives the scheduled re-sync interval). */
export async function touchChannelSync(
  userId: string,
  channelId: string,
  at = new Date().toISOString()
): Promise<void> {
  const supabase = await db();
  const { error } = await supabase
    .from("youtube_channels")
    .update({ last_synced_at: at })
    .eq("user_id", userId)
    .eq("id", channelId);
  if (error) throw mapError(error);
}

/** Absolute write of the engine's AI attempt counter for a comment. */
export async function setAutomationAttempts(
  userId: string,
  commentId: string,
  attempts: number
): Promise<void> {
  const supabase = await db();
  const { error } = await supabase
    .from("comments")
    .update({ automation_attempts: attempts })
    .eq("user_id", userId)
    .eq("id", commentId);
  if (error) throw mapError(error);
}

/**
 * Unprocessed, sync-able comments eligible for the engine: real (not
 * preview) YouTube comments on channels the user enabled, within the AI
 * retry budget, and without an active reply.
 */
export async function findEligibleNewComments(
  userId: string,
  opts: { channelIds: Set<string>; maxAttempts: number; limit: number }
): Promise<CommentRecord[]> {
  const supabase = await db();
  const { data, error } = await supabase
    .from("comments")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "new")
    .eq("preview", false)
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(200);
  if (error) throw mapError(error);

  const candidates = ((data ?? []) as CommentRow[]).map((r) => mapComment(r));
  if (candidates.length === 0) return [];

  // Comments with ANY reply row (draft/approved/rejected/published) are
  // already handled — mapComment alone cannot see replies, so ask directly.
  const { data: replyRows, error: replyErr } = await supabase
    .from("generated_replies")
    .select("comment_id")
    .eq("user_id", userId)
    .in(
      "comment_id",
      candidates.map((c) => c.id)
    );
  if (replyErr) throw mapError(replyErr);
  const handled = new Set(
    ((replyRows ?? []) as { comment_id: string }[]).map((r) => r.comment_id)
  );

  return candidates
    .filter(
      (c) =>
        !!c.youtubeCommentId &&
        !!c.channelId &&
        opts.channelIds.has(c.channelId) &&
        (c.automationAttempts ?? 0) < opts.maxAttempts &&
        !handled.has(c.id)
    )
    .slice(0, opts.limit);
}

/** Emergency stop — the audited kill switch (engine-only path). */
export async function setEmergencyStop(
  userId: string,
  on: boolean
): Promise<void> {
  const supabase = await db();
  const now = new Date().toISOString();
  const { data: existing } = await supabase
    .from("automation_rules")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) {
    const { error } = await supabase
      .from("automation_rules")
      .update({ emergency_stop: on, updated_at: now })
      .eq("user_id", userId);
    if (error) throw mapError(error);
  } else {
    const { error } = await supabase
      .from("automation_rules")
      .insert({ user_id: userId, emergency_stop: on, updated_at: now });
    if (error) throw mapError(error);
  }
}

/** Engine write of last_publish_at (min-delay pacing input). */
export async function touchAutomationLastPublish(
  userId: string,
  at = new Date().toISOString()
): Promise<void> {
  const supabase = await db();
  const { data: existing } = await supabase
    .from("automation_rules")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) {
    const { error } = await supabase
      .from("automation_rules")
      .update({ last_publish_at: at, updated_at: at })
      .eq("user_id", userId);
    if (error) throw mapError(error);
  } else {
    const { error } = await supabase
      .from("automation_rules")
      .insert({ user_id: userId, last_publish_at: at, updated_at: at });
    if (error) throw mapError(error);
  }
}
