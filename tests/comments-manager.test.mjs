/**
 * Comment Manager integration test — REAL production build against three
 * local stubs (Supabase wire stub, Google/YouTube Data API stub, AI stub).
 *
 * Covers the complete workflow:
 *   - sync real comments (uploads playlist → commentThreads → replies) into
 *     Supabase, idempotently, with per-video/channel error notes
 *   - display fields (author, text, video title, date), thread replies
 *   - server-side pagination, filtering and search
 *   - AI classification into the 7 categories (persisted + filterable)
 *   - reply actions: generate, regenerate, edit, approve, reject, skip,
 *     publish — with duplicate-reply prevention
 *   - automatic mode (explicitly enabled) publishes; default mode never does
 *   - quota exhaustion surfaced honestly (403, never a fake success)
 *   - activity history for every action
 *   - no key/token material in client bundles
 *
 * Run: npm run test:comments
 */
import { spawn, spawnSync } from "node:child_process";
import { createDecipheriv, createHmac, scryptSync } from "node:crypto";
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

const AUTH_SECRET = "comments-manager-test-secret-012345";
const CLIENT_ID = "comments-test-client.apps.googleusercontent.com";
const CLIENT_SECRET = "comments-test-secret-do-not-leak";
const AI_KEY = "sk-comments-valid-key-0123456789abcdef";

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

