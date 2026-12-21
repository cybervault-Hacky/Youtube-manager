/**
 * Automation engine integration test — REAL production build against three
 * local stubs (Supabase wire stub, Google/YouTube Data API stub, AI stub).
 *
 * Covers the background job queue end to end:
 *   - defaults: approval mode, engine on, emergency off (safe by default)
 *   - tick: scheduled sync → classify → rule → AI draft (never publishes
 *     in approval mode) → approval-queue filter + counts
 *   - emergency stop freezes enqueue + publish, resume restores it
 *   - explicit opt-in to Mode 1 (auto) publishes via the job queue
 *   - min-delay defers publish jobs and reacts to setting changes
 *   - category rules (skip), spam/abusive review overrides
 *   - daily cap defers without burning the AI retry budget
 *   - per-channel engine switch excludes a channel from syncs
 *   - AI failures retry with backoff, exhaust into a surfaced failed job,
 *     and recover when the key/retry budget is fixed (dedup in between)
 *   - dashboard shows real status + emergency control; activity log has
 *     engine entries; no secrets in client bundles
 *
 * AUTOMATION_TICK_MS=0 keeps the background scheduler off — every engine
 * pass here is a deterministic POST /api/automation/tick (the same code
 * path the scheduler runs).
 *
 * Run: npm run test:automation
 */
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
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

const AUTH_SECRET = "automation-engine-test-secret-012345";
const CLIENT_ID = "automation-test-client.apps.googleusercontent.com";
const CLIENT_SECRET = "automation-test-secret-do-not-leak";
const AI_KEY = "sk-engine-valid-key-0123456789abcdef";
const AI_DOWN_KEY = "sk-engine-down-key-0123456789abcdef";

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

/* ── helpers (shared harness pattern) ───────────────────────────────────── */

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

