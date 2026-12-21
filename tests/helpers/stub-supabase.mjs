/**
 * Local GoTrue + PostgREST-compatible stub — TEST ONLY.
 *
 * Never imported by application code (src/). It emulates the exact wire
 * protocol that @supabase/supabase-js speaks (signup, token?grant_type=...,
 * recover, verify, authorize, GET/PUT /user, logout, and PostgREST
 * list/filter/insert/update/delete with Prefer: return=representation) so
 * `tests/auth-flow.test.mjs` can exercise the REAL Next.js app — real
 * cookies, real PKCE, real proxy — without a hosted Supabase project.
 */
import http from "node:http";
import crypto from "node:crypto";

const ANON_KEY = "stub-anon-key";
const SERVICE_KEY = "stub-service-role-key";

function sha256base64url(input) {
  return crypto.createHash("sha256").update(input).digest("base64url");
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function empty(res, status) {
  res.writeHead(status, { "content-length": 0 });
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function redirect(res, location, status = 302) {
  res.writeHead(status, { location, "content-length": 0 });
  res.end();
}

export function createStubSupabase({ autoconfirm = true } = {}) {
  const users = new Map(); // email -> user
  const usersById = new Map();
  const refreshTokens = new Map(); // refresh -> userId
  const accessTokens = new Map(); // access -> userId
  const authCodes = new Map(); // one-time code -> { userId, challenge }
  const tables = new Map(); // table name -> row[]

  const table = (name) => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name);
  };

  function makeSession(userId) {
    const accessToken = `atk_${crypto.randomBytes(16).toString("hex")}`;
    const refreshToken = `rtk_${crypto.randomBytes(16).toString("hex")}`;
    accessTokens.set(accessToken, userId);
    refreshTokens.set(refreshToken, userId);
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: refreshToken,
    };
  }

  function publicUser(user) {
    return {
      id: user.id,
      aud: "authenticated",
      role: "authenticated",
      email: user.email,
      email_confirmed_at: user.email_confirmed_at ?? null,
      phone: "",
      confirmed_at: user.email_confirmed_at ?? null,
      last_sign_in_at: new Date().toISOString(),
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: user.user_metadata ?? {},
      identities: user.identities ?? [],
      created_at: user.created_at,
      updated_at: new Date().toISOString(),
      is_anonymous: false,
    };
  }

  function authUserFromRequest(req) {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) return null;
    const userId = accessTokens.get(token);
    return userId ? usersById.get(userId) ?? null : null;
  }

  function createUser(email, password, metadata = {}) {
    const id = crypto.randomUUID();
    const user = {
      id,
      email,
      password,
      user_metadata: metadata,
      email_confirmed_at: autoconfirm ? new Date().toISOString() : null,
      created_at: new Date().toISOString(),
      identities: [{ provider_id: id, provider: "email", identity_data: { sub: id, email } }],
    };
    users.set(email, user);
    usersById.set(id, user);
    return user;
  }

  /* ── PostgREST-ish layer ─────────────────────────────────────────────── */

  function parseFilters(searchParams) {
    const filters = [];
    for (const [key, raw] of searchParams.entries()) {
      if (["select", "order", "limit", "offset", "apikey", "or"].includes(key)) continue;
      const m = /^(eq|neq|is|in|gte|lte|like|ilike)\.(.*)$/.exec(raw);
      if (m) filters.push({ col: key, op: m[1], value: m[2] });
    }
    return filters;
  }

  /** PostgREST `or=(col.op.val,col.op.val,…)` — app sanitizes values (no commas/parens). */
  function parseOrFilters(searchParams) {
    let raw = searchParams.get("or");
    if (!raw) return null;
    raw = raw.trim();
    if (raw.startsWith("(") && raw.endsWith(")")) raw = raw.slice(1, -1);
    const filters = [];
    for (const part of raw.split(",")) {
      const i1 = part.indexOf(".");
      const i2 = i1 >= 0 ? part.indexOf(".", i1 + 1) : -1;
      if (i1 < 0 || i2 < 0) continue;
      filters.push({ col: part.slice(0, i1), op: part.slice(i1 + 1, i2), value: part.slice(i2 + 1) });
    }
    return filters.length > 0 ? filters : null;
  }

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /** SQL LIKE/ILIKE → RegExp (supports %, _ and backslash escapes). */
  function likeToRegExp(pattern, caseInsensitive) {
    let out = "";
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === "\\" && i + 1 < pattern.length) {
        out += escapeRe(pattern[++i]);
      } else if (c === "%") {
        out += ".*";
      } else if (c === "_") {
        out += ".";
      } else {
        out += escapeRe(c);
      }
    }
    return new RegExp(`^${out}$`, caseInsensitive ? "i" : "");
  }

  function matchOne(row, { col, op, value }) {
    const actual = row[col];
    if (op === "eq") return String(actual) === value;
    if (op === "neq") return String(actual) !== value;
    if (op === "is") return value === "null" ? actual == null : String(actual) === value;
    if (op === "in") {
      const list = value
        .replace(/^\(|\)$/g, "")
        .split(",")
        .map((v) => v.replace(/^"|"$/g, ""));
      return list.includes(String(actual));
    }
    if (op === "like" || op === "ilike") {
      return likeToRegExp(value, op === "ilike").test(String(actual ?? ""));
    }
    if (op === "gte" || op === "lte") {
      const na = Number(actual);
      const nb = Number(value);
      const numeric = Number.isFinite(na) && Number.isFinite(nb) && String(actual).trim() !== "";
      const av = numeric ? na : String(actual ?? "");
      const bv = numeric ? nb : String(value);
      return op === "gte" ? av >= bv : av <= bv;
    }
    if (op === "ilike" || op === "like") {
      if (actual == null) return false;
      return likeToRegExp(value, op === "ilike").test(String(actual));
    }
    return true;
  }

  function matches(row, filters, orFilters) {
    const base = filters.every((f) => matchOne(row, f));
    if (!base) return false;
    if (orFilters) return orFilters.some((f) => matchOne(row, f));
    return true;
  }

  function applyOrder(rows, orderParam) {
    if (!orderParam) return rows;
    const specs = orderParam.split(",").map((s) => {
      const [col, dir = "asc"] = s.split(".");
      return { col, dir };
    });
    return [...rows].sort((a, b) => {
      for (const { col, dir } of specs) {
        const av = a[col] ?? "";
        const bv = b[col] ?? "";
        if (av < bv) return dir === "desc" ? 1 : -1;
        if (av > bv) return dir === "desc" ? -1 : 1;
      }
      return 0;
    });
  }

  const wantsRepresentation = (req) => (req.headers.prefer || "").includes("return=representation");
  const wantsSingle = (req) => (req.headers.accept || "").includes("application/vnd.pgrst.object+json");

  async function handleRest(req, res, tableId, searchParams) {
    const user = authUserFromRequest(req);
    const serviceAuth = (req.headers.authorization || "").endsWith(SERVICE_KEY);
    if (!user && !serviceAuth) {
      return json(res, 401, { code: "PGRST301", details: null, hint: null, message: "JWT expired" });
    }
    const sub = user?.id ?? null;
    const rows = table(tableId);
    const filters = parseFilters(searchParams);

    if (req.method === "GET" || req.method === "HEAD") {
      const orFilters = parseOrFilters(searchParams);
      let out = rows.filter((r) => matches(r, filters, orFilters));
      out = applyOrder(out, searchParams.get("order"));

      const total = out.length;
      const offset = Number(searchParams.get("offset") || 0);
      const limitParam = searchParams.get("limit");
      const start = Number.isFinite(offset) && offset > 0 ? offset : 0;
      const end = limitParam ? Math.min(total, start + Number(limitParam)) : total;
      out = out.slice(start, end);

      // count=exact → content-range header (what postgrest-js parses).
      if ((req.headers.prefer || "").includes("count=exact")) {
        const range =
          out.length === 0 ? `*/${total}` : `${start}-${start + out.length - 1}/${total}`;
        res.setHeader("content-range", range);
      }

      if (req.method === "HEAD") {
        res.writeHead(200, {});
        res.end();
        return;
      }
      if (wantsSingle(req)) {
        if (out.length === 1) return json(res, 200, out[0]);
        return json(res, 406, {
          code: "PGRST116",
          details: `Results contain ${out.length} rows`,
          hint: null,
          message: "JSON object requested, multiple (or no) rows returned",
        });
      }
      return json(res, 200, out);
    }

    if (req.method === "POST") {
      const body = await readBody(req);
      const list = Array.isArray(body) ? body : [body];
      const inserted = [];
      for (const raw of list) {
        const row = { ...raw };
        // RLS emulation — ownership is forced onto the caller's sub.
        if ("user_id" in row && sub) row.user_id = sub;
        if (tableId === "profiles" && sub) {
          if (row.id && row.id !== sub) {
            return json(res, 403, {
              code: "42501",
              details: null,
              hint: null,
              message: 'new row violates row-level security policy for table "profiles"',
            });
          }
          row.id = sub;
        }
        row.id = row.id ?? crypto.randomUUID();
        row.created_at = row.created_at ?? new Date().toISOString();
        rows.push(row);
        inserted.push(row);
      }
      if (wantsRepresentation(req)) return json(res, 201, wantsSingle(req) ? inserted[0] : inserted);
      return empty(res, 201);
    }

    if (req.method === "PATCH" || req.method === "DELETE") {
      const body = req.method === "PATCH" ? await readBody(req) : {};
      const targets = rows.filter((r) => matches(r, filters));
      if (req.method === "PATCH") {
        for (const r of targets) Object.assign(r, body, { updated_at: new Date().toISOString() });
      } else {
        const removedIds = targets.map((r) => r.id);
        for (const r of targets) rows.splice(rows.indexOf(r), 1);
        // Mirror the schema's `on delete cascade` FKs (test-only emulation).
        if (tableId === "youtube_channels") {
          const orphanComments = [];
          for (const r of table("comments")) {
            if (removedIds.includes(r.channel_id)) orphanComments.push(r.id);
          }
          for (const cid of orphanComments) {
            const cr = table("comments").find((r) => r.id === cid);
            if (cr) table("comments").splice(table("comments").indexOf(cr), 1);
          }
          for (const r of [...table("oauth_tokens")]) {
            if (removedIds.includes(r.channel_id)) table("oauth_tokens").splice(table("oauth_tokens").indexOf(r), 1);
          }
          for (const r of [...table("generated_replies")]) {
            if (orphanComments.includes(r.comment_id))
              table("generated_replies").splice(table("generated_replies").indexOf(r), 1);
          }
        }
      }
      if (wantsRepresentation(req)) {
        return json(res, 200, wantsSingle(req) ? targets[0] ?? null : targets);
      }
      return empty(res, 204);
    }

    return json(res, 405, { message: "method not allowed" });
  }

  async function handleAuth(req, res, pathname, searchParams) {
    const route = pathname.replace("/auth/v1", "");
    const body = req.method === "POST" || req.method === "PUT" ? await readBody(req) : {};

    if (req.method === "POST" && route === "/signup") {
      const email = String(body.email || "").toLowerCase();
      const existing = users.get(email);
      if (existing) return json(res, 200, { ...publicUser(existing), identities: [] });
      const user = createUser(email, body.password, body.data || {});
      if (autoconfirm) return json(res, 200, { ...makeSession(user.id), user: publicUser(user) });
      return json(res, 200, publicUser(user));
    }

    if (req.method === "POST" && route === "/token") {
      const grant = searchParams.get("grant_type");
      if (grant === "password") {
        const email = String(body.email || "").toLowerCase();
        const user = users.get(email);
        if (!user || user.password !== body.password) {
          return json(res, 400, {
            code: "invalid_credentials",
            error_code: "invalid_credentials",
            msg: "Invalid login credentials",
          });
        }
        return json(res, 200, { ...makeSession(user.id), user: publicUser(user) });
      }
      if (grant === "refresh_token") {
        const userId = refreshTokens.get(body.refresh_token);
        if (!userId) {
          return json(res, 400, {
            code: "refresh_token_not_found",
            error_code: "refresh_token_not_found",
            msg: "Invalid refresh token",
          });
        }
        refreshTokens.delete(body.refresh_token);
        return json(res, 200, {
          ...makeSession(userId),
          user: publicUser(usersById.get(userId)),
        });
      }
      if (grant === "pkce") {
        const record = authCodes.get(body.auth_code);
        if (!record || record.challenge !== sha256base64url(body.code_verifier)) {
          return json(res, 400, {
            code: "bad_code_verifier",
            error_code: "bad_code_verifier",
            msg: "Invalid code exchange",
          });
        }
        authCodes.delete(body.auth_code);
        return json(res, 200, {
          ...makeSession(record.userId),
          user: publicUser(usersById.get(record.userId)),
        });
      }
      return json(res, 400, { msg: "unsupported grant type" });
    }

    if (req.method === "POST" && route === "/logout") {
      const auth = req.headers.authorization || "";
      if (auth.startsWith("Bearer ")) accessTokens.delete(auth.slice(7));
      return empty(res, 204);
    }

    if (req.method === "GET" && route === "/user") {
      const user = authUserFromRequest(req);
      if (!user) {
        return json(res, 401, {
          code: "bad_jwt",
          error_code: "bad_jwt",
          msg: "invalid JWT: unable to parse or verify signature",
        });
      }
      return json(res, 200, publicUser(user));
    }

    if (req.method === "PUT" && route === "/user") {
      const user = authUserFromRequest(req);
      if (!user) return json(res, 401, { msg: "invalid token" });
      if (body.password) user.password = body.password;
      if (body.email) {
        users.delete(user.email);
        user.email = String(body.email).toLowerCase();
        users.set(user.email, user);
      }
      if (body.data) user.user_metadata = { ...user.user_metadata, ...body.data };
      return json(res, 200, publicUser(user));
    }

    if (req.method === "POST" && route === "/recover") {
      const email = String(body.email || "").toLowerCase();
      const user = users.get(email);
      // Always 200 — prevents account enumeration.
      if (user && body.code_challenge) {
        const code = `rc_${crypto.randomBytes(16).toString("hex")}`;
        authCodes.set(code, { userId: user.id, challenge: body.code_challenge });
      }
      return json(res, 200, {});
    }

    if (req.method === "GET" && route === "/verify") {
      const token = searchParams.get("token");
      const redirectTo = searchParams.get("redirect_to") || "/";
      if (!token || !authCodes.has(token)) {
        return redirect(res, `${redirectTo}${redirectTo.includes("?") ? "&" : "?"}error=invalid`);
      }
      const sep = redirectTo.includes("?") ? "&" : "?";
      return redirect(res, `${redirectTo}${sep}code=${token}`);
    }

    if (req.method === "GET" && route === "/authorize") {
      const provider = searchParams.get("provider");
      const redirectTo = searchParams.get("redirect_to") || "/";
      const challenge = searchParams.get("code_challenge");
      if (provider !== "google") return redirect(res, "/login?error=oauth");
      const email = "google.creator@example.com";
      let user = users.get(email);
      if (!user) user = createUser(email, crypto.randomUUID(), { name: "Google Creator" });
      const code = `gc_${crypto.randomBytes(16).toString("hex")}`;
      authCodes.set(code, { userId: user.id, challenge });
      const sep = redirectTo.includes("?") ? "&" : "?";
      return redirect(res, `${redirectTo}${sep}code=${code}`);
    }

    return json(res, 404, { msg: `stub: unhandled auth route ${route}` });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/rest/v1/")) {
        return await handleRest(req, res, url.pathname.slice("/rest/v1/".length), url.searchParams);
      }
      if (url.pathname.startsWith("/auth/v1/")) {
        return await handleAuth(req, res, url.pathname, url.searchParams);
      }
      return json(res, 404, { message: `stub: unhandled ${url.pathname}` });
    } catch (err) {
      console.error("[stub]", err);
      json(res, 500, { message: String(err?.message ?? err) });
    }
  });

  return {
    server,
    ANON_KEY,
    SERVICE_KEY,
    _state: { users, authCodes, tables, accessTokens },
    /** Mints a valid access token for a user (for direct REST assertions). */
    mintAccessToken(userId) {
      return makeSession(userId).access_token;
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