const signState = (payload) =>
  createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");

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
    YOUTUBE_CLIENT_SECRET: CLIENT_SECRET,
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

    /* ── session + channel connect + AI key ─────────────────────────────── */
    console.log("── setup: register, connect channel, add AI key ───────────────");
    const jar = {};
    const reg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar,
      body: {
        name: "Comment Tester",
        email: "comments-tester@example.com",
        password: "commentsPass123",
        confirm: "commentsPass123",
        acceptTerms: true,
      },
    });
    assert(reg.res.status === 201, `register → 201 (got ${reg.res.status})`);

    const urlRes = await jsonReq("/api/youtube/oauth/url", { jar });
    assert(urlRes.res.status === 200, `oauth/url → 200 (got ${urlRes.res.status})`);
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
      "OAuth callback connects both stub channels",
      `${connected.status} ${connected.headers.get("location")}`
    );

    const channels = await jsonReq("/api/channels", { jar });
    const alpha = (channels.data?.channels ?? []).find(
      (c) => c.title === "Alpha Experiments"
    );
    assert(Boolean(alpha?.id), "alpha channel stored");

    const addKey = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: AI_KEY, label: "Comments key", model: "gpt-4o-mini" },
    });
    assert(addKey.res.status === 201, `AI key saved → 201 (got ${addKey.res.status})`);

    /* ── 1. sync pulls real comments ────────────────────────────────────── */
    console.log("── sync: YouTube Data API → Supabase ─────────────────────────");
    const sync1 = await jsonReq("/api/comments/sync", {
      method: "POST",
      jar,
      body: { maxVideos: 10 },
    });
    assert(sync1.res.status === 200, `sync → 200 (got ${sync1.res.status})`, JSON.stringify(sync1.data));
    const totals1 = sync1.data?.summary?.totals ?? {};
    assert(totals1.channels === 2, `both channels attempted (${totals1.channels})`);
    assert(totals1.videos === 2, `2 videos scanned (${totals1.videos})`);
    assert(totals1.newComments === 4, `4 comments stored (${totals1.newComments})`);
    assert(totals1.threads === 4, `4 threads scanned (${totals1.threads})`);
    assert(totals1.repliesFetched >= 5, `thread replies retrieved (${totals1.repliesFetched})`);
    const bravoResult = sync1.data.summary.results.find((r) =>
      /Bravo/.test(r.channelTitle)
    );
    assert(
      bravoResult?.notes?.some((n) => /no uploads playlist/i.test(n.message)),
      "channel without uploads reported honestly",
      JSON.stringify(bravoResult?.notes)
    );

    const listReq = async (qs = "") =>
      jsonReq(`/api/comments?pageSize=100${qs ? `&${qs}` : ""}`, { jar });

    let list = await listReq();
    const real = list.data.comments.filter((c) => !c.preview);
    assert(real.length === 4, `4 non-preview comments in inbox (${real.length})`);
    assert(list.data.previewOnly === false, "mixed inbox is not flagged preview-only");

    const byYt = (id) => list.data.comments.find((c) => c.youtubeCommentId === id);
    const q1 = byYt("yt_c_question");
    assert(Boolean(q1), "question comment stored");
    assert(q1.author === "Curious Casey", "author stored", q1?.author);
    assert(
      q1.text.includes("What mic are you using"),
      "comment text stored",
      q1?.text?.slice(0, 40)
    );
    assert(q1.videoTitle === "I Built an AI Agent in 24 Hours", "video title stored");
    assert(q1.publishedAt?.startsWith("2026-12-16"), "comment date stored", q1?.publishedAt);
    assert(q1.videoId === "vid_alpha_1", "video id stored");
    assert(q1.status === "new" && q1.preview === false, "synced comment starts as new/live");
    assert(q1.likes === 12, "like count stored");
    assert(
      Array.isArray(q1.existingReplies) && q1.existingReplies.length === 1,
      "existing thread reply retrieved",
      JSON.stringify(q1.existingReplies)
    );
    const spam = byYt("yt_c_spam");
    assert(
      spam.existingReplies.length === 4,
      "truncated thread replies fetched via comments.list",
      String(spam?.existingReplies?.length)
    );
    const parentIdCalls = googleStub._state.requests.filter(
      (r) => r.path === "/youtube/v3/comments" && r.query.parentId === "yt_c_spam"
    );
    assert(parentIdCalls.length >= 1, "reply pagination used comments.list?parentId=");
    const negative = byYt("yt_c_negative");
    assert(Boolean(negative), "second video's comment stored");

    /* ── 2. re-sync is idempotent ───────────────────────────────────────── */
    const sync2 = await jsonReq("/api/comments/sync", { method: "POST", jar, body: {} });
    const totals2 = sync2.data?.summary?.totals ?? {};
    assert(totals2.newComments === 0, `re-sync inserts nothing (${totals2.newComments})`);
    assert(totals2.updatedComments === 4, `re-sync refreshes 4 (${totals2.updatedComments})`);
    list = await listReq();
    assert(
      list.data.comments.filter((c) => !c.preview).length === 4,
      "no duplicates after re-sync"
    );

    /* ── 3. pagination, filtering, search ───────────────────────────────── */
    console.log("── pagination, filters, search ────────────────────────────────");
    const page1 = await jsonReq("/api/comments?page=1&pageSize=2", { jar });
    const page2 = await jsonReq("/api/comments?page=2&pageSize=2", { jar });
    assert(page1.data.comments.length === 2, `pageSize=2 honored (${page1.data.comments.length})`);
    assert(page1.data.total >= 4, `total count returned (${page1.data.total})`);
    assert(page1.data.page === 1 && page2.data.page === 2, "page numbers echoed");
    assert(
      page1.data.comments[0].id !== page2.data.comments[0].id,
      "pages return different comments"
    );
    assert(
      page1.data.counts.all === page1.data.total,
      "counts.all matches total",
      `${page1.data.counts?.all} vs ${page1.data.total}`
    );
    assert(page1.data.counts.new >= 4, "status counts returned");

    const searchSpam = await listReq(`q=${encodeURIComponent("spam.example")}`);
    assert(
      searchSpam.data.comments.length === 1 &&
        searchSpam.data.comments[0].youtubeCommentId === "yt_c_spam",
      "server-side search finds the comment text",
      JSON.stringify(searchSpam.data.comments.map((c) => c.author))
    );
    const searchAuthor = await listReq(`q=${encodeURIComponent("Casey")}`);
    assert(
      searchAuthor.data.comments.some((c) => c.author === "Curious Casey"),
      "search matches authors"
    );
    const searchVideo = await listReq(`q=${encodeURIComponent("Studio Setup")}`);
    assert(
      searchVideo.data.comments.some((c) => c.videoTitle.includes("Studio Setup")),
      "search matches video titles"
    );
    const filteredNew = await listReq("status=new&pageSize=100");
    assert(
      filteredNew.data.comments.every((c) => c.status === "new"),
      "status filter applied server-side"
    );
    const unclassified = await listReq("classification=unclassified&pageSize=100");
    assert(
      unclassified.data.comments.every((c) => c.classification == null),
      "unclassified filter works before AI runs"
    );

    /* ── 4. AI classification (7 classes) ───────────────────────────────── */
    console.log("── AI classification ──────────────────────────────────────────");
    const classifyQ = await jsonReq(`/api/comments/${q1.id}/classify`, {
      method: "POST",
      jar,
      body: {},
    });
    assert(classifyQ.res.status === 200, `classify → 200 (got ${classifyQ.res.status})`, JSON.stringify(classifyQ.data));
    assert(classifyQ.data.classification === "question", "question detected", classifyQ.data.classification);

    list = await listReq();
    const spamId = byYt("yt_c_spam").id;
    const classifySpam = await jsonReq(`/api/comments/${spamId}/classify`, {
      method: "POST",
      jar,
      body: {},
    });
    assert(classifySpam.data.classification === "spam", "spam detected", classifySpam.data.classification);
    const classifyNeg = await jsonReq(`/api/comments/${negative.id}/classify`, {
      method: "POST",
      jar,
      body: {},
    });
    assert(classifyNeg.data.classification === "negative", "negative detected", classifyNeg.data.classification);

    const byQuestion = await listReq("classification=question&pageSize=100");
    assert(
      byQuestion.data.comments.some((c) => c.youtubeCommentId === "yt_c_question"),
      "classification filter finds the labelled comment"
    );
    const stillUnclassified = await listReq("classification=unclassified&pageSize=100");
    assert(
      stillUnclassified.data.comments.every((c) => c.classification == null),
      "filter respects persisted labels"
    );
    const classifyAgain = await jsonReq(`/api/comments/${q1.id}/classify`, {
      method: "POST",
      jar,
      body: {},
    });
    assert(
      classifyAgain.data.classification === "question",
      "classify is idempotent without force"
    );

    /* ── 5. reply workflow: generate → edit → approve → publish ─────────── */
    console.log("── reply workflow ─────────────────────────────────────────────");
    const gen1 = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate" },
    });
    assert(gen1.res.status === 200, `generate → 200 (got ${gen1.res.status})`, JSON.stringify(gen1.data));
    assert(gen1.data.published === false, "default mode NEVER publishes during generation");
    assert(gen1.data.text === "stub-openai-draft", "draft text from the AI provider");
    assert(gen1.data.comment?.reply?.status === "draft", "draft persisted with status=draft");

    const edit1 = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "edit", text: "Great question! It's the Shure SM7B." },
    });
    assert(edit1.res.status === 200, `edit → 200 (got ${edit1.res.status})`);
    assert(
      edit1.data.comment?.reply?.text === "Great question! It's the Shure SM7B.",
      "edited draft saved",
      edit1.data.comment?.reply?.text
    );

    const regen = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "regenerate" },
    });
    assert(regen.res.status === 200 && regen.data.published === false, "regenerate keeps draft state");
    assert(regen.data.text === "stub-openai-draft", "regenerated text returned");

    const approve1 = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "approve" },
    });
    assert(approve1.res.status === 200, `approve → 200 (got ${approve1.res.status})`);
    assert(approve1.data.comment?.reply?.status === "approved", "reply approved");

    // Reject flow on the positive comment, then generate again (revive).
    list = await listReq();
    const positive = byYt("yt_c_positive");
    await jsonReq(`/api/comments/${positive.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate" },
    });
    const reject1 = await jsonReq(`/api/comments/${positive.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "reject" },
    });
    assert(reject1.data.comment?.reply?.status === "rejected", "reply rejected");
    const regenAfterReject = await jsonReq(`/api/comments/${positive.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "regenerate" },
    });
    assert(
      regenAfterReject.data.comment?.reply?.status === "draft",
      "rejected draft revives on regenerate"
    );

    // Publishing requires approval.
    const premature = await jsonReq(`/api/comments/${positive.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "publish" },
    });
    assert(
      premature.res.status === 400,
      `publish before approve → 400 (got ${premature.res.status})`
    );

    const postedBefore = googleStub._state.commentsPosted.length;
    const publish1 = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "publish" },
    });
    assert(publish1.res.status === 200, `publish → 200 (got ${publish1.res.status})`, JSON.stringify(publish1.data));
    assert(publish1.data.comment?.reply?.status === "published", "reply marked published");
    assert(
      Boolean(publish1.data.comment?.reply?.publishedReplyId),
      "YouTube reply id stored",
      publish1.data.comment?.reply?.publishedReplyId
    );
    assert(publish1.data.comment?.status === "replied", "comment marked replied (processed)");
    assert(
      googleStub._state.commentsPosted.length === postedBefore + 1,
      "reply reached the YouTube API"
    );
    assert(
      googleStub._state.commentsPosted.at(-1)?.parentId === "yt_c_question",
      "reply posted to the correct comment thread"
    );

    /* ── 6. duplicate reply prevention ──────────────────────────────────── */
    const dupPublish = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "publish" },
    });
    assert(dupPublish.res.status === 409, `second publish → 409 (got ${dupPublish.res.status})`);
    const dupGenerate = await jsonReq(`/api/comments/${q1.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate" },
    });
    assert(dupGenerate.res.status === 409, `generate after publish → 409 (got ${dupGenerate.res.status})`);
    assert(
      googleStub._state.commentsPosted.length === postedBefore + 1,
      "no second reply was sent to YouTube"
    );

    /* ── 7. skip + processed detection ──────────────────────────────────── */
    const skipRes = await req(`/api/comments/${spamId}`, {
      method: "PATCH",
      jar,
      body: { status: "skipped" },
    });
    const skipData = await skipRes.json().catch(() => ({}));
    assert(skipRes.status === 200, `skip → 200 (got ${skipRes.status})`);
    assert(skipData.comment?.status === "skipped", "comment marked skipped");
    const repliedFilter = await listReq("status=replied&pageSize=100");
    assert(
      repliedFilter.data.comments.some((c) => c.youtubeCommentId === "yt_c_question"),
      "processed (replied) comment detectable via filter"
    );
    const skippedFilter = await listReq("status=skipped&pageSize=100");
    assert(
      skippedFilter.data.comments.some((c) => c.youtubeCommentId === "yt_c_spam"),
      "skipped comment detectable via filter"
    );

    /* ── 8. automatic mode (explicit opt-in) ────────────────────────────── */
    console.log("── automatic mode ─────────────────────────────────────────────");
    const setAuto = await jsonReq("/api/automation", {
      method: "PUT",
      jar,
      body: { autoReply: true, reviewBeforeSend: false, quietHoursEnabled: false },
    });
    assert(setAuto.res.status === 200, `automation saved → 200 (got ${setAuto.res.status})`);
    assert(
      setAuto.data.automation?.autoReply === true &&
        setAuto.data.automation?.reviewBeforeSend === false,
      "automatic mode explicitly enabled"
    );

    const postedBeforeAuto = googleStub._state.commentsPosted.length;
    const autoGen = await jsonReq(`/api/comments/${negative.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate" },
    });
    assert(autoGen.res.status === 200, `auto generate → 200 (got ${autoGen.res.status})`, JSON.stringify(autoGen.data));
    assert(autoGen.data.published === true, "automatic mode publishes during generation");
    assert(
      googleStub._state.commentsPosted.length === postedBeforeAuto + 1,
      "auto reply posted to YouTube"
    );
    assert(autoGen.data.comment?.reply?.status === "published", "auto reply stored as published");

    // Turn automatic mode OFF again — generation must stop publishing.
    await jsonReq("/api/automation", {
      method: "PUT",
      jar,
      body: { autoReply: false, reviewBeforeSend: true, quietHoursEnabled: false },
    });
    const positiveGen = await jsonReq(`/api/comments/${positive.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate" },
    });
    assert(
      positiveGen.data.published === false,
      "with automatic mode off, generation is draft-only again"
    );

    /* ── 9. quota limits surfaced honestly ──────────────────────────────── */
    console.log("── quota + API error handling ─────────────────────────────────");
    googleStub._state.quotaExceeded = true;
    const quotaSync = await jsonReq("/api/comments/sync", { method: "POST", jar, body: {} });
    assert(quotaSync.res.status === 403, `quota → 403 (got ${quotaSync.res.status})`);
    assert(
      /quota/i.test(quotaSync.data?.error ?? ""),
      "clear quota message",
      quotaSync.data?.error
    );
    googleStub._state.quotaExceeded = false;

    googleStub._state.commentsDisabled = true;
    const disabledSync = await jsonReq("/api/comments/sync", { method: "POST", jar, body: {} });
    assert(disabledSync.res.status === 200, `disabled comments → per-video notes (got ${disabledSync.res.status})`);
    assert(
      disabledSync.data.summary.results.some((r) =>
        r.notes.some((n) => /Comments are disabled/i.test(n.message))
      ),
      "comments-disabled surfaced as a note, not a fake success",
      JSON.stringify(disabledSync.data.summary.results)
    );
    googleStub._state.commentsDisabled = false;

    /* ── 10. activity history ───────────────────────────────────────────── */
    console.log("── activity history ───────────────────────────────────────────");
    const activity = await jsonReq("/api/activity", { jar });
    const types = (activity.data?.events ?? []).map((e) => e.type);
    for (const t of [
      "comment.sync",
      "comment.classify",
      "reply.generate",
      "reply.regenerate",
      "reply.edit",
      "reply.approve",
      "reply.reject",
      "reply.publish",
      "comment.skip",
    ]) {
      assert(types.includes(t), `activity records ${t}`);
    }

    /* ── 11. no secrets in client bundles ──────────────────────────────── */
    console.log("── bundle scan ────────────────────────────────────────────────");
    const staticDir = path.join(ROOT, DIST, "static");
    let leak = null;
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|css|html)$/.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          for (const secret of [AI_KEY, CLIENT_SECRET, "yt_at_", "yt_rt_"]) {
            if (content.includes(secret)) leak = `${full} → ${secret.slice(0, 16)}…`;
          }
        }
      }
    };
    if (fs.existsSync(staticDir)) walk(staticDir);
    assert(leak === null, "no API keys or YouTube tokens in client assets", leak ?? "");

    /* ── 12. comments page renders with sync + workflow UI ─────────────── */
    const page = await req("/dashboard/comments", { jar });
    const html = await page.text();
    assert(page.status === 200, `comments page renders (got ${page.status})`);
    assert(html.includes("Sync comments"), "sync control rendered");
    assert(html.includes("Curious Casey"), "synced comment displayed");
    assert(html.includes("I Built an AI Agent in 24 Hours"), "video title displayed");
    assert(html.includes("What mic are you using"), "comment text displayed");
    assert(!html.includes(AI_KEY), "AI key never in page HTML");
  } finally {
    killChildren();
    await freePort(APP_PORT).catch(() => {});
    await supaStub.close().catch(() => {});
    await googleStub.close().catch(() => {});
    await aiStub.close().catch(() => {});
  }

  console.log(`\nComment Manager test: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  killChildren();
  process.exit(1);
});
