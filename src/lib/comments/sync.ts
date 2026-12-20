import "server-only";
import { recordActivity } from "@/lib/db/activity";
import { listChannels, upsertSyncedComments } from "@/lib/db/queries";
import type { Channel, ExistingReply } from "@/lib/db/types";
import {
  YouTubeApiError,
  fetchCommentThreads,
  fetchRecentVideos,
  fetchThreadReplies,
  fetchUploadsPlaylistId,
} from "@/lib/youtube/data";
import { getFreshAccessToken, YouTubeAuthError } from "@/lib/youtube/tokens";

/**
 * Synchronizes real YouTube comments into Supabase.
 *
 * Per connected OAuth channel:
 *   uploads playlist → newest videos → commentThreads.list (paged) →
 *   replies (embedded + comments.list when truncated) → upsert.
 *
 * Every record is a real YouTube comment (preview=false). Upserts are keyed
 * on (user_id, youtube_comment_id), so re-syncing refreshes mutable fields
 * and never duplicates or resets a comment's workflow state.
 */

export interface SyncChannelResult {
  channelId: string;
  channelTitle: string;
  videos: number;
  threads: number;
  newComments: number;
  updatedComments: number;
  repliesFetched: number;
  notes: { level: "info" | "error"; message: string }[];
}

export interface SyncSummary {
  results: SyncChannelResult[];
  totals: {
    channels: number;
    videos: number;
    threads: number;
    newComments: number;
    updatedComments: number;
    repliesFetched: number;
  };
  /** True when at least one channel hit the daily API quota. */
  quotaExceeded: boolean;
}

/** Deterministic avatar hue from the commenter's channel id (0–360). */
function hueFor(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return hash % 360;
}

/** YouTube display names already include the @handle when the user has one. */
function deriveHandle(author: string): string {
  return author.startsWith("@") ? author.slice(0, 80) : "";
}

export async function syncAllComments(
  userId: string,
  opts: { maxVideos?: number } = {}
): Promise<SyncSummary> {
  const maxVideos = Math.min(25, Math.max(1, Math.floor(opts.maxVideos ?? 10)));
  const channels = (await listChannels(userId)).filter(
    (c: Channel) => c.source === "oauth" && c.status === "connected" && c.youtubeId
  );

  const results: SyncChannelResult[] = [];
  let quotaExceeded = false;

  for (const channel of channels) {
    const result: SyncChannelResult = {
      channelId: channel.id,
      channelTitle: channel.title,
      videos: 0,
      threads: 0,
      newComments: 0,
      updatedComments: 0,
      repliesFetched: 0,
      notes: [],
    };

    try {
      await syncChannel(userId, channel, maxVideos, result);
    } catch (err) {
      if (err instanceof YouTubeAuthError) {
        result.notes.push({ level: "error", message: err.message });
      } else if (err instanceof YouTubeApiError) {
        if (err.reason === "quota") quotaExceeded = true;
        result.notes.push({ level: "error", message: err.message });
      } else {
        result.notes.push({
          level: "error",
          message: `Sync failed for ${channel.title}: ${(err as Error).message}`,
        });
      }
    }

    results.push(result);
  }

  const totals = results.reduce(
    (acc, r) => ({
      channels: acc.channels + 1,
      videos: acc.videos + r.videos,
      threads: acc.threads + r.threads,
      newComments: acc.newComments + r.newComments,
      updatedComments: acc.updatedComments + r.updatedComments,
      repliesFetched: acc.repliesFetched + r.repliesFetched,
    }),
    { channels: 0, videos: 0, threads: 0, newComments: 0, updatedComments: 0, repliesFetched: 0 }
  );

  if (totals.channels > 0) {
    await recordActivity(
      userId,
      "comment.sync",
      `Comments synced (${totals.newComments} new, ${totals.updatedComments} updated)`,
      `${totals.videos} video${totals.videos === 1 ? "" : "s"} · ${totals.threads} thread${
        totals.threads === 1 ? "" : "s"
      }${quotaExceeded ? " · quota exhausted" : ""}`
    );
  }

  return { results, totals, quotaExceeded };
}

async function syncChannel(
  userId: string,
  channel: Channel,
  maxVideos: number,
  result: SyncChannelResult
): Promise<void> {
  const token = await getFreshAccessToken(userId, channel.id);

  const uploadsPlaylist = await fetchUploadsPlaylistId(token, channel.youtubeId!);
  if (!uploadsPlaylist) {
    result.notes.push({
      level: "info",
      message: `${channel.title} has no uploads playlist — nothing to sync.`,
    });
    return;
  }

  const videos = await fetchRecentVideos(token, uploadsPlaylist, maxVideos);
  result.videos = videos.length;

  // Batch of synced rows, flushed per video to bound memory.
  for (const video of videos) {
    let threads;
    try {
      threads = await fetchCommentThreads(token, video.videoId, {
        maxResults: 100,
        maxPages: 2,
      });
    } catch (err) {
      if (err instanceof YouTubeApiError && err.reason === "comments_disabled") {
        result.notes.push({ level: "info", message: `Comments are disabled on “${video.title}”.` });
        continue;
      }
      if (err instanceof YouTubeApiError && err.reason === "quota") throw err;
      if (err instanceof YouTubeApiError && err.reason === "auth") throw err;
      result.notes.push({
        level: "error",
        message: `Could not read comments on “${video.title}”: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    result.threads += threads.length;

    const rows = [];
    for (const thread of threads) {
      // Retrieve the full reply list when the thread embeds fewer replies
      // than YouTube reports ("retrieve existing replies where available").
      let replies = thread.replies;
      if (thread.replyCount > thread.replies.length) {
        try {
          const fetched = await fetchThreadReplies(token, thread.id, {
            maxPages: 3,
            maxResults: 100,
          });
          if (fetched.length > replies.length) replies = fetched;
        } catch {
          // Keep the embedded replies — a truncated thread beats a failed sync.
          result.notes.push({
            level: "info",
            message: `Some replies on a comment could not be fetched (continuing).`,
          });
        }
      }

      const existingReplies: ExistingReply[] = replies.slice(0, 100).map((r) => ({
        id: r.id,
        author: r.author,
        text: r.text,
        publishedAt: r.publishedAt ?? "",
        likes: r.likes,
      }));

      rows.push({
        youtubeCommentId: thread.comment.id,
        channelId: channel.id,
        videoId: video.videoId,
        videoTitle: video.title,
        author: thread.comment.author,
        authorHandle: deriveHandle(thread.comment.author),
        authorChannelId: thread.comment.authorChannelId,
        avatarHue: hueFor(thread.comment.authorChannelId ?? thread.comment.id),
        text: thread.comment.text,
        likes: thread.comment.likes,
        publishedAt: thread.comment.publishedAt,
        existingReplies,
      });
    }

    if (rows.length > 0) {
      const upserted = await upsertSyncedComments(userId, rows);
      result.newComments += upserted.inserted;
      result.updatedComments += upserted.updated;
      result.repliesFetched += upserted.repliesFetched;
    }
  }
}
