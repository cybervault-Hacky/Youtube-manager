/**
 * Analytics + Activity History integration test — REAL production build
 * against three local stubs (Supabase wire stub, Google/YouTube stub, AI stub).
 *
 * Covers the analytics & activity sections end to end:
 *   - analytics are computed ONLY from actual records (exact head counts,
 *     real activity events bucketed per day, real comment rows) — the old
 *     SAMPLE_ENGAGEMENT placeholder charts are gone
 *   - sync → comment counts, channel table, daily "detected" buckets
 *   - reply workflow → AI replies / pending / published totals + per-event
 *     channel attribution
 *   - API errors are recorded as `api.error` activity events (honest errors)
 *   - activity filters: type prefix, channel, date range, search
 *   - activity pagination: server-side page/pageSize with clamping
 *   - loading/empty/error states exist in the dashboards (no fake metrics)
 *
 * Run: npm run test:analytics
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStubGoogle } from "./helpers/stub-google.mjs";
import { createStubAI } from "./helpers/stub-ai.mjs";
import { createStubSupabase } from "./helpers/stub-supabase.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_PORT = 3100;
const SUPABASE_STUB_PORT = 3999;
const GOOGLE_STUB_PORT = 4001;
const AI_STUB_PORT = 4002;
const APP = `http://127.0.0.1:${APP_PORT}`;
const DIST = ".next-test";

const AUTH_SECRET = "analytics-test-secret-0123456789";
const CLIENT_ID = "analytics-test-client.apps.googleusercontent.com";
const AI_KEY = "sk-analytics-valid-key-0123456789abcdef";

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function req(pathname, { method = "GET", body, jar, redirect = "follow" } = {}) {
  const res = await fetch(`${APP}${pathname}`, {
    method,
    redirect,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(jar && Object.keys(jar).length ? { cookie: cookieHeader(jar) } : {}),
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
process.on("exit", killChildren);

const todayUtc = () => new Date().toISOString().slice(0, 10);

/* ── main ───────────────────────────────────────────────────────────────── */

