/**
 * YouTube OAuth integration test — runs the REAL production build twice:
 *
 *   Pass 1 (no Google credentials):  /api/youtube/config reports not_configured,
 *     /api/youtube/oauth/url answers an honest 400 (never a fake URL).
 *   Pass 2 (credentials + local Google/YouTube API stub):
 *     - consent URL points at Google's official screen with the minimal scope set
 *     - CSRF state validation (missing, tampered, and cross-user state rejected)
 *     - full callback: code exchange → channel import (name/avatar/ID/subs,
 *       hidden counts) → tokens stored AES-256-GCM encrypted
 *     - reply posting with automatic refresh-token rotation
 *     - disconnect revokes the grant at Google and cascades local records
 *     - honest failure banners (declined, bad code, API outage)
 *     - no client secret in client bundles
 *
 * Google endpoints are pointed at tests/helpers/stub-google.mjs via test-only
 * env overrides; the consent screen URL itself stays accounts.google.com.
 *
 * Run: npm run test:youtube
 */
import { spawn, spawnSync } from "node:child_process";
import { createDecipheriv, createHmac, randomUUID, scryptSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStubGoogle } from "./helpers/stub-google.mjs";
import { createStubSupabase } from "./helpers/stub-supabase.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_PORT = 3100;
const SUPABASE_STUB_PORT = 3999;
const GOOGLE_STUB_PORT = 4001;
const APP = `http://127.0.0.1:${APP_PORT}`;
const DIST = ".next-test";

const AUTH_SECRET = "youtube-oauth-test-secret-0123456789";
const CLIENT_ID = "test-client-id.apps.googleusercontent.com";
const CLIENT_SECRET = "test-youtube-secret-do-not-leak";

let passed = 0;
let failed = 0;
const ok = (l) => {
  passed++;
  console.log(`  ok   ${l}`);
};
const fail = (l, d = "") => {
  failed++;
  console.error(`  FAIL ${l}${d ? ` — ${d}` : ""}`);
};
const assert = (c, l, d) => (c ? ok(l) : fail(l, d));

/* ── helpers ────────────────────────────────────────────────────────────── */

function applySetCookie(res, jar) {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const [pair, ...attrs] = c.split(";");
    const eq = pair.indexOf("=");
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    const expired =
      value === "" ||
      attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a)) ||
      /max-age=0/i.test(c);
    if (expired) delete jar[name];
    else jar[name] = value;
  }
}
const cookieHeader = (jar) =>
  Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");

async function req(pathname, { method = "GET", body, jar, redirect = "follow", headers = {} } = {}) {
  const res = await fetch(`${APP}${pathname}`, {
    method,
    redirect,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(jar && Object.keys(jar).length ? { cookie: cookieHeader(jar) } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (jar) applySetCookie(res, jar);
  return res;
}

async function jsonReq(pathname, opts) {
  const res = await req(pathname, opts);
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-json */
  }
  return { res, data };
}

/** Mirrors src/lib/crypto.ts so the test can prove tokens are ciphertext. */
function decryptBlob(blob, secret) {
  const key = scryptSync(secret, "aym-field-encryption", 32);
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"));
  d.setAuthTag(Buffer.from(blob.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(blob.data, "base64")), d.final()]).toString("utf8");
}

const signState = (payload) => createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");

function pidsListeningOn(port) {
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  const inodes = new Set();
  for (const file of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let content;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of content.split("\n").slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 10) continue;
      const localPort = (cols[1].split(":")[1] || "").toUpperCase();
      if (localPort === hex && cols[3] === "0A") inodes.add(cols[9]);
    }
  }
  if (!inodes.size) return [];
  const pids = [];
  for (const entry of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      for (const fd of fs.readdirSync(`/proc/${entry}/fd`)) {
        let link;
        try {
          link = fs.readlinkSync(`/proc/${entry}/fd/${fd}`);
        } catch {
          continue;
        }
        const inode = link.replace(/^socket:\[/, "").replace(/\]$/, "");
        if (inodes.has(inode)) {
          pids.push(Number(entry));
          break;
        }
      }
    } catch {
      /* vanished */
    }
  }
  return pids;
}

