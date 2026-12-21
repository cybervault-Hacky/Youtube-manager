/**
 * AI provider integration test — runs the REAL production build against
 * tests/helpers/stub-ai.mjs (OpenAI + Gemini + Anthropic wire-compatible
 * stubs) and exercises the AI Settings requirements end-to-end:
 *
 *   - save key (encrypted, masked, never returned in full)
 *   - server-side model validation against the supported-model list
 *   - Test connection → persisted status (ok / error) with clear messages for
 *     invalid keys, quota exhaustion and provider outages
 *   - change key (rotate secret → status resets; model switch)
 *   - remove key
 *   - Gemini key travels in a HEADER, never in a URL
 *   - reusable generation service used by the reply-draft flow
 *   - no key material in API responses, logs-visible fields or client bundles
 *
 * Run: npm run test:ai
 */
import { spawn, spawnSync } from "node:child_process";
import { createDecipheriv, scryptSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStubAI } from "./helpers/stub-ai.mjs";
import { createStubSupabase } from "./helpers/stub-supabase.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_PORT = 3100;
const SUPABASE_STUB_PORT = 3999;
const AI_STUB_PORT = 4002;
const APP = `http://127.0.0.1:${APP_PORT}`;
const DIST = ".next-test";

const AUTH_SECRET = "ai-providers-test-secret-0123456789";

const VALID_OAI = "sk-valid-oai-key-1234567890abcdef";
const INVALID_OAI = "sk-invalid-oai-key-1234567890abcdef";
const QUOTA_OAI = "sk-quota-oai-key-1234567890abcdef";
const DOWN_OAI = "sk-down-oai-key-1234567890abcdef";
const ROTATED_OAI = "sk-rotated-oai-key-fedcba0987654321";
const VALID_GEMINI = "AIza-valid-gemini-key-1234567890";
const VALID_ANTHROPIC = "sk-ant-valid-key-1234567890abcdef";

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

/* ── helpers (same patterns as the other integration suites) ────────────── */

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

