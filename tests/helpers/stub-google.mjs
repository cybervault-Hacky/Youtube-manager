/**
 * Local Google OAuth + YouTube Data API stub — TEST ONLY.
 *
 * Never imported by application code (src/). Emulates:
 *   POST /token                      authorization_code + refresh_token grants
 *   POST /revoke                     grant revocation (disconnect flow)
 *   GET  /youtube/v3/channels        channels.list?mine=true (avatar + subs)
 *   POST /youtube/v3/comments        comments.insert (reply posting)
 *
 * The app points at it via YOUTUBE_OAUTH_TOKEN_URL / YOUTUBE_API_BASE_URL —
 * the consent screen URL (accounts.google.com) is never overridden, so tests
 * assert it separately. State of the world is exposed via `_state` for
 * assertions (rotating tokens, forced failures, revocation log).
 */
import http from "node:http";
import crypto from "node:crypto";

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? Object.fromEntries(new URLSearchParams(data)) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const CHANNELS = [
  {
    id: "UC_alpha_111111111111111111111",
    snippet: {
      title: "Alpha Experiments",
      customUrl: "@alphaexperiments",
      thumbnails: {
        default: { url: "https://i.ytimg.com/vi/alpha/default.jpg" },
        high: { url: "https://i.ytimg.com/vi/alpha/hqdefault.jpg" },
      },
    },
    statistics: { subscriberCount: "125000", hiddenSubscriberCount: false },
  },
  {
    id: "UC_bravo_22222222222222222222",
    snippet: {
      title: "Bravo Clips",
      customUrl: "@bravoclips",
      thumbnails: {
        default: { url: "https://i.ytimg.com/vi/bravo/default.jpg" },
      },
    },
    statistics: { subscriberCount: "0", hiddenSubscriberCount: true },
  },
];

/* Uploads playlists per channel (comment sync fixtures). */
const CHANNEL_UPLOADS = {
  UC_alpha_111111111111111111111: {
    playlistId: "UU_alpha_111111111111111111111",
    videos: [
      { id: "vid_alpha_1", title: "I Built an AI Agent in 24 Hours", publishedAt: "2026-12-15T10:00:00Z" },
      { id: "vid_alpha_2", title: "My Full Studio Setup for 2026", publishedAt: "2026-12-10T09:00:00Z" },
    ],
  },
  // Bravo has no uploads playlist → app reports "nothing to sync" honestly.
};

/* Comment threads per video. `replies` is the full list; commentThreads.list
 * embeds only the first one (like Google truncates), forcing the app to fetch
 * the rest via comments.list?parentId= — exercising reply retrieval. */
const THREADS = {
  vid_alpha_1: [
    {
      id: "yt_c_question",
      author: "Curious Casey",
      handle: "@curiouscasey",
      text: "What mic are you using in this video? The audio is crystal clear.",
      likes: 12,
      publishedAt: "2026-12-16T08:00:00Z",
      replies: [
        { id: "yt_r_1a", author: "Alpha Experiments", text: "It's the Shure SM7B — link in the description!", likes: 3, publishedAt: "2026-12-16T09:00:00Z" },
      ],
    },
    {
      id: "yt_c_positive",
      author: "Huge Fan",
      handle: "@hugefan",
      text: "This editing style is insane, keep up the amazing work!",
      likes: 40,
      publishedAt: "2026-12-16T10:00:00Z",
      replies: [],
    },
    {
      id: "yt_c_spam",
      author: "Spammy Sam",
      handle: "@spammysam",
      text: "BUY CHEAP FOLLOWERS AT spam.example NOW!!!",
      likes: 0,
      publishedAt: "2026-12-16T11:00:00Z",
      replies: [
        { id: "yt_r_s1", author: "Alpha Experiments", text: "Reported.", likes: 5, publishedAt: "2026-12-16T12:00:00Z" },
        { id: "yt_r_s2", author: "Real Viewer", text: "Obvious spam lol", likes: 1, publishedAt: "2026-12-16T12:30:00Z" },
        { id: "yt_r_s3", author: "Another Viewer", text: "Scam alert", likes: 0, publishedAt: "2026-12-16T13:00:00Z" },
        { id: "yt_r_s4", author: "Mod", text: "User banned", likes: 2, publishedAt: "2026-12-16T14:00:00Z" },
      ],
    },
  ],
  vid_alpha_2: [
    {
      id: "yt_c_negative",
      author: "Grumpy Greg",
      handle: "@grumpygreg",
      text: "This was a waste of time, the audio was terrible honestly.",
      likes: 7,
      publishedAt: "2026-12-11T18:00:00Z",
      replies: [],
    },
  ],
};

function mapCommentSnippet(c) {
  return {
    authorDisplayName: c.author,
    authorChannelId: { value: `UC_${c.author.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20)}` },
    textDisplay: c.text,
    textOriginal: c.text,
    likeCount: c.likes,
    publishedAt: c.publishedAt,
  };
}