async function freePort(port, timeoutMs = 10000) {
  const start = Date.now();
  for (;;) {
    const pids = pidsListeningOn(port);
    if (!pids.length) return;
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* dead */
      }
    }
    if (Date.now() - start > timeoutMs) throw new Error(`port ${port} still busy`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

async function waitForHttp(url, timeoutMs = 60000) {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      /* not up */
    }
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${url}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

const children = [];
function spawnServer(env) {
  const child = spawn("npx", ["next", "start", "-p", String(APP_PORT)], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  child.stdout.on("data", () => {});
  child.stderr.on("data", (d) => process.stderr.write(`[next] ${d}`));
  children.push(child);
  return child;
}

function killChildren() {
  for (const c of children) {
    if (!c.pid) continue;
    try {
      process.kill(-c.pid, "SIGTERM");
    } catch {
      /* dead */
    }
  }
  children.length = 0;
}

async function stopServer() {
  killChildren();
  await freePort(APP_PORT);
}

process.on("exit", () => {
  killChildren();
  try {
    const hex = APP_PORT.toString(16).toUpperCase().padStart(4, "0");
    void hex;
  } catch {
    /* ignore */
  }
});

/* ── main ───────────────────────────────────────────────────────────────── */

async function main() {
  console.log("── starting stubs ──────────────────────────────────────────────");
  const supaStub = createStubSupabase({ autoconfirm: true });
  await supaStub.listen(SUPABASE_STUB_PORT);
  const googleStub = createStubGoogle();
  await googleStub.listen(GOOGLE_STUB_PORT);

  const baseEnv = {
    NODE_ENV: "production",
    NEXT_DIST_DIR: DIST,
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${SUPABASE_STUB_PORT}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "stub-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "stub-service-role-key",
    AUTH_SECRET,
    SITE_URL: APP,
    AUTOMATION_TICK_MS: "0",
  };

  try {
    console.log("── building production bundle (.next-test) ────────────────────");
    const build = spawnSync("npx", ["next", "build"], {
      cwd: ROOT,
      env: { ...process.env, ...baseEnv },
      encoding: "utf8",
      timeout: 300000,
    });
    if (build.status !== 0) {
      console.error(build.stdout?.slice(-4000));
      console.error(build.stderr?.slice(-4000));
      throw new Error(`next build failed (${build.status})`);
    }
    console.log("  build ok");

    /* ══ PASS 1: no Google credentials ═══════════════════════════════════ */
    console.log("── pass 1: unconfigured Google OAuth ─────────────────────────");
    await freePort(APP_PORT);
    spawnServer(baseEnv);
    await waitForHttp(`${APP}/login`);

    const cfg = await jsonReq("/api/youtube/config");
    assert(
      cfg.res.status === 200 && cfg.data.configured === false,
      "config reports configured:false without credentials",
      JSON.stringify(cfg.data)
    );
    assert(
      Array.isArray(cfg.data.scopes) && cfg.data.scopes.length === 2,
      "config still advertises the minimal scope list"
    );

    const anonUrl = await jsonReq("/api/youtube/oauth/url");
    assert(anonUrl.res.status === 401, `oauth/url requires a session (got ${anonUrl.res.status})`);

    const jar1 = {};
    const reg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar: jar1,
      body: {
        name: "YT Tester",
        email: "yt-tester@example.com",
        password: "ytPass12345",
        confirm: "ytPass12345",
        acceptTerms: true,
      },
    });
    assert(reg.res.status === 201, `register tester → 201 (got ${reg.res.status})`);

    const noCreds = await jsonReq("/api/youtube/oauth/url", { jar: jar1 });
    assert(
      noCreds.res.status === 400 && noCreds.data?.error === "not_configured",
      `oauth/url without credentials → honest 400 not_configured (got ${noCreds.res.status})`,
      JSON.stringify(noCreds.data)
    );
    assert(!noCreds.data?.url, "no fake authorization URL is ever returned");

    /* ══ PASS 2: credentials + Google stub ═══════════════════════════════ */
    console.log("── pass 2: full connect flow against the Google stub ─────────");
    await stopServer();
    spawnServer({
      ...baseEnv,
      YOUTUBE_CLIENT_ID: CLIENT_ID,
      YOUTUBE_CLIENT_SECRET: CLIENT_SECRET,
      YOUTUBE_OAUTH_TOKEN_URL: `http://127.0.0.1:${GOOGLE_STUB_PORT}/token`,
      YOUTUBE_API_BASE_URL: `http://127.0.0.1:${GOOGLE_STUB_PORT}`,
    });
    await waitForHttp(`${APP}/login`);

    const jar = {};
    const login = await jsonReq("/api/auth/login", {
      method: "POST",
      jar,
      body: { email: "yt-tester@example.com", password: "ytPass12345" },
    });
    assert(login.res.status === 200, `login → 200 (got ${login.res.status})`);

    const cfg2 = await jsonReq("/api/youtube/config");
    assert(
      cfg2.res.status === 200 && cfg2.data.configured === true,
      "config reports configured:true with credentials"
    );

    /* 1. consent URL: official screen + minimal scopes */
    const urlRes = await jsonReq("/api/youtube/oauth/url", { jar });
    assert(urlRes.res.status === 200, `oauth/url → 200 (got ${urlRes.res.status})`);
    const consent = new URL(urlRes.data.url);
    assert(
      consent.origin === "https://accounts.google.com" &&
        consent.pathname === "/o/oauth2/v2/auth",
      "redirect targets Google's official consent screen",
      consent.origin + consent.pathname
    );
    assert(consent.searchParams.get("client_id") === CLIENT_ID, "client_id present");
    assert(consent.searchParams.get("response_type") === "code", "authorization code flow");
    assert(consent.searchParams.get("access_type") === "offline", "offline access for refresh token");
    assert(
      (consent.searchParams.get("prompt") ?? "").includes("consent"),
      "consent prompt forces refresh_token issuance"
    );
    const scopes = (consent.searchParams.get("scope") ?? "").split(" ").sort();
    assert(
      JSON.stringify(scopes) ===
        JSON.stringify(
          [
            "https://www.googleapis.com/auth/youtube.readonly",
            "https://www.googleapis.com/auth/youtube.force-ssl",
          ].sort()
        ),
      "exactly the two necessary scopes are requested",
      scopes.join(" ")
    );
    assert(
      consent.searchParams.get("redirect_uri") === `${APP}/api/youtube/oauth/callback`,
      "redirect_uri is the backend callback",
      consent.searchParams.get("redirect_uri")
    );
    const state = consent.searchParams.get("state");
    assert(Boolean(state), "state parameter present");
    const stateCookie = jar.aym_oauth_state;
    assert(Boolean(stateCookie), "state cookie set (httpOnly, single-use)");
    assert(
      decodeURIComponent(stateCookie ?? "") === state,
      "state param and cookie match (bound together)",
      `${stateCookie} vs ${state}`
    );
    assert(
      !urlRes.data.url.includes(CLIENT_SECRET) && !JSON.stringify(urlRes.data).includes(CLIENT_SECRET),
      "client secret never appears in responses"
    );

    /* 2. state validation */
    const jarNoState = { ...jar };
    delete jarNoState.aym_oauth_state;
    const badState1 = await req(
      `/api/youtube/oauth/callback?code=whatever&state=${state}`,
      { jar: jarNoState, redirect: "manual" } // session, but no state cookie
    );
    assert(
      badState1.status === 307 &&
        (badState1.headers.get("location") ?? "").includes("error=invalid_state"),
      "callback without state cookie → invalid_state",
      badState1.headers.get("location")
    );

    const jarTampered = { ...jar };
    const tampered = await req(
      `/api/youtube/oauth/callback?code=whatever&state=${state}x`,
      { jar: jarTampered, redirect: "manual" }
    );
    assert(
      tampered.status === 307 &&
        (tampered.headers.get("location") ?? "").includes("error=invalid_state"),
      "tampered state signature → invalid_state",
      tampered.headers.get("location")
    );

    // Valid signature, but issued for a DIFFERENT user → must be rejected.
    const foreignPayload = `${randomUUID()}:${Date.now()}:nonce`;
    const foreignState = `${foreignPayload}.${signState(foreignPayload)}`;
    const jarForeign = { ...jar, aym_oauth_state: foreignState };
    const foreign = await req(
      `/api/youtube/oauth/callback?code=whatever&state=${foreignState}`,
      { jar: jarForeign, redirect: "manual" }
    );
    assert(
      foreign.status === 307 &&
        (foreign.headers.get("location") ?? "").includes("error=invalid_state"),
      "cross-user state (valid signature) → invalid_state",
      foreign.headers.get("location")
    );

    /* 3. happy path: exchange → two channels imported */
    const code = googleStub.issueAuthCode({
      clientId: CLIENT_ID,
      redirectUri: `${APP}/api/youtube/oauth/callback`,
    });
    const connected = await req(
      `/api/youtube/oauth/callback?code=${code}&state=${state}`,
      { jar, redirect: "manual" }
    );
    const connectedLoc = connected.headers.get("location") ?? "";
    assert(
      connected.status === 307 && connectedLoc.includes("connected=2"),
      "callback connects both channels from the Google account",
      `${connected.status} ${connectedLoc}`
    );

    const account = await jsonReq("/api/account", { jar });
    const uid = account.data?.user?.id;
    assert(Boolean(uid), "session user id available");

    const channels = await jsonReq("/api/channels", { jar });
    const list = channels.data?.channels ?? [];
    assert(list.length === 2, `two channels stored (got ${list.length})`);
    const alpha = list.find((c) => c.title === "Alpha Experiments");
    const bravo = list.find((c) => c.title === "Bravo Clips");
    assert(Boolean(alpha && bravo), "both channel names imported");
    assert(
      alpha?.youtubeId === "UC_alpha_111111111111111111111",
      "channel ID stored",
      alpha?.youtubeId
    );
    assert(alpha?.handle === "@alphaexperiments", "handle imported");
    assert(alpha?.subscribers === 125000, "subscriber count imported", String(alpha?.subscribers));
    assert(
      alpha?.thumbnailUrl?.startsWith("https://i.ytimg.com/"),
      "channel avatar URL stored",
      alpha?.thumbnailUrl
    );
    assert(alpha?.subscribersHidden === false, "visible subscriber count flagged false");
    assert(
      bravo?.subscribersHidden === true,
      "hidden subscriber count flagged true (never faked as a number)"
    );
    assert(alpha?.source === "oauth" && alpha?.status === "connected", "channel marked connected");

    /* dashboard shows name, avatar, ID, subscribers */
    const dash = await req("/dashboard/channels", { jar });
    const html = await dash.text();
    assert(dash.status === 200, `channels page renders (got ${dash.status})`);
    assert(html.includes("Alpha Experiments"), "channel name displayed");
    assert(html.includes("UC_alpha_111111111111111111111"), "channel ID displayed");
    assert(html.includes("https://i.ytimg.com/vi/alpha/hqdefault.jpg"), "avatar displayed");
    assert(html.includes("125"), "subscriber count displayed");
    assert(html.includes("Hidden"), "hidden subscriber count displayed honestly");

    /* 4. tokens are stored encrypted */
    const atk = supaStub.mintAccessToken(uid);
    assert(Boolean(atk), "test access token minted for REST assertions");
    const restHeaders = {
      apikey: "stub-anon-key",
      authorization: `Bearer ${atk}`,
      "content-type": "application/json",
      prefer: "return=representation",
    };
    const tokensRes = await fetch(
      `http://127.0.0.1:${SUPABASE_STUB_PORT}/rest/v1/oauth_tokens?user_id=eq.${uid}&select=*`,
      { headers: { apikey: "stub-anon-key", authorization: `Bearer ${atk}` } }
    );
    const tokenRows = await tokensRes.json();
    assert(tokenRows.length >= 1, `oauth_tokens rows written (got ${tokenRows.length})`);
    const row = tokenRows[0];
    const blobShape = (b) => b && typeof b === "object" && b.iv && b.tag && b.data;
    assert(blobShape(row.access_token_enc), "access token stored as iv/tag/data ciphertext");
    assert(blobShape(row.refresh_token_enc), "refresh token stored as iv/tag/data ciphertext");
    const rawDump = JSON.stringify(tokenRows);
    assert(
      !rawDump.includes("yt_at_") && !rawDump.includes("yt_rt_"),
      "no plaintext token material anywhere in stored rows"
    );
    const storedAccess = decryptBlob(row.access_token_enc, AUTH_SECRET);
    const storedRefresh = decryptBlob(row.refresh_token_enc, AUTH_SECRET);
    assert(storedAccess.startsWith("yt_at_"), "ciphertext decrypts back to the real token");
    assert(storedRefresh.startsWith("yt_rt_"), "refresh token decrypts correctly");
    assert(
      row.expires_at && Date.parse(row.expires_at) > Date.now(),
      "token expiry persisted for refresh decisions"
    );

    /* 5. reply posting + automatic refresh */
    const seedComment = async (suffix) => {
      const seed = await fetch(
        `http://127.0.0.1:${SUPABASE_STUB_PORT}/rest/v1/comments`,
        {
          method: "POST",
          headers: restHeaders,
          body: JSON.stringify({
            user_id: uid,
            channel_id: alpha.id,
            author: `viewer_${suffix}`,
            author_handle: `@viewer${suffix}`,
            avatar_hue: 200,
            text: `Question ${suffix}?`,
            video_title: "Live stream",
            likes: 3,
            status: "new",
            sentiment: "question",
            preview: false,
            youtube_comment_id: `yc_${suffix}`,
          }),
        }
      );
      const [created] = await seed.json();
      return created.id;
    };

    const c1 = await seedComment("one");
    const send1 = await jsonReq(`/api/comments/${c1}/reply`, {
      method: "POST",
      jar,
      body: { action: "send", text: "Thanks for watching!" },
    });
    assert(send1.res.status === 200, `reply #1 posted → 200 (got ${send1.res.status})`, JSON.stringify(send1.data));
    assert(googleStub._state.commentsPosted.length === 1, "YouTube API received the reply");

    // Force expiry of the stored access token, then send again — the app must
    // trade the refresh token for a new access token (rotation) transparently.
    const patch = await fetch(
      `http://127.0.0.1:${SUPABASE_STUB_PORT}/rest/v1/oauth_tokens?user_id=eq.${uid}&channel_id=eq.${alpha.id}`,
      {
        method: "PATCH",
        headers: restHeaders,
        body: JSON.stringify({ expires_at: new Date(Date.now() - 60_000).toISOString() }),
      }
    );
    assert(patch.status === 200, "test forced token expiry in storage");

    const c2 = await seedComment("two");
    const send2 = await jsonReq(`/api/comments/${c2}/reply`, {
      method: "POST",
      jar,
      body: { action: "send", text: "Glad you liked it!" },
    });
    assert(send2.res.status === 200, `reply #2 after expiry → 200 via refresh (got ${send2.res.status})`, JSON.stringify(send2.data));
    assert(googleStub._state.commentsPosted.length === 2, "second reply reached YouTube");

    const after = await (
      await fetch(
        `http://127.0.0.1:${SUPABASE_STUB_PORT}/rest/v1/oauth_tokens?user_id=eq.${uid}&channel_id=eq.${alpha.id}&select=*`,
        { headers: { apikey: "stub-anon-key", authorization: `Bearer ${atk}` } }
      )
    ).json();
    const newAccess = decryptBlob(after[0].access_token_enc, AUTH_SECRET);
    const newRefresh = decryptBlob(after[0].refresh_token_enc, AUTH_SECRET);
    assert(newAccess !== storedAccess, "rotated access token persisted after refresh");
    assert(newRefresh.startsWith("yt_rt_"), "refresh token persisted after rotation");
    assert(
      googleStub._state.accessTokens.has(newAccess),
      "persisted access token is the one the stub issued"
    );

    /* 6. disconnect revokes at Google and cascades locally */
    const del = await jsonReq(`/api/channels/${alpha.id}`, { method: "DELETE", jar });
    assert(del.res.status === 200, `disconnect → 200 (got ${del.res.status})`, JSON.stringify(del.data));
    assert(del.data?.revoked === true, "Google grant was revoked on disconnect");
    assert(
      googleStub._state.revoked.some((t) => t.startsWith("yt_rt_") || t.startsWith("yt_at_")),
      "revoke call received by Google endpoint",
      JSON.stringify(googleStub._state.revoked)
    );

    const afterDel = await jsonReq("/api/channels", { jar });
    assert(
      (afterDel.data?.channels ?? []).length === 1,
      "only the remaining channel is listed"
    );
    const tokenRowsAfter = await (
      await fetch(
        `http://127.0.0.1:${SUPABASE_STUB_PORT}/rest/v1/oauth_tokens?user_id=eq.${uid}&channel_id=eq.${alpha.id}&select=*`,
        { headers: { apikey: "stub-anon-key", authorization: `Bearer ${atk}` } }
      )
    ).json();
    assert(tokenRowsAfter.length === 0, "revoked channel's tokens cascaded away");

    const activity = await jsonReq("/api/activity", { jar });
    const titles = (activity.data?.events ?? activity.data?.activity ?? []).map((e) => e.title);
    assert(
      titles.some((t) => /Disconnected|Removed/i.test(t)),
      "disconnect recorded in activity log",
      JSON.stringify(titles.slice(0, 5))
    );

    /* 7. honest failure paths (never simulated success) */
    const jar2 = { ...jar }; // still signed in; fresh state cookie per attempt
    const url2 = await jsonReq("/api/youtube/oauth/url", { jar: jar2 });
    const state2 = new URL(url2.data.url).searchParams.get("state");
    googleStub._state.failChannels = true;
    const outageCode = googleStub.issueAuthCode({
      clientId: CLIENT_ID,
      redirectUri: `${APP}/api/youtube/oauth/callback`,
    });
    const outage = await req(
      `/api/youtube/oauth/callback?code=${outageCode}&state=${state2}`,
      { jar: jar2, redirect: "manual" }
    );
    assert(
      outage.status === 307 &&
        (outage.headers.get("location") ?? "").includes("error=exchange_failed"),
      "YouTube API outage → exchange_failed banner (no fake success)",
      outage.headers.get("location")
    );
    googleStub._state.failChannels = false;

    const url3 = await jsonReq("/api/youtube/oauth/url", { jar: jar2 });
    const state3 = new URL(url3.data.url).searchParams.get("state");
    const badCode = await req(
      `/api/youtube/oauth/callback?code=gc_invalid_code&state=${state3}`,
      { jar: jar2, redirect: "manual" }
    );
    assert(
      badCode.status === 307 &&
        (badCode.headers.get("location") ?? "").includes("error=exchange_failed"),
      "invalid authorization code → exchange_failed",
      badCode.headers.get("location")
    );

    const denied = await req(
      `/api/youtube/oauth/callback?error=access_denied&state=${state3}`,
      { jar: jar2, redirect: "manual" }
    );
    assert(
      denied.status === 307 &&
        (denied.headers.get("location") ?? "").includes("error=authorization_denied"),
      "user declining consent → authorization_denied banner",
      denied.headers.get("location")
    );

    /* 8. no secrets in client bundles */
    const staticDir = path.join(ROOT, DIST, "static");
    let leak = null;
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|css|html)$/.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          if (content.includes(CLIENT_SECRET) || content.includes("test-youtube-secret")) {
            leak = full;
          }
        }
      }
    };
    if (fs.existsSync(staticDir)) walk(staticDir);
    assert(leak === null, "no YouTube client secret in client assets", leak ?? "");
  } finally {
    await stopServer();
    await supaStub.close();
    await googleStub.close();
  }

  console.log(`\nYouTube OAuth test: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  killChildren();
  process.exit(1);
});
