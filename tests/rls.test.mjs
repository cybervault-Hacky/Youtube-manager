/**
 * Row Level Security test — runs the REAL SQL migrations from
 * `supabase/migrations/` on PGlite (WASM Postgres) and impersonates two
 * authenticated users, an anonymous client, and the service role to prove:
 *
 *   1. every table is created with RLS enabled
 *   2. a user only ever sees/updates/deletes their own rows
 *   3. anonymous clients get zero rows and cannot write
 *   4. plaintext credentials violate the CHECK constraints
 *   5. the sign-up trigger creates the caller's profiles row
 *
 * Run: npm run test:rls
 */
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS = path.join(ROOT, "supabase", "migrations");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

let passed = 0;
let failed = 0;

function assert(cond, label) {
  if (cond) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failed++;
    console.error(`  FAIL ${label}`);
  }
}

async function expectError(fn, label, pattern) {
  try {
    await fn();
    assert(false, `${label} (expected an error, got success)`);
  } catch (err) {
    const msg = String(err.message ?? err);
    assert(pattern.test(msg), `${label}${pattern.test(msg) ? "" : ` — got: ${msg}`}`);
  }
}

const db = new PGlite();

async function setClaims(sub, role) {
  const claims = sub ? JSON.stringify({ sub, role: role ?? "authenticated" }) : JSON.stringify({ role: "anon" });
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [claims]);
}

