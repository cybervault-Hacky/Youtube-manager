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

export function createStubGoogle() {
  const codes = new Map(); // auth code -> { clientId, redirectUri, codeChallenge? }
  const refreshTokens = new Map(); // refresh -> { clientId }
  const accessTokens = new Map(); // access -> { clientId, refresh }
  const revoked = []; // tokens passed to /revoke
  const commentsPosted = [];
  let failChannels = false; // force channels.list failure
  let expireAccess = false; // next token issue gets tiny expiry / existing ones invalid
  let requireRefresh = false; // access tokens are rejected until refreshed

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

      /* ── YouTube Data API ── */
      if (path === "/youtube/v3/channels") {
        const auth = req.headers.authorization || "";
        const access = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!accessTokens.has(access)) {
          return json(res, 401, { error: { code: 401, message: "Invalid credentials" } });
        }
        if (failChannels) {
          return json(res, 500, { error: { code: 500, message: "Backend error" } });
        }
        if (url.searchParams.get("mine") !== "true") {
          return json(res, 400, { error: { code: 400, message: "mine=true required" } });
        }
        return json(res, 200, { kind: "youtube#channelListResponse", items: CHANNELS });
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
