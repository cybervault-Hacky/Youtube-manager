/**
 * Auth-flow integration test — boots the REAL production Next.js build against
 * a local GoTrue/PostgREST-compatible stub (tests/helpers/stub-supabase.mjs)
 * and exercises the required flows end-to-end over HTTP:
 *
 *   registration → session cookie → protected dashboard (200/307)
 *   login (correct + wrong password) → duplicate registration 409
 *   session persistence → logout → 401 + redirect
 *   password reset: recover email → verify link → PKCE exchange → new password
 *   Google sign-in: /authorize → /auth/callback code exchange → session
 *   two-user API data isolation (channels, comments, account)
 *   real channels receive NO sample comments; the demo seeds labelled ones
 *   no SUPABASE_SERVICE_ROLE material in client bundles
 *
 * When NEXT_PUBLIC_SUPABASE_URL/ANON_KEY are provided in the environment
 * (RUN_LIVE_SUPABASE=1), the same flows run against a real Supabase project
 * instead of the stub.
 *
 * Run: npm run test:auth   (builds into .next-test first)
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStubSupabase } from "./helpers/stub-supabase.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_PORT = 3100;
const STUB_PORT = 3999;
const APP = `http://127.0.0.1:${APP_PORT}`;
const DIST = ".next-test";

const LIVE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const LIVE = process.env.RUN_LIVE_SUPABASE === "1" && LIVE_URL?.startsWith("http");
const ANON_KEY = LIVE ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : "stub-anon-key";

let passed = 0;
let failed = 0;
const fail = (label, detail = "") => {
  failed++;
  console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
};
const ok = (label) => {
  passed++;
  console.log(`  ok   ${label}`);
};
function assert(cond, label, detail) {
  if (cond) ok(label);
  else fail(label, detail);
}

/* ── cookie jar ─────────────────────────────────────────────────────────── */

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

/* ── process helpers ────────────────────────────────────────────────────── */

const children = [];
function spawnTracked(cmd, args, opts) {
  // detached → own process group so teardown kills npx AND next together
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], detached: true, ...opts });
  child.stdout.on("data", () => {});
  child.stderr.on("data", (d) => process.stderr.write(`[${child.pid}] ${d}`));
  children.push(child);
  return child;
}

/** Kill whatever LISTENs on a TCP port (via /proc socket inodes) — the inner
 *  `next-server` process has no port in its cmdline, so pkill -f misses it. */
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
      /* process vanished or not ours */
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
        /* already dead */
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
      /* not up yet */
    }
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${url}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

function killAll() {
  void freePort(APP_PORT).catch(() => {});
  for (const c of children) {
    if (!c.pid) continue;
    try {
      process.kill(-c.pid, "SIGTERM"); // whole group (npx + next)
    } catch {
      try {
        c.kill("SIGTERM");
      } catch {
        /* already dead */
      }
    }
  }
}
process.on("exit", killAll);
process.on("SIGINT", () => {
  killAll();
  process.exit(130);
});

/* ── main ───────────────────────────────────────────────────────────────── */