/** Push a fresh real-world comment into the Google stub's fixtures. */
function pushThread(googleStub, thread) {
  googleStub._state.THREADS.vid_alpha_1.push(thread);
}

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
    // Scheduler off (deterministic manual ticks); fast retry/backoff + re-check.
    AUTOMATION_TICK_MS: "0",
    AUTOMATION_RETRY_BACKOFF_MS: "100",
    AUTOMATION_RECHECK_MS: "100",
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

    /* ── setup: register, connect channels, add AI key ──────────────────── */
    console.log("── setup: register, connect channel, add AI key ───────────────");
    const jar = {};
    const reg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar,
      body: {
        name: "Engine Tester",
        email: "engine-tester@example.com",
        password: "enginePass123",
        confirm: "enginePass123",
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
      "OAuth callback connects both stub channels"
    );

    const channelsRes = await jsonReq("/api/channels", { jar });
    const alpha = (channelsRes.data?.channels ?? []).find((c) => c.title === "Alpha Experiments");
    assert(Boolean(alpha?.id), "alpha channel stored");

    const addKey = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: AI_KEY, label: "Engine key", model: "gpt-4o-mini" },
    });
    assert(addKey.res.status === 201, `AI key saved → 201 (got ${addKey.res.status})`);

    const tick = (body = {}) =>
      jsonReq("/api/automation/tick", { method: "POST", jar, body });
    const listReq = async (qs = "") =>
      jsonReq(`/api/comments?pageSize=100${qs ? `&${qs}` : ""}`, { jar });
    const realComments = (list) => list.data.comments.filter((c) => !c.preview);
    const byYt = (list, id) => list.data.comments.find((c) => c.youtubeCommentId === id);

    /* ── 1. defaults: safe for new users ────────────────────────────────── */
    console.log("── defaults: approval mode, engine on, emergency off ──────────");
    const auto0 = await jsonReq("/api/automation", { jar });
    assert(auto0.res.status === 200, `GET automation → 200 (got ${auto0.res.status})`);
    const a0 = auto0.data.automation;
    assert(a0.engineEnabled === true, "engine enabled by default");
    assert(a0.autoReply === false && a0.reviewBeforeSend === true, "approval mode by default");
    assert(a0.emergencyStop === false, "emergency stop off by default");
    assert(a0.minDelaySeconds === 60, "default min delay 60s");
    assert(a0.maxGenerationRetries === 2, "default AI retries 2");
    assert(a0.syncIntervalMinutes === 15, "default sync interval 15 min");
    assert(a0.reviewSpam === true && a0.reviewAbusive === true, "spam/abusive review on");
    assert(
      a0.categoryRules.spam === "queue" &&
        a0.categoryRules.negative === "queue" &&
        a0.categoryRules.question === "auto" &&
        a0.categoryRules.positive === "auto",
      "default category rules (queue risky, auto friendly)",
      JSON.stringify(a0.categoryRules)
    );
    const s0 = auto0.data.status;
    assert(s0.mode === "approval", "status mode = approval", s0.mode);
    assert(s0.emergencyStop === false, "status emergency off");
    assert(
      s0.queue.pending === 0 && s0.queue.running === 0 && s0.queue.failed === 0,
      "empty queue at start",
      JSON.stringify(s0.queue)
    );
    assert(s0.scheduler.running === false, "scheduler disabled under AUTOMATION_TICK_MS=0");
    assert(Array.isArray(s0.warnings) && s0.warnings.length === 0, "no warnings after setup");

    /* ── 2. tick 1: scheduled sync discovers real comments ──────────────── */
    console.log("── tick: background sync ─────────────────────────────────────");
    const t1 = await tick();
    assert(t1.res.status === 200, `tick → 200 (got ${t1.res.status})`, JSON.stringify(t1.data));
    assert(t1.data.result.enqueued.syncs === 2, `both channels queued (${t1.data.result.enqueued.syncs})`);
    assert(t1.data.result.enqueued.processes === 0, "no process jobs before comments exist");
    assert(t1.data.result.processed >= 2, `sync jobs ran (${t1.data.result.processed})`);

    let list = await listReq();
    let real = realComments(list);
    assert(real.length === 4, `4 real comments synced by the engine (${real.length})`);
    assert(real.every((c) => c.status === "new"), "engine-synced comments start as new");

    /* ── 3. tick 2: classify + draft into the approval queue ────────────── */
    console.log("── tick: classify + draft (approval mode never publishes) ────");
    const posted0 = googleStub._state.commentsPosted.length;
    const t2 = await tick();
    assert(t2.data.result.enqueued.processes === 4, `4 process jobs queued (${t2.data.result.enqueued.processes})`);
    assert(t2.data.result.processed === 4, `4 jobs drained (${t2.data.result.processed})`);
    assert(
      t2.data.result.outcomes.every((o) => o.kind === "succeed"),
      "all jobs succeeded",
      JSON.stringify(t2.data.result.outcomes)
    );

    list = await listReq();
    real = realComments(list);
    const q = byYt(list, "yt_c_question");
    const pos = byYt(list, "yt_c_positive");
    const spam = byYt(list, "yt_c_spam");
    const neg = byYt(list, "yt_c_negative");
    assert(
      real.every((c) => c.reply && c.reply.status === "draft"),
      "every comment drafted to the approval queue"
    );
    assert(
      real.every((c) => c.reply.source === "engine"),
      "drafts tagged source=engine",
      JSON.stringify(real.map((c) => c.reply.source))
    );
    assert(q.classification === "question", "question classified", q.classification);
    assert(pos.classification === "positive", "positive classified", pos.classification);
    assert(spam.classification === "spam", "spam classified", spam.classification);
    assert(neg.classification === "negative", "negative classified", neg.classification);
    assert(
      googleStub._state.commentsPosted.length === posted0,
      "approval mode published NOTHING"
    );
    assert(real.every((c) => c.status === "new"), "comments stay new until published");

    // Approval queue filter + counts
    const queue = await listReq("replyStatus=draft");
    assert(queue.data.comments.length === 4, `queue shows 4 drafts (${queue.data.comments.length})`);
    assert(queue.data.counts.pending === 4, `counts.pending = 4 (${queue.data.counts.pending})`);
    const queueAll = await listReq();
    assert(queueAll.data.counts.pending === 4, "pending count on unfiltered list too");

    /* ── 4. emergency stop freezes the engine ───────────────────────────── */
    console.log("── emergency stop ────────────────────────────────────────────");
    pushThread(googleStub, {
      id: "yt_c_emerg",
      author: "Early Echo",
      handle: "@earlyecho",
      text: "Is the new camera out yet? Waiting to buy!",
      likes: 2,
      publishedAt: "2026-12-20T08:00:00Z",
      replies: [],
    });

    const stop = await jsonReq("/api/automation/emergency", {
      method: "POST",
      jar,
      body: { on: true },
    });
    assert(stop.res.status === 200, `emergency on → 200 (got ${stop.res.status})`);
    assert(stop.data.automation.emergencyStop === true, "emergency flag persisted");
    assert(stop.data.status.emergencyStop === true, "status reflects emergency");

    const tStopped = await tick({ force: true });
    assert(tStopped.data.result.enqueued.syncs === 0, "no syncs enqueued while stopped");
    assert(tStopped.data.result.enqueued.processes === 0, "no processing while stopped");
    assert(tStopped.data.result.processed === 0, "nothing ran while stopped");
    list = await listReq();
    assert(
      !byYt(list, "yt_c_emerg"),
      "stopped engine did not sync the new comment"
    );

    const resume = await jsonReq("/api/automation/emergency", {
      method: "POST",
      jar,
      body: { on: false },
    });
    assert(resume.data.automation.emergencyStop === false, "emergency released");
    const tResume = await tick({ force: true });
    assert(tResume.data.result.enqueued.syncs === 2, "force sync after resume");
    list = await listReq();
    assert(Boolean(byYt(list, "yt_c_emerg")), "comment synced after resume");

    /* ── 5. Mode 1: explicit opt-in publishes through the queue ─────────── */
    console.log("── automatic mode (explicit opt-in) ──────────────────────────");
    const setAuto = await jsonReq("/api/automation", {
      method: "PUT",
      jar,
      body: {
        engineEnabled: true,
        autoReply: true,
        reviewBeforeSend: false,
        quietHoursEnabled: false,
        minDelaySeconds: 0,
      },
    });
    assert(setAuto.res.status === 200, `auto mode saved → 200 (got ${setAuto.res.status})`);
    assert(setAuto.data.status.mode === "automatic", "status mode = automatic");

    const tAuto = await tick();
    assert(tAuto.data.result.enqueued.processes === 1, "emergency comment queued for processing");
    const emerg = byYt(list = await listReq(), "yt_c_emerg");
    assert(emerg.reply?.status === "published", "engine published the reply", emerg.reply?.status);
    assert(emerg.status === "replied", "comment marked replied");
    assert(
      googleStub._state.commentsPosted.length === posted0 + 1,
      "exactly one reply reached YouTube",
      String(googleStub._state.commentsPosted.length)
    );
    assert(
      googleStub._state.commentsPosted.at(-1)?.parentId === "yt_c_emerg",
      "reply posted to the right thread"
    );

    // Engine publishes never re-fire (dedup + published guard).
    const tAgain = await tick();
    assert(
      googleStub._state.commentsPosted.length === posted0 + 1,
      "no duplicate publish on the next tick"
    );

    /* ── 6. min-delay defers publish jobs; settings changes react ───────── */
    console.log("── min delay between replies ────────────────────────────────");
    await jsonReq("/api/automation", {
      method: "PUT",
      jar,
      body: { minDelaySeconds: 60 },
    });
    pushThread(googleStub, {
      id: "yt_c_delay",
      author: "Late Larry",
      handle: "@latelarry",
      text: "Love this, amazing work!",
      likes: 5,
      publishedAt: "2026-12-20T09:00:00Z",
      replies: [],
    });
    await tick({ force: true }); // sync the new comment
    const tDelay = await tick(); // process → draft + publish job → deferred
    const delayList = await listReq();
    const delayed = byYt(delayList, "yt_c_delay");
    assert(delayed.reply?.status === "draft", "drafted while min-delay holds", delayed.reply?.status);
    assert(
      googleStub._state.commentsPosted.length === posted0 + 1,
      "min delay prevented publishing"
    );
    assert(tDelay.data.status.queue.pending >= 1, "publish job pending with future run_after");

    await jsonReq("/api/automation", { method: "PUT", jar, body: { minDelaySeconds: 0 } });
    await sleep(250); // beyond AUTOMATION_RECHECK_MS so the job re-claims
    await tick();
    const delayAfter = await listReq();
    assert(
      byYt(delayAfter, "yt_c_delay").reply?.status === "published",
      "publishes once the delay is lifted"
    );
    assert(
      googleStub._state.commentsPosted.length === posted0 + 2,
      "second reply reached YouTube"
    );

    /* ── 7. category rules: skip ────────────────────────────────────────── */
    console.log("── category rules: skip ──────────────────────────────────────");
    await jsonReq("/api/automation", {
      method: "PUT",
      jar,
      body: { categoryRules: { positive: "skip" } },
    });
    pushThread(googleStub, {
      id: "yt_c_skip",
      author: "Skippy Sam",
      handle: "@skippysam",
      text: "Amazing as always, love it!",
      likes: 1,
      publishedAt: "2026-12-20T10:00:00Z",
      replies: [],
    });
    await tick({ force: true });
    await tick();
    const skipList = await listReq();
    const skipped = byYt(skipList, "yt_c_skip");
    assert(skipped.status === "skipped", "positive comment skipped by rule", skipped.status);
    assert(!skipped.reply, "skipped comment has no draft");

    /* ── 8. spam never auto-publishes even in Mode 1 ────────────────────── */
    console.log("── spam review override in automatic mode ────────────────────");
    pushThread(googleStub, {
      id: "yt_c_spam2",
      author: "Bot Bob",
      handle: "@botbob",
      text: "BUY CHEAP FOLLOWERS at spam.example NOW",
      likes: 0,
      publishedAt: "2026-12-20T11:00:00Z",
      replies: [],
    });
    await tick({ force: true });
    await tick();
    const spamList = await listReq();
    const spam2 = byYt(spamList, "yt_c_spam2");
    assert(spam2.classification === "spam", "second spam detected", spam2.classification);
    assert(spam2.reply?.status === "draft", "spam draft queued, not published", spam2.reply?.status);
    assert(
      googleStub._state.commentsPosted.length === posted0 + 2,
      "spam never reached YouTube"
    );

    /* ── 9. daily cap defers without burning AI attempts ────────────────── */
    console.log("── daily cap ────────────────────────────────────────────────");
    await jsonReq("/api/automation", { method: "PUT", jar, body: { maxRepliesPerDay: 2 } });
    pushThread(googleStub, {
      id: "yt_c_cap",
      author: "Capped Cara",
      handle: "@cappedcara",
      text: "What lens is that? Looks cinematic.",
      likes: 3,
      publishedAt: "2026-12-20T12:00:00Z",
      replies: [],
    });
    await tick({ force: true });
    await tick(); // process → cap reached → deferred to (re-checked) midnight
    const capList = await listReq();
    const capped = byYt(capList, "yt_c_cap");
    assert(!capped.reply, "cap-held comment has no draft yet");
    assert(capped.classification == null, "cap check runs BEFORE spending AI");
    assert(capped.automationAttempts === 0, "no AI attempt burned by the cap");
    const capStatus = (await jsonReq("/api/automation", { jar })).data.status;
    assert(capStatus.queue.pending >= 1, "cap-held job waits in the queue");

    await jsonReq("/api/automation", { method: "PUT", jar, body: { maxRepliesPerDay: 50 } });
    await sleep(250); // re-check horizon passed → job re-claims with the new cap
    await tick();
    const capAfter = await listReq();
    assert(
      byYt(capAfter, "yt_c_cap").reply?.status === "published",
      "publishes after the cap is raised"
    );

    /* ── 10. per-channel switch ─────────────────────────────────────────── */
    console.log("── per-channel automation switch ─────────────────────────────");
    const chPatch = await jsonReq(`/api/channels/${alpha.id}`, {
      method: "PATCH",
      jar,
      body: { automation_enabled: false },
    });
    assert(chPatch.res.status === 200, `channel PATCH → 200 (got ${chPatch.res.status})`);
    assert(chPatch.data.channel.automationEnabled === false, "channel engine switch off");

    const beforeCount = realComments(await listReq()).length;
    pushThread(googleStub, {
      id: "yt_c_paused",
      author: "Paused Pat",
      handle: "@pausedpat",
      text: "Do you stream on twitch too?",
      likes: 4,
      publishedAt: "2026-12-20T13:00:00Z",
      replies: [],
    });
    await tick({ force: true });
    assert(
      realComments(await listReq()).length === beforeCount,
      "disabled channel is not synced"
    );

    await jsonReq(`/api/channels/${alpha.id}`, {
      method: "PATCH",
      jar,
      body: { automation_enabled: true },
    });
    await tick({ force: true });
    await tick();
    const pausedList = await listReq();
    const paused = byYt(pausedList, "yt_c_paused");
    assert(Boolean(paused), "comment synced after re-enabling");
    assert(paused.reply?.status === "published", "and processed end to end");

    /* ── 11. AI failures retry, surface, and recover ────────────────────── */
    console.log("── AI failure retries + surfaced error + recovery ────────────");
    const downKey = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: AI_DOWN_KEY, label: "Broken key", model: "gpt-4o-mini" },
    });
    assert(downKey.res.status === 201, `down key saved → 201 (got ${downKey.res.status})`);

    pushThread(googleStub, {
      id: "yt_c_retry",
      author: "Retry Rita",
      handle: "@retryrita",
      text: "Does this camera work in low light?",
      likes: 1,
      publishedAt: "2026-12-20T14:00:00Z",
      replies: [],
    });
    await tick({ force: true }); // sync only

    const r1 = await tick(); // attempt 1 fails (key contains "down" → 500)
    const retryJobPending = r1.data.result.outcomes.find((o) => o.type === "process_comment");
    assert(retryJobPending?.kind === "fail", "first AI failure recorded", JSON.stringify(r1.data.result.outcomes));
    assert(r1.data.result.enqueued.processes === 1, "first attempt queued this tick");

    await sleep(200);
    const r2 = await tick(); // attempt 2
    assert(
      r2.data.result.outcomes.some((o) => o.type === "process_comment" && o.kind === "fail"),
      "second attempt failed too"
    );
    assert(r2.data.result.enqueued.processes === 0, "still deduped while retrying");

    await sleep(450); // covers backoff 100 + 200 + margin
    const r3 = await tick(); // attempt 3 → terminal failure
    const afterFail = await jsonReq("/api/automation", { jar });
    const failStatus = afterFail.data.status;
    assert(failStatus.queue.failed >= 1, "failed job surfaced in status", JSON.stringify(failStatus.queue));
    assert(
      failStatus.lastError && /AI classification failed/.test(failStatus.lastError.message),
      "lastError shows the real AI failure",
      failStatus.lastError?.message
    );

    list = await listReq();
    const retried = byYt(list, "yt_c_retry");
    assert(!retried.reply, "no draft after exhausted retries");
    assert(retried.automationAttempts === 3, `comment burned 3 attempts (${retried.automationAttempts})`);

    // Recovery: pin the working key + raise the retry budget.
    const validKeyId = addKey.data?.key?.id ?? addKey.data?.aiKey?.id ?? addKey.data?.id;
    assert(Boolean(validKeyId), "valid key id available for recovery", JSON.stringify(addKey.data));
    await jsonReq("/api/automation", {
      method: "PUT",
      jar,
      body: { aiKeyId: validKeyId, maxGenerationRetries: 5 },
    });
    await tick();
    const recovered = byYt(list = await listReq(), "yt_c_retry");
    assert(recovered.reply?.status === "published", "recovered and published after key fix", recovered.reply?.status);

    /* ── 12. dashboard HTML shows real status ───────────────────────────── */
    console.log("── dashboard status + activity ───────────────────────────────");
    const autoHtml = await (await req("/dashboard/automation", { jar })).text();
    assert(autoHtml.includes("Engine status"), "automation page shows engine status");
    assert(autoHtml.includes("Emergency stop"), "emergency control rendered");
    assert(/Mode 1 · Fully automatic/.test(autoHtml), "current mode rendered");
    assert(autoHtml.includes("Background worker disabled"), "scheduler state rendered honestly");

    const commentsHtml = await (await req("/dashboard/comments", { jar })).text();
    assert(/Queue \d+/.test(commentsHtml), "approval queue count on comments page");

    // The activity API is server-side paginated (default25/page) — collect
    // every page so the full history can be asserted.
    const allEvents = [];
    const types = new Set();
    for (let page = 1; page <= 50; page++) {
      const activity = await jsonReq(`/api/activity?page=${page}&pageSize=100`, { jar });
      const evs = activity.data?.events ?? [];
      for (const e of evs) {
        allEvents.push(e);
        types.add(e.type);
      }
      if (evs.length === 0 || allEvents.length >= (activity.data?.total ?? 0)) break;
    }
    assert(types.has("comment.sync"), "activity: engine syncs logged");
    assert(types.has("comment.classify"), "activity: engine classification logged");
    assert(types.has("reply.generate"), "activity: engine drafts logged");
    assert(
      allEvents.some(
        (e) => e.type === "reply.publish" && /automation/i.test(e.title)
      ),
      "activity: engine publish logged as automation"
    );
    assert(types.has("automation.update"), "activity: settings changes logged");
    assert(types.has("automation.stop"), "activity: emergency stop logged");
    assert(types.has("automation.resume"), "activity: resume logged");
    assert(types.has("comment.skip"), "activity: rule skips logged");

    const finalAuto = await jsonReq("/api/automation", { jar });
    assert(finalAuto.data.status.mode === "automatic", "final status mode automatic");
    assert(finalAuto.data.status.lastTickAt != null, "last tick time recorded");
    assert(finalAuto.data.automation.lastPublishAt != null, "engine tracks last publish");

    /* ── 13. no secrets in client bundles ───────────────────────────────── */
    console.log("── bundle scan ───────────────────────────────────────────────");
    const staticDir = path.join(ROOT, DIST, "static");
    const chunks = [];
    (function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (/\.(js|css)$/.test(entry.name)) chunks.push(fs.readFileSync(p, "utf8"));
      }
    })(staticDir);
    const all = chunks.join("\n");
    assert(chunks.length > 0, `bundle chunks scanned (${chunks.length})`);
    assert(!all.includes("stub-service-role-key"), "service role key not in client bundles");
    assert(!all.includes(CLIENT_SECRET), "OAuth client secret not in client bundles");
    assert(!all.includes(AI_KEY) && !all.includes(AI_DOWN_KEY), "AI keys not in client bundles");
    assert(!all.includes("yt_at_"), "YouTube tokens not in client bundles");
    assert(!all.includes("engine-tester@example.com"), "test email not baked into bundles");
  } finally {
    console.log("── shutting down ─────────────────────────────────────────────");
    killChildren();
    await supaStub.close();
    await googleStub.close();
    await aiStub.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