async function main() {
  console.log("── starting stubs ──────────────────────────────────────────────");
  const supaStub = createStubSupabase({ autoconfirm: true });
  await supaStub.listen(SUPABASE_STUB_PORT);
  const googleStub = createStubGoogle();
  await googleStub.listen(GOOGLE_STUB_PORT);
  const aiStub = createStubAI();
  await aiStub.listen(AI_STUB_PORT);

  const env = {
    NODE_ENV: "production",
    NEXT_DIST_DIR: DIST,
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${SUPABASE_STUB_PORT}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "stub-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "stub-service-role-key",
    AUTH_SECRET,
    SITE_URL: APP,
    AUTOMATION_TICK_MS: "0",
    YOUTUBE_CLIENT_ID: CLIENT_ID,
    YOUTUBE_CLIENT_SECRET: "analytics-test-secret-do-not-leak",
    YOUTUBE_OAUTH_TOKEN_URL: `http://127.0.0.1:${GOOGLE_STUB_PORT}/token`,
    YOUTUBE_API_BASE_URL: `http://127.0.0.1:${GOOGLE_STUB_PORT}`,
    OPENAI_BASE_URL: `http://127.0.0.1:${AI_STUB_PORT}`,
    GEMINI_BASE_URL: `http://127.0.0.1:${AI_STUB_PORT}`,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${AI_STUB_PORT}`,
  };

  try {
    console.log("── building production bundle (.next-test) ────────────────────");
    const build = spawnSync("npx", ["next", "build"], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      encoding: "utf8",
      timeout: 300000,
    });
    if (build.status !== 0) {
      console.error(build.stdout?.slice(-4000));
      console.error(build.stderr?.slice(-4000));
      throw new Error(`next build failed (${build.status})`);
    }
    console.log("  build ok");

    await freePort(APP_PORT);
    spawnServer(env);
    await waitForHttp(`${APP}/login`);
    console.log("  app listening");

    /* ── setup: user + channels + AI key ────────────────────────────────── */
    console.log("── setup ─────────────────────────────────────────────────────");
    const jar = {};
    const reg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar,
      body: {
        name: "Analytics Tester",
        email: "analytics-tester@example.com",
        password: "analyticsPass123",
        confirm: "analyticsPass123",
        acceptTerms: true,
      },
    });
    assert(reg.res.status === 201, `register → 201 (got ${reg.res.status})`);

    const urlRes = await jsonReq("/api/youtube/oauth/url", { jar });
    const state = new URL(urlRes.data.url).searchParams.get("state");
    const code = googleStub.issueAuthCode({
      clientId: CLIENT_ID,
      redirectUri: `${APP}/api/youtube/oauth/callback`,
    });
    const connected = await req(`/api/youtube/oauth/callback?code=${code}&state=${state}`, {
      jar,
      redirect: "manual",
    });
    assert(
      connected.status === 307 &&
        (connected.headers.get("location") ?? "").includes("connected=2"),
      "OAuth callback connects both stub channels"
    );

    const channelsRes = await jsonReq("/api/channels", { jar });
    const alpha = (channelsRes.data?.channels ?? []).find((c) => c.title === "Alpha Experiments");
    const bravo = (channelsRes.data?.channels ?? []).find((c) => /Bravo/.test(c.title));
    assert(Boolean(alpha?.id && bravo?.id), "both channels available for scoping");

    const addKey = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: AI_KEY, label: "Analytics key", model: "gpt-4o-mini" },
    });
    assert(addKey.res.status === 201, `AI key saved → 201 (got ${addKey.res.status})`);

    /* ── 1. baseline: analytics before any comments ─────────────────────── */
    console.log("── baseline (no comments yet) ───────────────────────────────");
    const anon = await jsonReq("/api/analytics");
    assert(anon.res.status === 401, `unauthenticated analytics → 401 (got ${anon.res.status})`);

    const base = await jsonReq("/api/analytics?range=30", { jar });
    assert(base.res.status === 200, `baseline analytics → 200 (got ${base.res.status})`);
    assert(base.data?.totals?.commentsSynced === 0, "no synced comments yet", String(base.data?.totals?.commentsSynced));
    assert(Array.isArray(base.data?.daily), "daily chart array present");
    assert(Array.isArray(base.data?.channels), "channel table array present");
    assert(Array.isArray(base.data?.videos), "video table array present");
    assert(base.data?.truncated === false, "not truncated on a fresh account");
    assert(
      ["commentsSynced", "aiReplies", "published", "pending", "skipped", "failedPublishes"].every(
        (k) => typeof base.data?.totals?.[k] === "number"
      ),
      "all six headline totals are numbers"
    );

    const baseAct = await jsonReq("/api/activity?page=1&pageSize=25", { jar });
    assert(baseAct.res.status === 200, `baseline activity → 200 (got ${baseAct.res.status})`);
    assert(Array.isArray(baseAct.data?.events), "events array present");
    assert(
      typeof baseAct.data?.total === "number" && baseAct.data?.total >= 1,
      "baseline already has real auth events (register/login/oauth)",
      String(baseAct.data?.total)
    );

    /* ── 2. sync → real comment records + detected events ───────────────── */
    console.log("── sync: real comments → analytics + activity ───────────────");
    const sync1 = await jsonReq("/api/comments/sync", {
      method: "POST",
      jar,
      body: { maxVideos: 10 },
    });
    assert(sync1.res.status === 200, `sync → 200 (got ${sync1.res.status})`, JSON.stringify(sync1.data));
    const newCount = sync1.data?.summary?.totals?.newComments ?? 0;
    assert(newCount === 4, `4 new comments stored (${newCount})`);

    const afterSync = await jsonReq("/api/analytics?range=30", { jar });
    assert(
      afterSync.data?.totals?.commentsSynced === 4,
      "commentsSynced = exact real count",
      String(afterSync.data?.totals?.commentsSynced)
    );
    assert(afterSync.data?.totals?.skipped === 0, "no skipped comments yet");
    const channelRows = afterSync.data?.channels ?? [];
    const alphaRow = channelRows.find((r) => r.channelId === alpha.id);
    assert(Boolean(alphaRow), "alpha channel row present");
    assert(alphaRow?.comments === 4, `alpha shows all 4 comments (${alphaRow?.comments})`);
    assert(
      channelRows.every((r) => r.channelId !== bravo.id),
      "bravo (no comments) has no channel row"
    );
    const lastBucket = (afterSync.data?.daily ?? [])[(afterSync.data?.daily ?? []).length - 1];
    assert(lastBucket?.date === todayUtc(), "last daily bucket is today (UTC)");
    assert(
      (lastBucket?.detected ?? 0) >= 4,
      `today's "detected" bucket counts the new comments (${lastBucket?.detected})`
    );

    const commentEvents = await jsonReq("/api/activity?type=comment&page=1&pageSize=100", { jar });
    const detected = (commentEvents.data?.events ?? []).filter((e) => e.type === "comment.detected");
    assert(
      detected.length === newCount,
      `one "comment detected" event per new comment (${detected.length})`
    );
    assert(
      detected.every((e) => e.channelId === alpha.id),
      "detected events attributed to the alpha channel"
    );
    assert(
      (commentEvents.data?.events ?? []).some((e) => e.type === "comment.sync"),
      "batch sync event recorded"
    );

    const listReq = async (qs = "") =>
      jsonReq(`/api/comments?pageSize=100${qs ? `&${qs}` : ""}`, { jar });
    const list = await listReq();
    const byYt = (id) => list.data.comments.find((c) => c.youtubeCommentId === id);
    const q1 = byYt("yt_c_question");
    assert(Boolean(q1), "question comment available for the reply flow");

    /* ── 3. reply workflow → totals + attributed events ─────────────────── */
    console.log("── reply workflow → analytics totals ────────────────────────");
    const gen1 = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate" },
    });
    assert(gen1.res.status === 200, `generate → 200 (got ${gen1.res.status})`);
    assert(gen1.data?.published === false, "generation never publishes by default");

    let snap = (await jsonReq("/api/analytics?range=30", { jar })).data;
    assert(snap?.totals?.aiReplies === 1, `aiReplies =1 after generate (${snap?.totals?.aiReplies})`);
    assert(snap?.totals?.pending === 1, `pending =1 (draft) (${snap?.totals?.pending})`);
    assert(snap?.totals?.published === 0, "nothing published yet");

    await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "edit", text: "Great question! It's the Shure SM7B." },
    });
    await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "approve" },
    });
    snap = (await jsonReq("/api/analytics?range=30", { jar })).data;
    assert(snap?.totals?.pending === 0, "approved reply leaves the pending queue");
    assert(snap?.totals?.published === 0, "still not published before explicit publish");

    const pub = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "publish" },
    });
    assert(pub.res.status === 200, `publish → 200 (got ${pub.res.status})`, JSON.stringify(pub.data));
    snap = (await jsonReq("/api/analytics?range=30", { jar })).data;
    assert(snap?.totals?.published === 1, `published =1 (${snap?.totals?.published})`);
    assert(snap?.totals?.commentsSynced === 4, "commentsSynced unchanged by replies");
    const alphaAfter = (snap?.channels ?? []).find((r) => r.channelId === alpha.id);
    assert((alphaAfter?.published ?? 0) === 1, "channel table counts the published reply");
    const lastB2 = (snap?.daily ?? [])[(snap?.daily ?? []).length - 1];
    assert((lastB2?.published ?? 0) === 1, "daily chart counts the published reply");

    const replyEvents = await jsonReq("/api/activity?type=reply&page=1&pageSize=100", { jar });
    const replyTypes = (replyEvents.data?.events ?? []).map((e) => e.type);
    for (const t of ["reply.generate", "reply.edit", "reply.approve", "reply.publish"]) {
      assert(replyTypes.includes(t), `${t} recorded`);
    }
    assert(
      (replyEvents.data?.events ?? []).every((e) => e.channelId === alpha.id),
      "all reply events attributed to alpha"
    );

    /* ── 4. API errors are recorded honestly ────────────────────────────── */
    console.log("── api.error events ─────────────────────────────────────────");
    const badKey = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: {
        provider: "openai",
        apiKey: "sk-invalid-key-for-analytics-test",
        label: "Provocatively bad key",
        model: "gpt-4o-mini",
      },
    });
    assert(badKey.res.status === 201, `bad key saved → 201 (got ${badKey.res.status})`);
    const badId = badKey.data?.key?.id;
    assert(Boolean(badId), "bad key id returned");

    const list2 = await listReq();
    const negative = list2.data.comments.find((c) => c.youtubeCommentId === "yt_c_negative");
    const failedGen = await jsonReq(`/api/comments/${negative.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate", keyId: badId },
    });
    assert(
      failedGen.res.status >= 400,
      `generate with invalid key → ${failedGen.res.status} (honest error, no fake success)`
    );

    const errEvents = await jsonReq("/api/activity?type=api&page=1&pageSize=50", { jar });
    const apiErrors = (errEvents.data?.events ?? []).filter((e) => e.type === "api.error");
    assert(apiErrors.length >= 1, `api.error event recorded (${apiErrors.length})`);
    assert(
      /invalid/i.test(apiErrors[0]?.detail ?? ""),
      "error detail carries the provider reason",
      apiErrors[0]?.detail
    );
    assert(apiErrors[0]?.channelId === alpha.id, "api.error attributed to alpha");
    snap = (await jsonReq("/api/analytics?range=30", { jar })).data;
    assert(snap?.totals?.aiReplies === 1, "failed generation created no reply record");
    assert(snap?.totals?.published === 1, "failed generation published nothing");

    /* ── 5. activity filters ────────────────────────────────────────────── */
    console.log("── activity filters ─────────────────────────────────────────");
    const all = await jsonReq("/api/activity?page=1&pageSize=100", { jar });
    const totalAll = all.data.total;
    assert(totalAll >= 10, `enough events for filters (${totalAll})`);

    const onlyReply = await jsonReq("/api/activity?type=reply&page=1&pageSize=100", { jar });
    assert(
      onlyReply.data.events.every((e) => e.type.startsWith("reply")),
      "type=reply returns only reply.* events"
    );
    assert(onlyReply.data.events.length >= 4, "reply events present");

    const onlyComment = await jsonReq("/api/activity?type=comment&page=1&pageSize=100", { jar });
    assert(
      onlyComment.data.events.every((e) => e.type.startsWith("comment")),
      "type=comment returns only comment.* events"
    );

    const alphaOnly = await jsonReq(
      `/api/activity?channelId=${alpha.id}&page=1&pageSize=100`,
      { jar }
    );
    assert(alphaOnly.data.total > 0, "alpha-filtered events exist");
    assert(
      alphaOnly.data.events.every((e) => e.channelId === alpha.id),
      "channel filter returns only that channel's events"
    );

    const bravoOnly = await jsonReq(
      `/api/activity?channelId=${bravo.id}&page=1&pageSize=100`,
      { jar }
    );
    assert(bravoOnly.data.total === 0, "bravo has no attributed events (honest empty)");

    const tomorrow = new Date(Date.now() + 86400000).toISOString();
    const futureFrom = await jsonReq(
      `/api/activity?from=${encodeURIComponent(tomorrow)}&page=1&pageSize=50`,
      { jar }
    );
    assert(futureFrom.data.total === 0 && futureFrom.data.events.length === 0, "from=tomorrow → empty");

    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const pastTo = await jsonReq(
      `/api/activity?to=${encodeURIComponent(yesterday)}&page=1&pageSize=50`,
      { jar }
    );
    assert(pastTo.data.total === 0, "to=yesterday → empty (all events are today)");

    const todayFrom = await jsonReq(
      `/api/activity?from=${encodeURIComponent(new Date(Date.now() - 3600000).toISOString())}&page=1&pageSize=100`,
      { jar }
    );
    assert(todayFrom.data.total === totalAll, "from=1h ago keeps every event");

    const searched = await jsonReq("/api/activity?q=AI%20reply&page=1&pageSize=50", { jar });
    assert(searched.data.total >= 1, `search finds reply.generate events (${searched.data.total})`);
    assert(
      searched.data.events.every((e) =>
        `${e.title} ${e.detail ?? ""}`.toLowerCase().includes("ai reply")
      ),
      "every search hit contains the term"
    );
    assert(
      searched.data.events.some((e) => e.type === "reply.generate"),
      "q=AI reply finds the generate events"
    );

    /* ── 6. pagination (server-side, clamped) ───────────────────────────── */
    console.log("── activity pagination ──────────────────────────────────────");
    const p1 = await jsonReq("/api/activity?page=1&pageSize=2", { jar });
    assert(p1.data.events.length === 2, `pageSize=2 → 2 events (${p1.data.events.length})`);
    assert(p1.data.total === totalAll, "total unaffected by page size");
    assert(p1.data.page === 1 && p1.data.pageSize === 2, "page/pageSize echoed back");

    const p2 = await jsonReq("/api/activity?page=2&pageSize=2", { jar });
    assert(p2.data.events.length === 2, "page 2 returns a window");
    assert(
      p2.data.events[0].id !== p1.data.events[0].id,
      "pages do not overlap"
    );

    const pFar = await jsonReq("/api/activity?page=9999&pageSize=2", { jar });
    assert(pFar.data.events.length === 0, "page beyond the end is empty");
    assert(pFar.data.total === totalAll, "total still reported beyond the end");

    const pBig = await jsonReq("/api/activity?page=1&pageSize=500", { jar });
    assert(pBig.data.pageSize === 100, `pageSize clamped to 100 (${pBig.data.pageSize})`);

    const pNeg = await jsonReq("/api/activity?page=1&pageSize=-5", { jar });
    assert(pNeg.data.pageSize === 1, `pageSize clamped to 1 (${pNeg.data.pageSize})`);
    assert(pNeg.data.events.length === 1, "clamped page size returns 1 event");

    const pBad = await jsonReq("/api/activity?page=abc&pageSize=25", { jar });
    assert(pBad.data.page === 1, "invalid page falls back to 1");

    /* ── 7. analytics filters + integrity ───────────────────────────────── */
    console.log("── analytics filters ────────────────────────────────────────");
    const scoped = await jsonReq(`/api/analytics?range=30&channelId=${bravo.id}`, { jar });
    assert(scoped.res.status === 200, `scoped analytics → 200 (got ${scoped.res.status})`);
    assert(scoped.data.totals.commentsSynced === 0, "bravo scope → zero synced comments");
    assert(scoped.data.channels.length === 0, "bravo scope → no channel rows");
    assert(scoped.data.videos.length === 0, "bravo scope → no video rows");

    const week = await jsonReq("/api/analytics?range=7", { jar });
    assert(week.data.daily.length === 7, `range=7 → 7 daily buckets (${week.data.daily.length})`);
    assert(
      week.data.daily[6].date === todayUtc(),
      "range=7 ends today",
      week.data.daily[6]?.date
    );
    const allRange = await jsonReq("/api/analytics?range=all", { jar });
    assert(allRange.data.range === "all", "range=all echoed back");
    assert(allRange.data.daily.length >= 1, "all-time has at least today's bucket");
    assert(allRange.data.truncated === false, "small dataset not flagged truncated");

    const clamped = await jsonReq("/api/analytics?range=99999", { jar });
    assert(
      clamped.data.daily.length <= 366,
      `absurd range clamped (${clamped.data.daily.length} buckets)`
    );

    const videos = allRange.data.videos;
    assert(videos.length >= 1, "video table has real rows");
    assert(videos[0].comments >= 1, "top video has comments");
    assert(
      videos.every((v, i) => i === 0 || videos[i - 1].comments >= v.comments),
      "videos sorted by comments desc"
    );

    /* ── 8. dashboards: real UI, no placeholder charts ──────────────────── */
    console.log("── dashboard pages ──────────────────────────────────────────");
    const dashA = await req("/dashboard/analytics", { jar });
    const htmlA = await dashA.text();
    assert(dashA.status === 200, `analytics page → 200 (got ${dashA.status})`);
    assert(htmlA.includes("Analytics"), "analytics page renders");
    assert(!htmlA.includes("SAMPLE_ENGAGEMENT"), "SAMPLE_ENGAGEMENT placeholder charts removed");
    assert(!htmlA.includes("Engagement Overview (sample)"), "sample overview section removed");

    const dashB = await req("/dashboard/activity", { jar });
    const htmlB = await dashB.text();
    assert(dashB.status === 200, `activity page → 200 (got ${dashB.status})`);
    assert(htmlB.includes("Activity History"), "activity page renders");

    const anonPage = await req("/dashboard/analytics", { redirect: "manual" });
    assert(
      anonPage.status >= 300 && anonPage.status < 400,
      `unauthenticated analytics page redirects (${anonPage.status})`
    );
    const loginLoc = anonPage.headers.get("location") ?? "";
    assert(loginLoc.includes("/login"), "redirect goes to /login", loginLoc);

    // No secrets leaked into the client bundle.
    assert(!htmlA.includes(AUTH_SECRET), "AUTH_SECRET not in analytics HTML");
    assert(!htmlA.includes("analytics-test-secret-do-not-leak"), "OAuth secret not in HTML");
  } finally {
    killChildren();
    await sleep(300);
    await supaStub.close();
    await googleStub.close();
    await aiStub.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