async function main() {
  let stub = null;
  if (!LIVE) {
    console.log("── starting local GoTrue/PostgREST stub ───────────────────────");
    stub = createStubSupabase({ autoconfirm: true });
    await stub.listen(STUB_PORT);
    console.log(`  stub listening on ${STUB_PORT}`);
  } else {
    console.log(`── RUN_LIVE_SUPABASE=1 → testing against ${LIVE_URL} ──`);
  }

  const env = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_DIST_DIR: DIST,
    NEXT_PUBLIC_SUPABASE_URL: LIVE ? LIVE_URL : `http://127.0.0.1:${STUB_PORT}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: LIVE
      ? process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""
      : "stub-service-role-key",
    AUTH_SECRET: "auth-flow-test-secret-0123456789abcdef",
    SITE_URL: APP,
    AUTOMATION_TICK_MS: "0",
  };

  try {
    console.log("── building production bundle (.next-test) ────────────────────");
    const build = spawnSync("npx", ["next", "build"], {
      cwd: ROOT,
      env,
      encoding: "utf8",
      timeout: 300000,
    });
    if (build.status !== 0) {
      console.error(build.stdout?.slice(-4000));
      console.error(build.stderr?.slice(-4000));
      throw new Error(`next build failed with status ${build.status}`);
    }
    console.log("  build ok");

    console.log("── starting production server ─────────────────────────────────");
    await freePort(APP_PORT); // stray inner next-server from a previous run
    spawnTracked("npx", ["next", "start", "-p", String(APP_PORT)], { cwd: ROOT, env });
    await waitForHttp(`${APP}/login`);
    console.log(`  app listening on ${APP_PORT}`);

    /* 1. registration creates a real session */
    console.log("── registration + protected routes ────────────────────────────");
    const aliceJar = {};
    const reg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar: aliceJar,
      body: {
        name: "Alice Creator",
        email: "alice@example.com",
        password: "alicePass123",
        confirm: "alicePass123",
        acceptTerms: true,
      },
    });
    assert(reg.res.status === 201, `register alice → 201 (got ${reg.res.status})`, JSON.stringify(reg.data));
    assert(Object.keys(aliceJar).length > 0, "register sets session cookies", JSON.stringify(aliceJar));
    assert(reg.data?.user?.email === "alice@example.com", "register response carries the user");

    const dashNoAuth = await req("/dashboard", { redirect: "manual" });
    assert(
      dashNoAuth.status === 307 && (dashNoAuth.headers.get("location") ?? "").includes("/login"),
      `GET /dashboard without session → 307 /login (got ${dashNoAuth.status} ${dashNoAuth.headers.get("location")})`
    );

    const dashAuth = await req("/dashboard", { jar: aliceJar, redirect: "manual" });
    assert(dashAuth.status === 200, `GET /dashboard with session → 200 (got ${dashAuth.status})`);
    const dashHtml = await dashAuth.text();
    assert(/Alice Creator|Overview/i.test(dashHtml), "dashboard HTML renders workspace");

    const loginBounce = await req("/login", { jar: aliceJar, redirect: "manual" });
    assert(
      loginBounce.status === 307 && (loginBounce.headers.get("location") ?? "").includes("/dashboard"),
      "signed-in user visiting /login is bounced to /dashboard"
    );

    /* 2. login: correct, wrong password, duplicate register */
    console.log("── login + duplicate guards ───────────────────────────────────");
    const badLogin = await jsonReq("/api/auth/login", {
      method: "POST",
      body: { email: "alice@example.com", password: "wrong-password" },
    });
    assert(badLogin.res.status === 401, `wrong password → 401 (got ${badLogin.res.status})`);

    const bobJar = {};
    const goodLogin = await jsonReq("/api/auth/login", {
      method: "POST",
      jar: bobJar,
      body: { email: "alice@example.com", password: "alicePass123" },
    });
    assert(goodLogin.res.status === 200, `correct password → 200 (got ${goodLogin.res.status})`);
    assert(Object.keys(bobJar).length > 0, "login sets session cookies");

    const dup = await jsonReq("/api/auth/register", {
      method: "POST",
      body: {
        name: "Alice Again",
        email: "alice@example.com",
        password: "alicePass123",
        confirm: "alicePass123",
        acceptTerms: true,
      },
    });
    assert(dup.res.status === 409, `duplicate register → 409 (got ${dup.res.status})`);

    /* 3. session persistence + account endpoint */
    console.log("── session persistence ────────────────────────────────────────");
    const account = await jsonReq("/api/account", { jar: aliceJar });
    assert(account.res.status === 200, `GET /api/account with session → 200 (got ${account.res.status})`);
    assert(
      account.data?.user?.email === "alice@example.com",
      "account endpoint returns the signed-in user",
      JSON.stringify(account.data)
    );

    /* 4. logout is secure: cookies cleared, session dead */
    console.log("── logout ─────────────────────────────────────────────────────");
    const logout = await jsonReq("/api/auth/logout", { method: "POST", jar: aliceJar });
    assert(logout.res.status === 200, `logout → 200 (got ${logout.res.status})`);
    const afterLogout = await jsonReq("/api/account", { jar: aliceJar });
    assert(afterLogout.res.status === 401, `account after logout → 401 (got ${afterLogout.res.status})`);
    const dashAfterLogout = await req("/dashboard", { jar: aliceJar, redirect: "manual" });
    assert(
      dashAfterLogout.status === 307 && (dashAfterLogout.headers.get("location") ?? "").includes("/login"),
      "dashboard after logout → 307 /login"
    );

    // re-login for the isolation tests
    const relogin = await jsonReq("/api/auth/login", {
      method: "POST",
      jar: aliceJar,
      body: { email: "alice@example.com", password: "alicePass123" },
    });
    assert(relogin.res.status === 200, "re-login works after logout");

    /* 5. two-user data isolation over the API */
    console.log("── two-user data isolation ────────────────────────────────────");
    const bobRegJar = {};
    const bobReg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar: bobRegJar,
      body: {
        name: "Bob Viewer",
        email: "bob@example.com",
        password: "bobPass12345",
        confirm: "bobPass12345",
        acceptTerms: true,
      },
    });
    assert(bobReg.res.status === 201, `register bob → 201 (got ${bobReg.res.status})`);

    const aliceChannel = await jsonReq("/api/channels", {
      method: "POST",
      jar: aliceJar,
      body: { title: "Alice Studio", handle: "@alice", subscribers: 1200 },
    });
    assert(aliceChannel.res.status === 201, `alice creates channel → 201 (got ${aliceChannel.res.status})`);
    const aliceChannelId = aliceChannel.data?.channel?.id;
    assert(Boolean(aliceChannelId), "channel id returned");

    const bobChannels = await jsonReq("/api/channels", { jar: bobRegJar });
    assert(
      bobReg.res.status === 201 &&
        Array.isArray(bobChannels.data?.channels) &&
        bobChannels.data.channels.length === 0,
      "bob sees zero channels",
      JSON.stringify(bobChannels.data)
    );

    const bobDeleteAlice = await req(`/api/channels/${aliceChannelId}`, {
      method: "DELETE",
      jar: bobRegJar,
    });
    assert(bobDeleteAlice.status === 404, `bob DELETE alice's channel → 404 (got ${bobDeleteAlice.status})`);

    // Real channels receive NO sample comments — the inbox starts empty and
    // only a real YouTube sync can put rows in it.
    const aliceComments = await jsonReq("/api/comments", { jar: aliceJar });
    assert(
      Array.isArray(aliceComments.data?.comments) && aliceComments.data.comments.length === 0,
      "real channel inbox starts empty — no sample comments are seeded",
      JSON.stringify(aliceComments.data?.comments?.length)
    );

    // Test fixture: place one comment row for alice directly in the stub
    // (the app only creates comments via real YouTube syncs, which this
    // suite does not run) so cross-user isolation can still be asserted.
    const aliceAcct = await jsonReq("/api/account", { jar: aliceJar });
    const aliceId = aliceAcct.data?.user?.id;
    assert(Boolean(aliceId), "alice account id available for fixture");
    if (!stub._state.tables.has("comments")) stub._state.tables.set("comments", []);
    stub._state.tables.get("comments").push({
      id: "cmt_alice_fixture_1",
      user_id: aliceId,
      channel_id: aliceChannelId,
      author: "Viewer",
      author_handle: "@viewer",
      avatar_hue: 21,
      text: "Great video!",
      video_title: "My upload",
      likes: 3,
      created_at: new Date().toISOString(),
      status: "new",
      sentiment: "positive",
      preview: false,
      youtube_comment_id: "yt_alice_fixture_1",
    });
    const aliceComments2 = await jsonReq("/api/comments", { jar: aliceJar });
    assert(
      aliceComments2.data?.comments?.length === 1,
      "fixture comment visible to alice",
      JSON.stringify(aliceComments2.data?.comments?.length)
    );
    const aliceCommentId = aliceComments2.data.comments[0].id;

    const bobComments = await jsonReq("/api/comments", { jar: bobRegJar });
    assert(
      Array.isArray(bobComments.data?.comments) && bobComments.data.comments.length === 0,
      "bob sees zero of alice's comments"
    );

    const bobPatch = await req(`/api/comments/${aliceCommentId}`, {
      method: "PATCH",
      jar: bobRegJar,
      body: { status: "resolved" },
    });
    assert(bobPatch.status === 404, `bob PATCH alice's comment → 404 (got ${bobPatch.status})`);

    const bobAccount = await jsonReq("/api/account", { jar: bobRegJar });
    assert(
      bobAccount.data?.user?.email === "bob@example.com",
      "bob's account is bob, not alice"
    );

    /* 6. password reset flow (recover → verify link → PKCE → new password) */
    console.log("── password reset (PKCE recovery) ─────────────────────────────");
    const forgot = await req("/forgot-password", { redirect: "manual" });
    assert(forgot.status === 200, `forgot-password page renders (got ${forgot.status})`);

    const resetReq = await jsonReq("/api/auth/reset-password", {
      method: "POST",
      jar: aliceJar, // keeps the PKCE verifier cookie
      body: { email: "alice@example.com" },
    });
    assert(resetReq.res.status === 200, `reset request → 200 (got ${resetReq.res.status})`);
    assert(
      /recovery link|check your inbox|on its way/i.test(resetReq.data?.message ?? ""),
      "reset response is enumeration-safe",
      JSON.stringify(resetReq.data)
    );

    let recoveryCode = null;
    if (!LIVE) {
      for (const [code, rec] of stub._state.authCodes) {
        if (code.startsWith("rc_")) recoveryCode = code;
      }
      assert(Boolean(recoveryCode), "stub issued a recovery code");
    } else {
      // Live project: read the code from Supabase's auth recovery (test hook).
      recoveryCode = process.env.SUPABASE_TEST_RECOVERY_CODE;
      assert(Boolean(recoveryCode), "SUPABASE_TEST_RECOVERY_CODE provided for live run");
    }

    if (recoveryCode) {
      const verifyUrl = LIVE
        ? `${LIVE_URL}/auth/v1/verify?token=${recoveryCode}&type=recovery&redirect_to=${encodeURIComponent(`${APP}/reset-password`)}`
        : `http://127.0.0.1:${STUB_PORT}/auth/v1/verify?token=${recoveryCode}&type=recovery&redirect_to=${encodeURIComponent(`${APP}/reset-password`)}`;
      const verified = await fetch(verifyUrl, { redirect: "manual" });
      assert(
        verified.status === 302 || verified.status === 307,
        `verify link redirects (got ${verified.status})`
      );
      const landing = verified.headers.get("location");
      assert(
        landing?.includes("/reset-password") && landing.includes("code="),
        "verify redirects to /reset-password?code=…",
        landing ?? ""
      );

      // The proxy exchanges the code and redirects to a clean URL while
      // attaching fresh session cookies — follow the whole chain.
      let page = await fetch(landing, {
        redirect: "manual",
        headers: { cookie: cookieHeader(aliceJar) },
      });
      applySetCookie(page, aliceJar);
      let hops = 0;
      while (page.status >= 300 && page.status < 400 && hops < 5) {
        const loc = page.headers.get("location") ?? "";
        const nextUrl = loc.startsWith("http") ? loc : `${APP}${loc}`;
        page = await fetch(nextUrl, {
          redirect: "manual",
          headers: { cookie: cookieHeader(aliceJar) },
        });
        applySetCookie(page, aliceJar);
        hops++;
      }
      const pageHtml = await page.text();
      assert(page.status === 200, `reset-password chain ends 200 (got ${page.status})`);
      assert(
        /Choose a new password|New password/i.test(pageHtml),
        "reset form rendered after PKCE exchange",
        pageHtml.slice(0, 200)
      );

      const update = await jsonReq("/api/auth/update-password", {
        method: "POST",
        jar: aliceJar,
        body: { password: "brandNewPass1" },
      });
      assert(update.res.status === 200, `update password → 200 (got ${update.res.status})`, JSON.stringify(update.data));

      const oldPw = await jsonReq("/api/auth/login", {
        method: "POST",
        body: { email: "alice@example.com", password: "alicePass123" },
      });
      assert(oldPw.res.status === 401, `old password no longer works (got ${oldPw.res.status})`);

      const newPwJar = {};
      const newPw = await jsonReq("/api/auth/login", {
        method: "POST",
        jar: newPwJar,
        body: { email: "alice@example.com", password: "brandNewPass1" },
      });
      assert(newPw.res.status === 200, `new password signs in (got ${newPw.res.status})`);
      // keep using the fresh jar from here on
      Object.assign(aliceJar, newPwJar);
    }

    /* 7. Google sign-in: /authorize → /auth/callback exchange */
    console.log("── Google sign-in (OAuth + PKCE callback) ─────────────────────");
    const googleJar = {};
    const googleStart = await req("/api/auth/google", { jar: googleJar, redirect: "manual" });
    const authorizeUrl = googleStart.headers.get("location") ?? "";
    assert(
      googleStart.status >= 300 && googleStart.status < 400,
      `google start redirects (got ${googleStart.status})`
    );
    assert(
      authorizeUrl.includes("authorize") || authorizeUrl.includes("accounts.google"),
      "redirect targets an authorization endpoint",
      authorizeUrl
    );

    // Follow the authorize endpoint (stub or real Google → Supabase callback).
    const authorized = await fetch(authorizeUrl, {
      redirect: "manual",
      headers: { cookie: cookieHeader(googleJar) },
    });
    applySetCookie(authorized, googleJar);
    assert(
      authorized.status >= 300 && authorized.status < 400,
      `authorize endpoint redirects (got ${authorized.status})`
    );
    const callbackUrl = authorized.headers.get("location") ?? "";
    assert(
      callbackUrl.includes("/auth/callback") && callbackUrl.includes("code="),
      "authorize lands on /auth/callback?code=…",
      callbackUrl
    );

    const callback = await fetch(callbackUrl, {
      redirect: "manual",
      headers: { cookie: cookieHeader(googleJar) },
    });
    applySetCookie(callback, googleJar);
    assert(
      callback.status >= 300 && callback.status < 400,
      `auth/callback exchanges code (got ${callback.status})`
    );
    assert(
      (callback.headers.get("location") ?? "").includes("/dashboard"),
      "callback continues to the dashboard",
      callback.headers.get("location") ?? ""
    );
    assert(Object.keys(googleJar).length > 0, "google flow set session cookies");

    const googleAccount = await jsonReq("/api/account", { jar: googleJar });
    assert(
      googleAccount.res.status === 200 && googleAccount.data?.user?.email,
      "google session yields a signed-in account",
      JSON.stringify(googleAccount.data)
    );
    assert(
      googleAccount.data?.user?.email === "google.creator@example.com",
      "google account email comes from the provider",
      googleAccount.data?.user?.email
    );

    /* 8. unconfigured-supabase + demo behaviors are honest */
    console.log("── demo account (real signup/login path) ──────────────────────");
    const demoJar = {};
    const demo = await jsonReq("/api/auth/demo", { method: "POST", jar: demoJar });
    assert(demo.res.status === 200, `demo → 200 (got ${demo.res.status})`, JSON.stringify(demo.data));
    const demo2 = await jsonReq("/api/auth/demo", { method: "POST", jar: {} });
    assert(demo2.res.status === 200, `demo is repeatable (got ${demo2.res.status})`, JSON.stringify(demo2.data));

    // The demo promises a clearly-labelled sample workspace — it must exist.
    const demoChannels = await jsonReq("/api/channels", { jar: demoJar });
    assert(
      (demoChannels.data?.channels ?? []).some((c) => /sample/i.test(c.title)),
      "demo seeds the sample channel",
      JSON.stringify(demoChannels.data?.channels?.map((c) => c.title))
    );
    const demoComments = await jsonReq("/api/comments", { jar: demoJar });
    const demoRows = demoComments.data?.comments ?? [];
    assert(demoRows.length > 0, `demo seeds sample comments (${demoRows.length})`);
    assert(
      demoRows.every((c) => c.preview === true),
      "every demo comment is preview-flagged",
      JSON.stringify(demoRows.map((c) => c.preview))
    );
    assert(demoComments.data?.previewOnly === true, "demo inbox is flagged preview-only");

    /* 9. static security check: no service-role key in client bundles */
    console.log("── client bundle contains no service-role secrets ────────────");
    const staticDir = path.join(ROOT, DIST, "static");
    let leaked = null;
    function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|css|html)$/.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          if (content.includes("SUPABASE_SERVICE_ROLE") || content.includes("stub-service-role")) {
            leaked = full;
          }
        }
      }
    }
    if (fs.existsSync(staticDir)) walk(staticDir);
    assert(leaked === null, "no SUPABASE_SERVICE_ROLE / service key in client assets", leaked ?? "");
  } finally {
    killAll();
    if (stub) await stub.close();
  }

  console.log(`\nAuth-flow test: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  killAll();
  process.exit(1);
});