/** Mirrors src/lib/crypto.ts — proves stored blobs decrypt to the real key. */
function decryptBlob(blob, secret) {
  const key = scryptSync(secret, "aym-field-encryption", 32);
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"));
  d.setAuthTag(Buffer.from(blob.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(blob.data, "base64")), d.final()]).toString("utf8");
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
    const child = spawn("npx", ["next", "start", "-p", String(APP_PORT)], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    child.stdout.on("data", () => {});
    child.stderr.on("data", (d) => process.stderr.write(`[next] ${d}`));
    children.push(child);
    await waitForHttp(`${APP}/login`);
    console.log("  app listening");

    /* session */
    const jar = {};
    const reg = await jsonReq("/api/auth/register", {
      method: "POST",
      jar,
      body: {
        name: "AI Tester",
        email: "ai-tester@example.com",
        password: "aiPass12345",
        confirm: "aiPass12345",
        acceptTerms: true,
      },
    });
    assert(reg.res.status === 201, `register → 201 (got ${reg.res.status})`);

    /* 1. save key: encrypted, masked, never returned in full */
    console.log("── save + mask ───────────────────────────────────────────────");
    const add = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: VALID_OAI, label: "Main OpenAI", model: "gpt-4o-mini" },
    });
    assert(add.res.status === 201, `add key → 201 (got ${add.res.status})`, JSON.stringify(add.data));
    const key1 = add.data?.key;
    assert(Boolean(key1?.id), "key id returned");
    assert(key1.status === "untested", "new key starts as Not tested", key1?.status);
    assert(
      key1.masked && key1.masked !== VALID_OAI && !key1.masked.includes("1234567890abcdef"),
      "key is masked in the response",
      key1?.masked
    );
    assert(!("encrypted" in key1), "ciphertext never sent to the client");
    assert(
      !JSON.stringify(add.data).includes(VALID_OAI),
      "raw key absent from the save response"
    );

    /* 2. server-side model validation */
    const badModel = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: VALID_OAI, model: "gpt-not-a-model" },
    });
    assert(
      badModel.res.status === 400 && Boolean(badModel.data?.fields?.model),
      "unsupported model rejected server-side (400)",
      JSON.stringify(badModel.data)
    );

    /* 3. list never contains the raw key */
    const list = await jsonReq("/api/ai-keys", { jar });
    assert(list.res.status === 200, "list keys → 200");
    assert(
      !JSON.stringify(list.data).includes(VALID_OAI),
      "raw key absent from list response"
    );
    assert(Array.isArray(list.data?.keys) && list.data.keys.length >= 1, "keys returned");

    /* 4. test connection (valid) → status ok */
    console.log("── test connection ───────────────────────────────────────────");
    const t1 = await jsonReq(`/api/ai-keys/${key1.id}/test`, { method: "POST", jar });
    assert(t1.res.status === 200 && t1.data?.ok === true, `valid key test → ok (got ${t1.res.status})`, JSON.stringify(t1.data));
    assert(t1.data?.status === "ok", "test reports status ok");
    assert(
      /valid|responded/i.test(t1.data?.message ?? ""),
      "clear success message",
      t1.data?.message
    );
    const listAfterTest = await jsonReq("/api/ai-keys", { jar });
    const stored1 = listAfterTest.data.keys.find((k) => k.id === key1.id);
    assert(stored1.status === "ok", "status persisted as ok");
    assert(Boolean(stored1.lastTestAt), "lastTestAt persisted");

    const oaiCalls = aiStub._state.requests.filter((r) => r.provider === "openai");
    assert(oaiCalls.length >= 1, "provider adapter hit the (stub) API");
    assert(
      oaiCalls.every((r) => r.keyInHeader && !r.keyInQuery),
      "OpenAI key travels in the Authorization header, never the URL"
    );

    /* 5. invalid key → clear error + persisted failure status */
    const addInvalid = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: INVALID_OAI, label: "Bad key", model: "gpt-4o-mini" },
    });
    const badKey = addInvalid.data.key;
    const tBad = await jsonReq(`/api/ai-keys/${badKey.id}/test`, { method: "POST", jar });
    assert(tBad.res.status === 200 && tBad.data?.ok === false, "invalid key test → ok:false");
    assert(
      /rejected this API key/i.test(tBad.data?.message ?? ""),
      "clear invalid-key message",
      tBad.data?.message
    );
    assert(!JSON.stringify(tBad.data).includes(INVALID_OAI), "error response never echoes the key");
    const listBad = await jsonReq("/api/ai-keys", { jar });
    const storedBad = listBad.data.keys.find((k) => k.id === badKey.id);
    assert(storedBad.status === "error", "status persisted as error");
    assert(/rejected this API key/i.test(storedBad.lastError ?? ""), "lastError persisted (scrubbed)");

    /* 6. quota exhaustion → clear quota message */
    const addQuota = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: QUOTA_OAI, label: "Broke key", model: "gpt-4o-mini" },
    });
    const tQuota = await jsonReq(`/api/ai-keys/${addQuota.data.key.id}/test`, { method: "POST", jar });
    assert(tQuota.data?.ok === false, "quota key test fails");
    assert(
      /quota/i.test(tQuota.data?.message ?? ""),
      "clear quota-exhausted message",
      tQuota.data?.message
    );

    /* 7. provider outage → clear provider-failure message */
    const addDown = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "openai", apiKey: DOWN_OAI, label: "Outage key", model: "gpt-4o-mini" },
    });
    const tDown = await jsonReq(`/api/ai-keys/${addDown.data.key.id}/test`, { method: "POST", jar });
    assert(tDown.data?.ok === false, "outage key test fails");
    assert(
      /temporary issues|HTTP 500/i.test(tDown.data?.message ?? ""),
      "clear provider-failure message",
      tDown.data?.message
    );

    /* 8. change key: rotate secret → re-encrypted + status reset */
    console.log("── change key + model ────────────────────────────────────────");
    const rotate = await jsonReq(`/api/ai-keys/${key1.id}`, {
      method: "PUT",
      jar,
      body: { apiKey: ROTATED_OAI, model: "gpt-4o" },
    });
    assert(rotate.res.status === 200, `rotate → 200 (got ${rotate.res.status})`, JSON.stringify(rotate.data));
    assert(rotate.data.key.model === "gpt-4o", "model switched");
    assert(rotate.data.key.status === "untested", "status reset after rotation");
    assert(!JSON.stringify(rotate.data).includes(ROTATED_OAI), "rotated key not returned");

    const tokensRes = await fetch(
      `http://127.0.0.1:${SUPABASE_STUB_PORT}/rest/v1/ai_providers?user_id=eq.${reg.data.user.id}&id=eq.${key1.id}&select=*`,
      {
        headers: {
          apikey: "stub-anon-key",
          authorization: `Bearer ${supaStub.mintAccessToken(reg.data.user.id)}`,
        },
      }
    );
    const tokenRows = await tokensRes.json();
    const decrypted = decryptBlob(tokenRows[0].credential_enc, AUTH_SECRET);
    assert(decrypted === ROTATED_OAI, "stored ciphertext decrypts to the NEW key only");
    assert(
      !JSON.stringify(tokenRows).includes(ROTATED_OAI),
      "database row itself contains no plaintext key"
    );

    const badModel2 = await jsonReq(`/api/ai-keys/${key1.id}`, {
      method: "PUT",
      jar,
      body: { model: "gpt-nope" },
    });
    assert(
      badModel2.res.status === 400 && Boolean(badModel2.data?.fields?.model),
      "PUT with unsupported model → 400"
    );

    const tRotated = await jsonReq(`/api/ai-keys/${key1.id}/test`, { method: "POST", jar });
    assert(tRotated.data?.ok === true, "rotated key tests OK again");

    /* 9. Gemini: header auth, never in URL */
    console.log("── Gemini + Anthropic adapters ───────────────────────────────");
    const addGem = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "google", apiKey: VALID_GEMINI, label: "Gemini main", model: "gemini-3.8-flash" },
    });
    assert(addGem.res.status === 201, `gemini key add → 201 (got ${addGem.res.status})`);
    const tGem = await jsonReq(`/api/ai-keys/${addGem.data.key.id}/test`, { method: "POST", jar });
    assert(tGem.data?.ok === true, `gemini test → ok`, JSON.stringify(tGem.data));

    const gemCalls = aiStub._state.requests.filter((r) => r.provider === "google");
    assert(gemCalls.length >= 1, "gemini adapter hit the (stub) API");
    assert(gemCalls.every((r) => r.path === "/v1beta/interactions"), "Gemini uses Interactions API");
    assert(gemCalls.every((r) => r.model === "gemini-3.8-flash"), "Gemini uses selected 3.8 model");
    assert(
      gemCalls.every((r) => r.keyInHeader),
      "gemini key sent via x-goog-api-key header"
    );
    assert(
      gemCalls.every((r) => !r.keyInQuery),
      "gemini key NEVER appears in the URL",
      JSON.stringify(gemCalls.map((r) => r.query))
    );

    const addAnt = await jsonReq("/api/ai-keys", {
      method: "POST",
      jar,
      body: { provider: "anthropic", apiKey: VALID_ANTHROPIC, label: "Claude", model: "claude-3-5-haiku-latest" },
    });
    const tAnt = await jsonReq(`/api/ai-keys/${addAnt.data.key.id}/test`, { method: "POST", jar });
    assert(tAnt.data?.ok === true, "anthropic test → ok (regression)");

    /* 10. reusable generation service via the reply-draft flow */
    console.log("── generation service (reply drafts) ─────────────────────────");
    const channel = await jsonReq("/api/channels", {
      method: "POST",
      jar,
      body: { title: "AI Test Channel", handle: "@aitest", subscribers: 100 },
    });
    assert(channel.res.status === 201, "channel created for the reply-draft flow");

    // Real channels no longer receive sample comments (production inboxes
    // hold only YouTube-synced rows) — place a fixture comment directly in
    // the stub so the generation service can be exercised end to end.
    const before = await jsonReq("/api/comments", { jar });
    if (!before.data?.comments?.length) {
      const acct = await jsonReq("/api/account", { jar });
      if (!supaStub._state.tables.has("comments")) supaStub._state.tables.set("comments", []);
      supaStub._state.tables.get("comments").push({
        id: "cmt_ai_fixture_1",
        user_id: acct.data?.user?.id,
        channel_id: channel.data?.channel?.id,
        author: "Fixture Viewer",
        author_handle: "@fixture",
        avatar_hue: 42,
        text: "How do you approach retries in production?",
        video_title: "AI Test Video",
        likes: 5,
        created_at: new Date().toISOString(),
        status: "new",
        sentiment: "question",
        preview: false,
        youtube_comment_id: "yt_ai_fixture_1",
        video_id: "vid_ai_fixture",
      });
    }

    const comments = await jsonReq("/api/comments", { jar });
    const comment = comments.data?.comments?.[0];
    assert(Boolean(comment), "comment available for generation");

    const gen = await jsonReq(`/api/comments/${comment.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate", keyId: key1.id },
    });
    assert(
      gen.res.status === 200 && gen.data?.text === "stub-openai-draft",
      `generate → stub draft (got ${gen.res.status})`,
      JSON.stringify(gen.data)
    );
    assert(gen.data?.model === "gpt-4o", "chosen model used for generation");

    const genQuota = await jsonReq(`/api/comments/${comment.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate", keyId: addQuota.data.key.id },
    });
    assert(genQuota.res.status === 402, `quota during generate → 402 (got ${genQuota.res.status})`);
    assert(/quota/i.test(genQuota.data?.error ?? ""), "quota message surfaced", genQuota.data?.error);

    const genInvalid = await jsonReq(`/api/comments/${comment.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate", keyId: badKey.id },
    });
    assert(genInvalid.res.status === 400, `invalid key during generate → 400 (got ${genInvalid.res.status})`);
    assert(
      /rejected this API key/i.test(genInvalid.data?.error ?? ""),
      "invalid-key message surfaced",
      genInvalid.data?.error
    );
    assert(
      !JSON.stringify(genInvalid.data).includes(INVALID_OAI),
      "generate error never echoes the key"
    );

    const genGem = await jsonReq(`/api/comments/${comment.id}/reply`, {
      method: "POST",
      jar,
      body: { action: "generate", keyId: addGem.data.key.id },
    });
    assert(
      genGem.res.status === 200 && genGem.data?.text === "stub-gemini-draft",
      "gemini generation works through the same service",
      JSON.stringify(genGem.data)
    );
    const classifyGem = await jsonReq(`/api/comments/${comment.id}/classify`, {
      method: "POST",
      jar,
      body: { keyId: addGem.data.key.id, force: true },
    });
    assert(
      classifyGem.res.status === 200 && classifyGem.data?.classification === "question",
      "Gemini Interactions API classifies comments",
      JSON.stringify(classifyGem.data)
    );

    /* 11. remove key */
    console.log("── remove key ────────────────────────────────────────────────");
    const del = await jsonReq(`/api/ai-keys/${badKey.id}`, { method: "DELETE", jar });
    assert(del.res.status === 200, `remove → 200 (got ${del.res.status})`);
    const listGone = await jsonReq("/api/ai-keys", { jar });
    assert(
      !listGone.data.keys.some((k) => k.id === badKey.id),
      "removed key no longer listed"
    );
    const testGone = await jsonReq(`/api/ai-keys/${badKey.id}/test`, { method: "POST", jar });
    assert(testGone.res.status === 404, `test after remove → 404 (got ${testGone.res.status})`);

    /* 12. no key material in client bundles */
    console.log("── bundle scan ───────────────────────────────────────────────");
    const staticDir = path.join(ROOT, DIST, "static");
    let leak = null;
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|css|html)$/.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          for (const secret of [VALID_OAI, ROTATED_OAI, VALID_GEMINI, VALID_ANTHROPIC]) {
            if (content.includes(secret)) leak = `${full} → ${secret.slice(0, 10)}…`;
          }
        }
      }
    };
    if (fs.existsSync(staticDir)) walk(staticDir);
    assert(leak === null, "no API key material in client assets", leak ?? "");
  } finally {
    killChildren();
    await freePort(APP_PORT).catch(() => {});
    await supaStub.close();
    await aiStub.close();
  }

  console.log(`\nAI providers test: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  killChildren();
  process.exit(1);
});