export function createStubGoogle() {
  const codes = new Map(); // auth code -> { clientId, redirectUri, codeChallenge? }
  const refreshTokens = new Map(); // refresh -> { clientId }
  const accessTokens = new Map(); // access -> { clientId, refresh }
  const revoked = []; // tokens passed to /revoke
  const commentsPosted = [];
  let failChannels = false; // force channels.list failure
  let expireAccess = false; // next token issue gets tiny expiry / existing ones invalid
  let requireRefresh = false; // access tokens are rejected until refreshed
  let quotaExceeded = false; // every Data API GET answers 403 quotaExceeded
  let commentsDisabled = false; // commentThreads.list answers 403 commentDisabled
  const requests = []; // log of { path, query } for assertions

  function issueTokens(clientId, withRefresh) {
    const access = `yt_at_${crypto.randomBytes(12).toString("hex")}`;
    const refresh = withRefresh ? `yt_rt_${crypto.randomBytes(12).toString("hex")}` : undefined;
    accessTokens.set(access, { clientId, refresh });
    if (refresh) refreshTokens.set(refresh, { clientId });
    return {
      access_token: access,
      token_type: "Bearer",
      expires_in: expireAccess ? 1 : 3600,
      ...(refresh ? { refresh_token: refresh } : {}),
      scope: "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl",
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;

      /* ── token endpoint ── */
      if (req.method === "POST" && path === "/token") {
        const body = await readBody(req);
        if (body.grant_type === "authorization_code") {
          const record = codes.get(body.code);
          if (
            !record ||
            record.clientId !== body.client_id ||
            record.redirectUri !== body.redirect_uri ||
            (record.codeChallenge &&
              record.codeChallenge !== crypto.createHash("sha256").update(body.code_verifier ?? "").digest("base64url"))
          ) {
            return json(res, 400, {
              error: "invalid_grant",
              error_description: "Bad code or code_verifier.",
            });
          }
          codes.delete(body.code);
          return json(res, 200, { ...issueTokens(body.client_id, true), expires_in: 3600 });
        }
        if (body.grant_type === "refresh_token") {
          const record = refreshTokens.get(body.refresh_token);
          if (!record || record.clientId !== body.client_id) {
            return json(res, 400, {
              error: "invalid_grant",
              error_description: "Refresh token revoked or expired.",
            });
          }
          if (revoked.includes(body.refresh_token)) {
            return json(res, 400, { error: "invalid_grant", error_description: "Revoked." });
          }
          // Google-style rotation: a new refresh token is issued; the previous
          // one keeps working (matches Google's behaviour for web clients).
          const rotated = `yt_rt_${crypto.randomBytes(12).toString("hex")}`;
          refreshTokens.set(rotated, { clientId: body.client_id });
          const access = `yt_at_${crypto.randomBytes(12).toString("hex")}`;
          accessTokens.set(access, { clientId: body.client_id, refresh: rotated });
          requireRefresh = false;
          return json(res, 200, {
            access_token: access,
            token_type: "Bearer",
            expires_in: 3600,
            refresh_token: rotated,
            scope: "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl",
          });
        }
        return json(res, 400, { error: "unsupported_grant_type" });
      }

      /* ── revocation ── */
      if (req.method === "POST" && path === "/revoke") {
        const body = await readBody(req);
        revoked.push(body.token);
        refreshTokens.delete(body.token);
        for (const [access, rec] of accessTokens) {
          if (rec.refresh === body.token || access === body.token) accessTokens.delete(access);
        }
        return json(res, 200, {});
      }

      /* ── YouTube Data API (GET reads) ── */
      if (req.method === "GET" && path.startsWith("/youtube/v3/")) {
        const auth = req.headers.authorization || "";
        const access = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!accessTokens.has(access)) {
          return json(res, 401, { error: { code: 401, message: "Invalid credentials" } });
        }
        if (requireRefresh) {
          return json(res, 401, { error: { code: 401, message: "Expired" } });
        }
        requests.push({ path, query: Object.fromEntries(url.searchParams) });

        const resource = path.slice("/youtube/v3/".length);

        if (quotaExceeded) {
          return json(res, 403, {
            error: {
              code: 403,
              message: "The request cannot be completed because you have exceeded your quota.",
              errors: [{ reason: "quotaExceeded", message: "quotaExceeded" }],
            },
          });
        }

        if (resource === "channels") {
          if (failChannels) {
            return json(res, 500, { error: { code: 500, message: "Backend error" } });
          }
          const idParam = url.searchParams.get("id");
          if (idParam) {
            // channels.list?id=…&part=contentDetails (sync path)
            const uploads = CHANNEL_UPLOADS[idParam];
            return json(res, 200, {
              kind: "youtube#channelListResponse",
              items: uploads
                ? [
                    {
                      id: idParam,
                      contentDetails: { uploadsPlaylistId: uploads.playlistId },
                    },
                  ]
                : [],
            });
          }
          if (url.searchParams.get("mine") !== "true") {
            return json(res, 400, { error: { code: 400, message: "mine=true or id required" } });
          }
          return json(res, 200, { kind: "youtube#channelListResponse", items: CHANNELS });
        }

        if (resource === "playlistItems") {
          const playlistId = url.searchParams.get("playlistId") ?? "";
          const uploads = Object.values(CHANNEL_UPLOADS).find((u) => u.playlistId === playlistId);
          const max = Number(url.searchParams.get("maxResults") ?? 5);
          const items = (uploads?.videos ?? []).slice(0, max).map((v) => ({
            snippet: {
              title: v.title,
              resourceId: { videoId: v.id },
              publishedAt: v.publishedAt,
            },
            contentDetails: { videoId: v.id, videoPublishedAt: v.publishedAt },
          }));
          return json(res, 200, { kind: "youtube#playlistItemListResponse", items });
        }

        if (resource === "commentThreads") {
          if (commentsDisabled) {
            return json(res, 403, {
              error: {
                code: 403,
                message: "The video comments are disabled.",
                errors: [{ reason: "commentsDisabled", message: "commentsDisabled" }],
              },
            });
          }
          const videoId = url.searchParams.get("videoId") ?? "";
          const threads = (THREADS[videoId] ?? []).map((thread) => ({
            id: thread.id,
            snippet: {
              totalReplyCount: thread.replies.length,
              topLevelComment: {
                id: thread.id,
                snippet: mapCommentSnippet(thread),
              },
            },
            replies:
              thread.replies.length > 0
                ? {
                    comments: thread.replies.slice(0, 1).map((r) => ({
                      id: r.id,
                      snippet: { ...mapCommentSnippet(r), parentId: thread.id },
                    })),
                  }
                : undefined,
          }));
          return json(res, 200, {
            kind: "youtube#commentThreadListResponse",
            items: threads,
          });
        }

        if (resource === "comments") {
          // comments.list?parentId=… — full reply thread (single page).
          const parentId = url.searchParams.get("parentId") ?? "";
          const thread = Object.values(THREADS)
            .flat()
            .find((th) => th.id === parentId);
          const items = (thread?.replies ?? []).map((r) => ({
            id: r.id,
            snippet: { ...mapCommentSnippet(r), parentId: thread.id },
          }));
          return json(res, 200, { kind: "youtube#commentListResponse", items });
        }
      }

      if (req.method === "POST" && path === "/youtube/v3/comments") {
        const auth = req.headers.authorization || "";
        const access = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        const record = accessTokens.get(access);
        if (!record) {
          return json(res, 401, { error: { code: 401, message: "Invalid credentials" } });
        }
        if (requireRefresh) {
          return json(res, 401, { error: { code: 401, message: "Expired" } });
        }
        const body = JSON.parse((await readBodyRaw(req)) || "{}");
        commentsPosted.push({
          parentId: body?.snippet?.parentId,
          text: body?.snippet?.textOriginal,
        });
        return json(res, 201, { id: `ytcomment_${commentsPosted.length}`, snippet: body.snippet });
      }

      return json(res, 404, { error: { code: 404, message: `stub: ${path}` } });
    } catch (err) {
      console.error("[stub-google]", err);
      json(res, 500, { error: { code: 500, message: String(err?.message ?? err) } });
    }
  });

  function readBodyRaw(req) {
    return new Promise((resolve, reject) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data));
      req.on("error", reject);
    });
  }

  return {
    server,
    _state: {
      codes,
      refreshTokens,
      accessTokens,
      revoked,
      commentsPosted,
      /** Mutable thread fixtures — tests push fresh comments here. */
      THREADS,
      get failChannels() {
        return failChannels;
      },
      set failChannels(v) {
        failChannels = v;
      },
      get requireRefresh() {
        return requireRefresh;
      },
      set requireRefresh(v) {
        requireRefresh = v;
      },
      get expireAccess() {
        return expireAccess;
      },
      set expireAccess(v) {
        expireAccess = v;
      },
      get quotaExceeded() {
        return quotaExceeded;
      },
      set quotaExceeded(v) {
        quotaExceeded = v;
      },
      get commentsDisabled() {
        return commentsDisabled;
      },
      set commentsDisabled(v) {
        commentsDisabled = v;
      },
      requests,
    },
    /** Test hook: pre-seed an authorization code as Google would after consent. */
    issueAuthCode({ clientId, redirectUri, codeChallenge }) {
      const code = `gc_${crypto.randomBytes(16).toString("hex")}`;
      codes.set(code, { clientId, redirectUri, codeChallenge });
      return code;
    },
    listen(port) {
      return new Promise((resolve) => {
        server.listen(port, "127.0.0.1", () => resolve(`http://127.0.0.1:${port}`));
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
