/**
 * Background job recovery + production cron endpoint integration test —
 * REAL production build against local protocol stubs (Supabase wire stub,
 * Google/YouTube API stub, AI stub).
 *
 * Covers the production-hardening work (FIX1–FIX4):
 *   - stale-job recovery: `running` claims older than the timeout are
 *     returned to `pending` (configurable via AUTOMATION_STALE_LOCK_MS),
 *     recorded in the activity log as `automation.recover`
 *   - healthy claims are NEVER stolen (fresh `running` lock untouched)
 *   - retry limits respected: an interrupted job at max_attempts → `failed`
 *   - concurrent job claiming: parallel ticks drain jobs without conflict
 *     and the claim guard still holds under concurrency; jobs scheduled for
 *     the future are not claimed
 *   - retry exhaustion: a job at attempts = max_attempts-1 fails into a
 *     terminal `failed` state with last_error set
 *   - cron endpoint authorization: missing/wrong secret → 401, correct
 *     Bearer or x-cron-secret → 200 {ok, users, skipped, lastTickAt};
 *     a server booted WITHOUT CRON_SECRET answers 503 with setup guidance
 *   - emergency stop on the cron path: stopped users are skipped entirely
 *     (fixture untouched), resume processes them again
 *
 * AUTOMATION_TICK_MS=0 keeps the in-process scheduler off — every pass here
 * is a deterministic POST /api/automation/tick or POST /api/automation/cron
 * (both run the same runTick code path).
 *
 * Run: npm run test:recovery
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
const AUX_PORT = 3212; // second server WITHOUT CRON_SECRET (503 test)
const SUPABASE_STUB_PORT = 3999;
const GOOGLE_STUB_PORT = 4001;
const AI_STUB_PORT = 4002;
const APP = `http://127.0.0.1:${APP_PORT}`;
const AUX = `http://127.0.0.1:${AUX_PORT}`;
const DIST = ".next-test";

const AUTH_SECRET = "recovery-test-secret-0123456789abcdef";
const CLIENT_ID = "recovery-test-client.apps.googleusercontent.com";
const CLIENT_SECRET = "recovery-test-secret-do-not-leak";
const CRON_SECRET = "recovery-cron-secret-0123456789abcdef";
const STALE_MS = 300_000; // default timeout — stale fixtures are hours old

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
function spawnServer(env, port = APP_PORT) {
  const child = spawn("npx", ["next", "start", "-p", String(port)], {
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
    // Scheduler off (deterministic manual ticks/cron), fast retry/backoff.
    AUTOMATION_TICK_MS: "0",
    AUTOMATION_RETRY_BACKOFF_MS: "100",
    AUTOMATION_RECHECK_MS: "100",
    // Cron endpoint enabled for this suite (the 503 path boots a second
    // server with this variable removed).
    CRON_SECRET,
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

    /* ── setup: register, connect channels, seed the fixtures ───────────── */
    console.log("── setup: register, oauth connect, manual channel ─────────────");
    const jar = {};
    const reg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar,
      body: {
        name: "Recovery Tester",
        email: "recovery-tester@example.com",
        password: "recoveryPass123",
        confirm: "recoveryPass123",
        acceptTerms: true,
      },
    });
    assert(reg.res.status === 201, `register → 201 (got ${reg.res.status})`);

    // Seed the automation_rules row (engine on, emergency off by default).
    const auto0 = await jsonReq("/api/automation", { jar });
    assert(auto0.res.status === 200, `automation settings → 200 (got ${auto0.res.status})`);
    assert(auto0.data?.automation?.engineEnabled === true, "engine enabled by default");
    assert(auto0.data?.automation?.emergencyStop === false, "emergency off by default");

    const acct = await jsonReq("/api/account", { jar });
    const userId = acct.data?.user?.id;
    assert(Boolean(userId), "user id available");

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
    const channels = channelsRes.data?.channels ?? [];
    const oauthChannel = channels.find((c) => c.title === "Alpha Experiments");
    assert(Boolean(oauthChannel?.id), "oauth channel stored");

    const manualRes = await jsonReq("/api/channels", {
      method: "POST",
      jar,
      body: { title: "Manual Recovery Channel", handle: "@manual-recovery", subscribers: 10 },
    });
    assert(manualRes.res.status === 201, `manual channel → 201 (got ${manualRes.res.status})`);
    const manualChannelId = manualRes.data?.channel?.id;
    assert(Boolean(manualChannelId), "manual channel id returned");

    // Drop stored OAuth tokens so every YouTube sync fails deterministically
    // (YouTubeAuthError → failJob → attempts++ → terminal at max_attempts).
    // This is what the retry-exhaustion and emergency fixtures rely on.
    const tokenRows = supaStub._state.tables.get("oauth_tokens") ?? [];
    const keptTokens = tokenRows.filter((r) => r.user_id !== userId);
    supaStub._state.tables.set(
      "oauth_tokens",
      keptTokens.length ? keptTokens : tokenRows.filter(() => false)
    );
    assert(
      (supaStub._state.tables.get("oauth_tokens") ?? []).every((r) => r.user_id !== userId),
      "oauth tokens removed (syncs will fail honestly)"
    );

    /* ── fixture helpers ────────────────────────────────────────────────── */
    let fixtureSeq = 0;
    function insertJob({ type = "sync_channel", status = "pending", channelId, dedup, attempts = 0, max = 3, runAfter, lockedAt = null }) {
      fixtureSeq += 1;
      const now = new Date().toISOString();
      const row = {
        id: `00000000-0000-4000-8000-0000000000${String(fixtureSeq).padStart(2, "0")}`,
        user_id: userId,
        type,
        status,
        payload: { channelId },
        dedup_key: dedup ?? `recovery-fixture-${fixtureSeq}`,
        run_after: runAfter ?? now,
        attempts,
        max_attempts: max,
        last_error: null,
        locked_at: lockedAt,
        created_at: now,
        updated_at: now,
      };
      const tbl = supaStub._state.tables.get("automation_jobs") ?? [];
      tbl.push(row);
      supaStub._state.tables.set("automation_jobs", tbl);
      return row;
    }
    const getJob = (dedup) =>
      (supaStub._state.tables.get("automation_jobs") ?? []).find((r) => r.dedup_key === dedup);
    const tick = (body = {}) =>
      jsonReq("/api/automation/tick", { method: "POST", jar, body });
    const cron = (headers = {}) =>
      jsonReq("/api/automation/cron", { method: "POST", headers });
    const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

    /* ── 1. stale-job recovery + healthy-claim guard + retry limit ──────── */
    console.log("── stale-job recovery ─────────────────────────────────────────");
    insertJob({
      status: "running",
      channelId: manualChannelId,
      dedup: "recovery-fresh-running",
      lockedAt: new Date().toISOString(), // healthy claim — must NOT be stolen
    });
    insertJob({
      status: "running",
      channelId: manualChannelId,
      dedup: "recovery-stale-requeue",
      lockedAt: hoursAgo(2), // dead worker → requeued → claimed → succeeded
    });
    insertJob({
      status: "running",
      channelId: oauthChannel.id,
      dedup: "recovery-stale-exhausted",
      attempts: 3,
      max: 3,
      lockedAt: hoursAgo(2), // dead worker with spent budget → failed, not requeued
    });

    const t1 = await tick();
    assert(t1.res.status === 200, `tick → 200 (got ${t1.res.status})`);
    assert(
      t1.data?.result?.recovered?.recovered === 1,
      "one stale job requeued",
      JSON.stringify(t1.data?.result?.recovered)
    );
    assert(
      t1.data?.result?.recovered?.failed === 1,
      "one stale job failed (retry budget spent)",
      JSON.stringify(t1.data?.result?.recovered)
    );

    const fresh = getJob("recovery-fresh-running");
    assert(fresh?.status === "running", "healthy claim untouched (not stolen)", fresh?.status);
    assert(Boolean(fresh?.locked_at), "healthy claim keeps its lock");

    const requeued = getJob("recovery-stale-requeue");
    assert(requeued?.status === "succeeded", "requeued job ran to success", requeued?.status);

    const exhaustedStale = getJob("recovery-stale-exhausted");
    assert(exhaustedStale?.status === "failed", "exhausted stale job → failed", exhaustedStale?.status);
    assert(exhaustedStale?.attempts === 3, "attempts preserved (no reset)", String(exhaustedStale?.attempts));

    const act = await jsonReq("/api/activity?type=automation&pageSize=100", { jar });
    const recoverEv = (act.data?.events ?? []).find((e) => e.type === "automation.recover");
    assert(Boolean(recoverEv), "automation.recover recorded in activity log");
    assert(
      recoverEv && /Interrupted jobs recovered \(1 requeued, 1 failed\)/.test(recoverEv.title),
      "recovery activity title reports counts",
      recoverEv?.title
    );
    assert(
      recoverEv && recoverEv.detail.includes(`Stale lock older than ${STALE_MS / 1000}s`),
      "recovery activity detail reports the timeout",
      recoverEv?.detail
    );

    /* ── 2. claim gates: future run_after + parallel ticks ──────────────── */
    console.log("── concurrent job claiming ────────────────────────────────────");
    insertJob({
      channelId: manualChannelId,
      dedup: "recovery-future-run-after",
      runAfter: new Date(Date.now() + 60_000).toISOString(),
    });
    insertJob({ channelId: manualChannelId, dedup: "recovery-parallel-a" });
    insertJob({ channelId: manualChannelId, dedup: "recovery-parallel-b" });

    const [pa, pb] = await Promise.all([tick(), tick()]);
    assert(pa.res.status === 200 && pb.res.status === 200, "parallel ticks both → 200");

    assert(getJob("recovery-parallel-a")?.status === "succeeded", "parallel fixture A drained");
    assert(getJob("recovery-parallel-b")?.status === "succeeded", "parallel fixture B drained");
    assert(
      getJob("recovery-future-run-after")?.status === "pending",
      "future job not claimed",
      getJob("recovery-future-run-after")?.status
    );
    assert(
      getJob("recovery-fresh-running")?.status === "running",
      "healthy claim still untouched after parallel ticks"
    );

    /* ── 3. retry exhaustion (attempts = max-1 → terminal failed) ───────── */
    console.log("── retry exhaustion ───────────────────────────────────────────");
    insertJob({
      channelId: oauthChannel.id,
      dedup: "recovery-exhaust-attempt",
      attempts: 2,
      max: 3,
    });
    const t3 = await tick();
    assert(t3.res.status === 200, `tick → 200 (got ${t3.res.status})`);
    const exhaust = getJob("recovery-exhaust-attempt");
    assert(exhaust?.status === "failed", "final attempt fails terminally", exhaust?.status);
    assert(exhaust?.attempts === 3, "attempts incremented to max", String(exhaust?.attempts));
    assert(Boolean(exhaust?.last_error), "last_error set on terminal failure");

    /* ── 4. cron endpoint authorization ─────────────────────────────────── */
    console.log("── cron endpoint auth ─────────────────────────────────────────");
    const noAuth = await cron();
    assert(noAuth.res.status === 401, `no secret → 401 (got ${noAuth.res.status})`);
    const badBearer = await cron({ authorization: "Bearer wrong-secret-value" });
    assert(badBearer.res.status === 401, `wrong Bearer → 401 (got ${badBearer.res.status})`);
    const badHeader = await cron({ "x-cron-secret": "also-wrong" });
    assert(badHeader.res.status === 401, `wrong x-cron-secret → 401 (got ${badHeader.res.status})`);
    const wrongLen = await cron({ authorization: `Bearer ${CRON_SECRET}x` });
    assert(wrongLen.res.status === 401, `longer wrong secret → 401 (got ${wrongLen.res.status})`);

    const goodBearer = await cron({ authorization: `Bearer ${CRON_SECRET}` });
    assert(goodBearer.res.status === 200, `valid Bearer → 200 (got ${goodBearer.res.status})`);
    assert(goodBearer.data?.ok === true, "cron response ok:true");
    assert(goodBearer.data?.users === 1, "one user engine ticked", String(goodBearer.data?.users));
    assert(goodBearer.data?.skipped === false, "no pass overlap");
    assert(Boolean(goodBearer.data?.lastTickAt), "lastTickAt reported");

    const goodHeader = await cron({ "x-cron-secret": CRON_SECRET });
    assert(goodHeader.res.status === 200, `valid x-cron-secret → 200 (got ${goodHeader.res.status})`);

    /* ── 5. server without CRON_SECRET → 503 ────────────────────────────── */
    console.log("── cron endpoint without CRON_SECRET ──────────────────────────");
    const auxEnv = { ...env };
    delete auxEnv.CRON_SECRET;
    await freePort(AUX_PORT);
    spawnServer(auxEnv, AUX_PORT);
    await waitForHttp(`${AUX}/login`);
    const auxRes = await fetch(`${AUX}/api/automation/cron`, { method: "POST" });
    const auxBody = await auxRes.json().catch(() => null);
    assert(auxRes.status === 503, `missing CRON_SECRET → 503 (got ${auxRes.status})`);
    assert(
      auxBody && typeof auxBody.error === "string" && auxBody.error.includes("CRON_SECRET"),
      "503 explains how to configure CRON_SECRET",
      auxBody?.error
    );
    killChildren(); // main + aux (ports freed for later suites)

    /* ── 6. emergency stop respected on the cron path ───────────────────── */
    // Restart the main server (killChildren stopped everything above).
    await freePort(APP_PORT);
    spawnServer(env);
    await waitForHttp(`${APP}/login`);

    console.log("── emergency stop on the cron path ────────────────────────────");
    insertJob({ channelId: oauthChannel.id, dedup: "recovery-emergency-fixture" });

    const stop = await jsonReq("/api/automation/emergency", {
      method: "POST",
      jar,
      body: { on: true },
    });
    assert(stop.res.status === 200, `emergency on → 200 (got ${stop.res.status})`);
    assert(stop.data?.status?.emergencyStop === true, "emergency flag persisted");

    const cronStopped = await cron({ authorization: `Bearer ${CRON_SECRET}` });
    assert(cronStopped.res.status === 200, `cron during stop → 200 (got ${cronStopped.res.status})`);
    assert(
      cronStopped.data?.users === 0,
      "stopped user skipped by the cron pass",
      String(cronStopped.data?.users)
    );
    const untouched = getJob("recovery-emergency-fixture");
    assert(untouched?.status === "pending", "fixture untouched during emergency", untouched?.status);
    assert(untouched?.attempts === 0, "fixture attempts untouched", String(untouched?.attempts));

    const resume = await jsonReq("/api/automation/emergency", {
      method: "POST",
      jar,
      body: { on: false },
    });
    assert(resume.data?.status?.emergencyStop === false, "emergency released");

    const cronResumed = await cron({ authorization: `Bearer ${CRON_SECRET}` });
    assert(cronResumed.res.status === 200, `cron after resume → 200 (got ${cronResumed.res.status})`);
    assert(
      cronResumed.data?.users === 1,
      "user processed again after resume",
      String(cronResumed.data?.users)
    );
    const processed = getJob("recovery-emergency-fixture");
    assert(processed?.attempts === 1, "fixture ran exactly once after resume", String(processed?.attempts));
    assert(
      processed?.status === "pending" || processed?.status === "failed",
      "fixture left in a retry state (sync failed honestly)",
      processed?.status
    );
  } finally {
    killChildren();
    try {
      await supaStub.close();
      await googleStub.close();
      await aiStub.close();
    } catch {
      /* already closed */
    }
  }

  console.log(`\njob-recovery: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