async function main() {
  console.log("── roles + auth schema (supabase-compatible shim) ──────────────");
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text,
      raw_user_meta_data jsonb DEFAULT '{}'::jsonb
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  `);
  assert(true, "roles + auth.uid() created");

  console.log("── applying real migrations ────────────────────────────────────");
  const files = (await fs.readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const sql = await fs.readFile(path.join(MIGRATIONS, file), "utf8");
    try {
      await db.exec(sql);
      console.log(`  applied ${file}`);
    } catch (err) {
      console.error(`  FAIL applying ${file}: ${err.message}`);
      failed++;
      await db.close();
      process.exit(1);
    }
  }

  console.log("── RLS enabled on every table ─────────────────────────────────");
  const { rows: rlsRows } = await db.query(`
    SELECT relname FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
      AND relrowsecurity = false
    ORDER BY relname
  `);
  const unprotected = rlsRows.map((r) => r.relname);
  assert(unprotected.length === 0, `all tables have RLS enabled${unprotected.length ? ` (missing: ${unprotected.join(", ")})` : ""}`);

  const { rows: policyCount } = await db.query(`
    SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public'
  `);
  assert(policyCount[0].n >= 20, `policies present (${policyCount[0].n} total)`);

  console.log("── sign-up trigger creates profiles ────────────────────────────");
  await setClaims(U1);
  await db.query(
    "INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'alice@example.com', $2)",
    [U1, JSON.stringify({ name: "Alice" })]
  );
  await setClaims(U2);
  await db.query(
    "INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'bob@example.com', $2)",
    [U2, JSON.stringify({ name: "Bob" })]
  );
  await setClaims(null);
  const { rows: profileRows } = await db.query("SELECT id, email FROM profiles ORDER BY email");
  assert(
    profileRows.length === 2 && profileRows[0].email === "alice@example.com",
    "handle_new_user trigger inserted both profiles rows"
  );

  console.log("── authenticated isolation (alice vs bob) ─────────────────────");
  await db.query("RESET ROLE");
  await db.exec("SET ROLE authenticated");

  await setClaims(U1);
  await db.query(
    `INSERT INTO youtube_channels (user_id, title, handle, subscribers, source, status)
     VALUES ($1, 'Alice Studio', '@alice', 100, 'manual', 'pending')`,
    [U1]
  );
  const { rows: aliceChannels } = await db.query(
    "SELECT id, title FROM youtube_channels"
  );
  assert(aliceChannels.length === 1 && aliceChannels[0].title === "Alice Studio", "alice sees only her own channel");

  await setClaims(U2);
  const { rows: bobSees } = await db.query("SELECT id FROM youtube_channels");
  assert(bobSees.length === 0, "bob cannot see alice's channel");

  // Bob cannot update or delete alice's rows.
  const aliceChannelId = aliceChannels[0].id;
  const bobUpdate = await db.query("UPDATE youtube_channels SET title = 'hacked' WHERE id = $1", [aliceChannelId]);
  assert(bobUpdate.affectedRows === 0, "bob's UPDATE of alice's channel affects 0 rows");
  const bobDelete = await db.query("DELETE FROM youtube_channels WHERE id = $1", [aliceChannelId]);
  assert(bobDelete.affectedRows === 0, "bob's DELETE of alice's channel affects 0 rows");

  // Bob inserts his own rows and alice never sees them.
  await db.query(
    `INSERT INTO youtube_channels (user_id, title, handle, subscribers, source, status)
     VALUES ($1, 'Bob Channel', '@bob', 50, 'manual', 'pending')`,
    [U2]
  );
  await setClaims(U1);
  const { rows: aliceAgain } = await db.query("SELECT title FROM youtube_channels");
  assert(
    aliceAgain.length === 1 && aliceAgain[0].title === "Alice Studio",
    "alice still sees only her channel after bob's write"
  );

  console.log("── cross-user writes on other tables ──────────────────────────");
  await db.query(
    `INSERT INTO comments (user_id, channel_id, author, author_handle, text, video_title, status, sentiment, preview)
     VALUES ($1, $2, 'viewer', '@viewer', 'Great video!', 'My upload', 'new', 'positive', true)`,
    [U1, aliceChannelId]
  );
  const { rows: aliceComment } = await db.query("SELECT id FROM comments");
  const commentId = aliceComment[0].id;

  await setClaims(U2);
  const { rows: bobComments } = await db.query("SELECT id FROM comments");
  assert(bobComments.length === 0, "bob cannot read alice's comments");

  const bobCommentUpdate = await db.query("UPDATE comments SET status = 'resolved' WHERE id = $1", [commentId]);
  assert(bobCommentUpdate.affectedRows === 0, "bob's UPDATE of alice's comment affects 0 rows");

  await expectError(
    () =>
      db.query(
        `INSERT INTO generated_replies (user_id, comment_id, provider, model, text)
         VALUES ($1, $2, 'openai', 'gpt-4.1-mini', 'sneaky')`,
        [U2, commentId]
      ),
    "bob's reply row on alice's comment rejected by RLS",
    /row-level security|violates/i
  );

  // Activity + notifications isolation.
  await db.query("INSERT INTO activity_logs (user_id, type, title) VALUES ($1, 'account.login', 'bob login')", [U2]);
  await setClaims(U1);
  const { rows: aliceActivity } = await db.query("SELECT title FROM activity_logs");
  assert(
    aliceActivity.length === 0,
    "alice cannot read bob's activity logs"
  );

  await setClaims(U2);
  await db.query(
    `INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'info', 'bob note', 'x')`,
    [U2]
  );
  await setClaims(U1);
  const { rows: aliceNotes } = await db.query("SELECT id FROM notifications");
  assert(aliceNotes.length === 0, "alice cannot read bob's notifications");

  console.log("── plaintext credentials rejected by CHECK ────────────────────");
  await setClaims(U1);
  await expectError(
    () =>
      db.query(
        `INSERT INTO ai_providers (user_id, provider, label, model, credential_enc, masked)
         VALUES ($1, 'openai', 'leaky', 'gpt-4.1-mini', '{"apiKey":"sk-plaintext-oops"}', 'sk-***')`,
        [U1]
      ),
    "plaintext credential_enc rejected",
    /credential_enc|violates check constraint/i
  );

  await expectError(
    () =>
      db.query(
        `INSERT INTO youtube_channels (user_id, title, handle, subscribers, source, status, oauth_access_token)
         VALUES ($1, 'leaky', '@leak', 1, 'manual', 'pending', 'ya29.plaintext')`,
        [U1]
      ),
    "plaintext oauth_access_token rejected",
    /oauth_access_token|violates check constraint/i
  );

  // Valid ciphertext shape is accepted.
  await db.query(
    `INSERT INTO ai_providers (user_id, provider, label, model, credential_enc, masked)
     VALUES ($1, 'openai', 'proper', 'gpt-4.1-mini',
             '{"iv":"AAAA","tag":"BBBB","data":"CCCC"}', 'sk-***')`,
    [U1]
  );
  const { rows: keyRows } = await db.query("SELECT label FROM ai_providers");
  assert(keyRows.length === 1 && keyRows[0].label === "proper", "valid ciphertext shape accepted");

  console.log("── anonymous client is locked out ─────────────────────────────");
  await db.query("RESET ROLE");
  await db.exec("SET ROLE anon");
  await setClaims(null);

  for (const t of [
    "profiles",
    "youtube_channels",
    "oauth_tokens",
    "ai_providers",
    "ai_personalities",
    "comments",
    "generated_replies",
    "automation_rules",
    "automation_jobs",
    "activity_logs",
    "notifications",
  ]) {
    // Either zero rows (RLS) or an outright privilege denial (migrations
    // REVOKE anon's table grants) — both are correct lockouts.
    try {
      const { rows } = await db.query(`SELECT * FROM ${t} LIMIT 10`);
      assert(rows.length === 0, `anon SELECT ${t} returns 0 rows`);
    } catch (err) {
      assert(
        /permission denied|row-level security/i.test(String(err.message)),
        `anon SELECT ${t} denied (${String(err.message).split("\n")[0]})`
      );
    }
  }

  await expectError(
    () =>
      db.query(
        `INSERT INTO youtube_channels (user_id, title, handle, subscribers, source, status)
         VALUES ($1, 'anon入侵', '@anon', 0, 'manual', 'pending')`,
        [U1]
      ),
    "anon INSERT rejected",
    /row-level security|permission denied|violates/i
  );

  console.log("── service_role bypasses RLS (admin operations) ───────────────");
  await db.query("RESET ROLE");
  await db.exec("SET ROLE service_role");
  await setClaims(null);
  const { rows: allChannels } = await db.query("SELECT user_id FROM youtube_channels");
  assert(allChannels.length === 2, "service_role sees all rows across users");

  await db.query("RESET ROLE");
  await db.close();

  console.log(`\nRLS test: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
