/**
 * Login/register rate-limiting integration test — FIX2 from the final
 * production audit. REAL production build against local protocol stubs.
 *
 * Covers:
 *   - normal requests: valid login attempts inside the window answer the
 *     normal 401 (wrong password) — never 429
 *   - exceeded limits: one more attempt → 429 with a clear message, a
 *     Retry-After header, and NO hint about whether the email exists
 *   - retry behavior: after the window elapses the client is served again
 *   - isolation: a different client (X-Forwarded-For) has its own bucket;
 *     the register route has its own scope (registration still works while
 *     login is throttled); password reset keeps working too
 *
 * The suite boots the app with AUTH_RATE_LIMIT_MAX=5 and
 * AUTH_RATE_LIMIT_WINDOW_MS=2000 so limits are hit quickly and deterministically.
 *
 * Run: npm run test:ratelimit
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

const AUTH_SECRET = "ratelimit-test-secret-0123456789";
const CLIENT_ID = "ratelimit-test-client.apps.googleusercontent.com";
const CLIENT_SECRET = "ratelimit-test-secret-do-not-leak";
const MAX = 5;
const WINDOW_MS = 2000;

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
    AUTOMATION_TICK_MS: "0", // deterministic: no background scheduler
    // Tight limits so the suite hits them in milliseconds.
    AUTH_RATE_LIMIT_MAX: String(MAX),
    AUTH_RATE_LIMIT_WINDOW_MS: String(WINDOW_MS),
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

    const EMAIL = "rate-limit-tester@example.com";
    const registerBody = (email) => ({
      name: "Rate Tester",
      email,
      password: "ratePass123",
      confirm: "ratePass123",
      acceptTerms: true,
    });
    const login = (email, ip) =>
      jsonReq("/api/auth/login", {
        method: "POST",
        body: { email, password: "wrong-password-123" },
        headers: ip ? { "x-forwarded-for": ip } : {},
      });
    const register = (email, ip) =>
      jsonReq("/api/auth/register", {
        method: "POST",
        body: registerBody(email),
        headers: ip ? { "x-forwarded-for": ip } : {},
      });

    /* ── 1. normal requests inside the window ───────────────────────────── */
    console.log("── normal requests (inside the limit) ─────────────────────────");
    const reg0 = await register(EMAIL);
    assert(reg0.res.status === 201, `first register → 201 (got ${reg0.res.status})`);

    for (let i = 1; i <= 3; i++) {
      const r = await login(EMAIL);
      assert(
        r.res.status === 401,
        `normal login attempt ${i}/3 → 401 (got ${r.res.status})`,
        JSON.stringify(r.data)
      );
    }
    assert(
      (await login(EMAIL)).res.status === 401,
      "4th attempt still inside window → 401"
    );
    assert(
      (await login(EMAIL)).res.status === 401,
      `5th attempt hits the max exactly → 401 (limit=${MAX})`
    );

    /* ── 2. exceeded → 429, generic message, Retry-After ────────────────── */
    console.log("── exceeded limit → 429 ────────────────────────────────────────");
    const blocked = await login(EMAIL);
    assert(blocked.res.status === 429, `6th attempt → 429 (got ${blocked.res.status})`);
    assert(
      typeof blocked.data?.error === "string" && /Too many attempts/.test(blocked.data.error),
      "clear retry message",
      blocked.data?.error
    );
    assert(
      typeof blocked.data?.error === "string" && !blocked.data.error.includes(EMAIL),
      "message never mentions the email (no enumeration)",
      blocked.data?.error
    );
    const retryAfter = Number(blocked.res.headers.get("retry-after"));
    assert(
      Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= Math.ceil(WINDOW_MS / 1000),
      "Retry-After header within the window",
      String(blocked.res.headers.get("retry-after"))
    );

    /* ── 3. isolation: other client IP, other route ─────────────────────── */
    console.log("── isolation between clients and routes ───────────────────────");
    const otherIp = await login(EMAIL, "203.0.113.7");
    assert(
      otherIp.res.status === 401,
      `different client (X-Forwarded-For) has its own bucket → 401 (got ${otherIp.res.status})`
    );
    const stillBlocked = await login(EMAIL);
    assert(
      stillBlocked.res.status === 429,
      `original client still throttled → 429 (got ${stillBlocked.res.status})`
    );
    const regWhileBlocked = await register("rate-limit-tester-2@example.com");
    assert(
      regWhileBlocked.res.status === 201,
      `register scope independent — sign-up works while login is throttled → 201 (got ${regWhileBlocked.res.status})`,
      JSON.stringify(regWhileBlocked.data)
    );
    const reset = await jsonReq("/api/auth/reset-password", {
      method: "POST",
      body: { email: EMAIL },
    });
    assert(
      reset.res.status === 200,
      `password reset untouched by the login limiter → 200 (got ${reset.res.status})`,
      JSON.stringify(reset.data)
    );

    /* ── 4. retry: window expiry restores service ───────────────────────── */
    console.log("── retry after the window ─────────────────────────────────────");
    await sleep(WINDOW_MS + 500);
    const after = await login(EMAIL);
    assert(
      after.res.status === 401,
      `after the window the client is served again → 401 (got ${after.res.status})`,
      JSON.stringify(after.data)
    );
    const afterRegister = await register("rate-limit-tester-3@example.com");
    assert(
      afterRegister.res.status === 201,
      `register works after its own window too → 201 (got ${afterRegister.res.status})`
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

  console.log(`\nauth-rate-limit: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
