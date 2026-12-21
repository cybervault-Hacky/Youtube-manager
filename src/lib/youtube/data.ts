import "server-only";
import { apiBase } from "@/lib/youtube/oauth";

/**
 * Read-side YouTube Data API v3 helpers used by comment synchronization:
 * uploads playlist → recent videos → comment threads (with replies).
 *
 * All calls are server-side with a bearer token obtained through
 * getFreshAccessToken; no key material ever reaches the client. Errors are
 * classified so the UI can distinguish quota exhaustion, disabled comments,
 * auth problems and plain network failures.
 */

export type YouTubeErrorReason =
  | "quota"
  | "auth"
  | "comments_disabled"
  | "rate_limit"
  | "not_found"
  | "network"
  | "server";

export class YouTubeApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly reason: YouTubeErrorReason
  ) {
    super(message);
    this.name = "YouTubeApiError";
  }
}

async function ytGet<T>(
  path: string,
  accessToken: string,
  params: Record<string, string>
): Promise<T> {
  const url = new URL(`${apiBase()}/youtube/v3/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new YouTubeApiError(
      "Could not reach YouTube — check the network and try again.",
      0,
      "network"
    );
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: number; message?: string; errors?: { reason?: string }[] };
    } | null;
    const reason = body?.error?.errors?.[0]?.reason ?? "";
    const message = body?.error?.message ?? `HTTP ${res.status}`;

    if (res.status === 401) {
      throw new YouTubeApiError(
        "YouTube rejected the stored credentials — reconnect the channel.",
        401,
        "auth"
      );
    }
    if (res.status === 429) {
      throw new YouTubeApiError(
        "YouTube is rate-limiting requests right now — wait a moment and retry.",
        429,
        "rate_limit"
      );
    }
    if (res.status === 403 && /quota/i.test(reason)) {
      throw new YouTubeApiError(
        "The YouTube Data API quota for this project is exhausted for today. Quota resets at midnight Pacific time.",
        403,
        "quota"
      );
    }
    if (res.status === 403 && /comment/i.test(reason)) {
      throw new YouTubeApiError(
        "Comments are disabled for this video.",
        403,
        "comments_disabled"
      );
    }
    if (res.status === 404) {
      throw new YouTubeApiError("Video or playlist not found.", 404, "not_found");
    }
    if (res.status >= 500) {
      throw new YouTubeApiError(
        `YouTube is having temporary issues (HTTP ${res.status}).`,
        res.status,
        "server"
      );
    }
    throw new YouTubeApiError(
      `YouTube rejected the request (HTTP ${res.status}): ${message.slice(0, 160)}`,
      res.status,
      res.status === 403 ? "quota" : "server"
    );
  }

  return (await res.json()) as T;
}

/* ── uploads playlist ─────────────────────────────────────────────────────── */

/** Resolves a channel's uploads playlist id (contentDetails.uploadsPlaylistId). */
export async function fetchUploadsPlaylistId(
  accessToken: string,
  youtubeChannelId: string
): Promise<string | null> {
  const data = await ytGet<{ items?: { contentDetails?: { uploadsPlaylistId?: string } }[] }>(
    "channels",
    accessToken,
    { part: "contentDetails", id: youtubeChannelId }
  );
  return data.items?.[0]?.contentDetails?.uploadsPlaylistId ?? null;
}

/* ── recent videos ────────────────────────────────────────────────────────── */

export interface YouTubeVideoRef {
  videoId: string;
  title: string;
  publishedAt: string | null;
}

/** Newest `maxResults` videos from the channel's uploads playlist. */
export async function fetchRecentVideos(
  accessToken: string,
  playlistId: string,
  maxResults: number
): Promise<YouTubeVideoRef[]> {
  const data = await ytGet<{
    items?: {
      snippet?: {
        title?: string;
        resourceId?: { videoId?: string };
        publishedAt?: string;
      };
      contentDetails?: { videoId?: string; videoPublishedAt?: string };
    }[];
  }>("playlistItems", accessToken, {
    part: "snippet,contentDetails",
    playlistId,
    maxResults: String(Math.min(50, Math.max(1, maxResults))),
  });

  return (data.items ?? [])
    .map((item) => {
      const videoId =
        item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId ?? null;
      return videoId
        ? {
            videoId,
            title: item.snippet?.title ?? "Untitled video",
            publishedAt:
              item.contentDetails?.videoPublishedAt ?? item.snippet?.publishedAt ?? null,
          }
        : null;
    })
    .filter((v): v is YouTubeVideoRef => v !== null);
}

/* ── comment threads ──────────────────────────────────────────────────────── */

export interface YouTubeThreadComment {
  id: string;
  author: string;
  authorChannelId: string | null;
  text: string;
  publishedAt: string | null;
  likes: number;
  parentId: string | null;
}

export interface YouTubeThread {
  id: string;
  replyCount: number;
  comment: YouTubeThreadComment;
  replies: YouTubeThreadComment[];
}

function mapCommentItem(item: {
  id?: string;
  snippet?: {
    authorDisplayName?: string;
    authorChannelId?: { value?: string };
    textDisplay?: string;
    textOriginal?: string;
    parentId?: string;
    likeCount?: number;
    publishedAt?: string;
  };
}): YouTubeThreadComment | null {
  if (!item.id || !item.snippet) return null;
  const text = (item.snippet.textOriginal ?? item.snippet.textDisplay ?? "")
    .replace(/<[^>]*>/g, "")
    .trim();
  if (!text) return null;
  return {
    id: item.id,
    author: (item.snippet.authorDisplayName ?? "YouTube user").slice(0, 120),
    authorChannelId: item.snippet.authorChannelId?.value ?? null,
    text: text.slice(0, 5000),
    publishedAt: item.snippet.publishedAt ?? null,
    likes: Number(item.snippet.likeCount ?? 0),
    parentId: item.snippet.parentId ?? null,
  };
}

/**
 * Comment threads for one video (top-level comments + the replies YouTube
 * embeds in the thread), paged through `pageToken` up to `maxPages`.
 */
export async function fetchCommentThreads(
  accessToken: string,
  videoId: string,
  opts: { maxResults?: number; maxPages?: number } = {}
): Promise<YouTubeThread[]> {
  const maxPages = opts.maxPages ?? 1;
  const threads: YouTubeThread[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string> = {
      part: "snippet,replies",
      videoId,
      maxResults: String(Math.min(100, Math.max(1, opts.maxResults ?? 100))),
      order: "time",
      textFormat: "plainText",
    };
    if (pageToken) params.pageToken = pageToken;

    const data = await ytGet<{
      items?: {
        id?: string;
        snippet?: {
          totalReplyCount?: number;
          topLevelComment?: Parameters<typeof mapCommentItem>[0];
        };
        replies?: { comments?: Parameters<typeof mapCommentItem>[0][] };
      }[];
      nextPageToken?: string;
    }>("commentThreads", accessToken, params);

    for (const item of data.items ?? []) {
      if (!item.id) continue;
      const comment = mapCommentItem(item.snippet?.topLevelComment ?? {});
      if (!comment) continue;
      const embedded = (item.replies?.comments ?? [])
        .map(mapCommentItem)
        .filter(
          (r): r is YouTubeThreadComment => r !== null && r.id !== comment.id
        );
      threads.push({
        id: item.id,
        replyCount: Number(item.snippet?.totalReplyCount ?? embedded.length),
        comment,
        replies: embedded,
      });
    }

    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return threads;
}

/**
 * Full reply list for a thread when YouTube's embedded replies are truncated
 * (comments.list?parentId=…, paged). Cap keeps quota use bounded.
 */
export async function fetchThreadReplies(
  accessToken: string,
  threadId: string,
  opts: { maxPages?: number; maxResults?: number } = {}
): Promise<YouTubeThreadComment[]> {
  const maxPages = opts.maxPages ?? 3;
  const replies: YouTubeThreadComment[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string> = {
      part: "snippet",
      parentId: threadId,
      maxResults: String(Math.min(100, Math.max(1, opts.maxResults ?? 100))),
      textFormat: "plainText",
    };
    if (pageToken) params.pageToken = pageToken;

    const data = await ytGet<{
      items?: Record<string, unknown>[];
      nextPageToken?: string;
    }>("comments", accessToken, params);

    for (const item of data.items ?? []) {
      const mapped = mapCommentItem(item as Parameters<typeof mapCommentItem>[0]);
      if (mapped) replies.push(mapped);
    }

    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return replies;
}
