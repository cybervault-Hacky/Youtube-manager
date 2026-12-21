/**
 * Local OpenAI / Gemini / Anthropic API stub — TEST ONLY.
 *
 * Never imported by application code (src/). Behaviour is driven by the API
 * key itself so tests can provoke each error class:
 *
 *   key contains "invalid"  → 401 unauthorized
 *   key contains "quota"    → 429 insufficient_quota (OpenAI) /
 *                             429 RESOURCE_EXHAUSTED (Gemini)
 *   key contains "down"     → 500 provider outage
 *   otherwise               → 200 with a valid response body
 *
 * Records every request (headers + path + query) so tests can assert keys
 * travel in headers and NEVER in URLs.
 */
import http from "node:http";

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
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

function classifyKey(key) {
  if (!key) return "invalid";
  if (key.includes("invalid")) return "invalid";
  if (key.includes("quota")) return "quota";
  if (key.includes("down")) return "down";
  return "valid";
}

/** All prompt text from an OpenAI / Gemini / Anthropic chat request. */
function promptParts(body) {
  const system = typeof body?.system === "string" ? body.system : (typeof body?.system_instruction === "string" ? body.system_instruction : "");
  let user = "";
  if (Array.isArray(body?.messages)) {
    const last = body.messages[body.messages.length - 1];
    user =
      typeof last?.content === "string"
        ? last.content
        : JSON.stringify(last?.content ?? "");
  } else if (typeof body?.input === "string") {
    user = body.input;
  } else if (Array.isArray(body?.contents)) {
    const last = body.contents[body.contents.length - 1];
    user = (last?.parts ?? []).map((part) => part?.text ?? "").join(" ");
  } else if (Array.isArray(body?.messages) === false && body?.messages) {
    user = "";
  }
  // OpenAI-style: first message carries the system prompt as a role.
  if (!system && Array.isArray(body?.messages)) {
    const sysMsg = body.messages.find((m) => m?.role === "system");
    if (typeof sysMsg?.content === "string") {
      return { system: sysMsg.content, user };
    }
  }
  return { system, user };
}

/**
 * Test-only classifier: when the app asks for comment classification
 * (marked by the system prompt), answer with the matching label based on
 * the COMMENT TEXT ONLY (the system prompt names all seven categories and
 * must not influence the verdict) so end-to-end assertions are deterministic.
 */
function classificationFor(parts) {
  if (!parts.system.includes("YouTube comment moderator")) return null;
  const text = parts.user;
  if (text.includes("?")) return "question";
  if (/buy|spam|followers|cheap/i.test(text)) return "spam";
  if (/waste|terrible|awful|hate|worst/i.test(text)) return "negative";
  if (/amazing|insane|keep up|great|love/i.test(text)) return "positive";
  return "unclear";
}

function successContent(provider, body) {
  const cls = classificationFor(promptParts(body));
  if (cls) return JSON.stringify({ classification: cls });
  if (provider === "openai") return "stub-openai-draft";
  if (provider === "google") return "stub-gemini-draft";
  return "stub-anthropic-draft";
}

function writeError(res, provider, key) {
  if (key === "invalid") {
    if (provider === "google") {
      json(res, 400, {
        error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" },
      });
      return true;
    }
    json(res, 401, {
      error: { message: "Incorrect API key provided.", type: "invalid_request_error", code: "invalid_api_key" },
    });
    return true;
  }
  if (key === "quota") {
    if (provider === "google") {
      json(res, 429, {
        error: { code: 429, message: "Resource has been exhausted (e.g. check quota).", status: "RESOURCE_EXHAUSTED" },
      });
      return true;
    }
    json(res, 429, {
      error: {
        message: "You exceeded your current quota, please check your plan and billing details.",
        type: "insufficient_quota",
        code: "insufficient_quota",
      },
    });
    return true;
  }
  if (key === "down") {
    json(res, 500, { error: { message: "The server had an error while processing your request." } });
    return true;
  }
  return false;
}

export function createStubAI() {
  const requests = []; // { provider, path, query, authHeader, keyInHeader, body }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;

      /* ── OpenAI ── */
      if (path.startsWith("/v1/chat/completions")) {
        const body = await readBody(req);
        const rawAuth = req.headers.authorization || "";
        const key = rawAuth.startsWith("Bearer ") ? rawAuth.slice(7) : "";
        const verdict = classifyKey(key);
        requests.push({
          provider: "openai",
          path,
          query: url.search,
          keyInHeader: rawAuth.startsWith("Bearer "),
          keyInQuery: url.search.includes(key) && key.length > 0,
          model: body.model,
          // Prompt halves for prompt-content assertions (tests only).
          ...promptParts(body),
        });
        if (writeError(res, "openai", verdict)) return;
        return json(res, 200, {
          id: "chatcmpl-stub",
          choices: [
            {
              message: { role: "assistant", content: successContent("openai", body) },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
        });
      }

      if (path === "/v1/models") {
        const rawAuth = req.headers.authorization || "";
        const key = rawAuth.startsWith("Bearer ") ? rawAuth.slice(7) : "";
        const verdict = classifyKey(key);
        requests.push({ provider: "openai", path, query: url.search, keyInHeader: true, keyInQuery: false });
        if (writeError(res, "openai", verdict)) return;
        return json(res, 200, { data: [{ id: "gpt-4o-mini" }] });
      }

      /* ── Google Gemini ── */
      if (path === "/v1beta/interactions" || path.includes(":generateContent")) {
        const body = await readBody(req);
        const headerKey = req.headers["x-goog-api-key"] || "";
        const queryKey = url.searchParams.get("key") || "";
        const key = headerKey || queryKey;
        const verdict = classifyKey(key);
        const model = body.model ?? path.match(/models\/([^:]+):/)?.[1] ?? "?";
        requests.push({
          provider: "google",
          path,
          query: url.search,
          keyInHeader: Boolean(headerKey),
          keyInQuery: Boolean(queryKey), // must stay FALSE — keys never in URLs
          model,
          ...promptParts(body),
        });
        if (writeError(res, "google", verdict)) return;
        if (path === "/v1beta/interactions") {
          return json(res, 200, {
            id: "interaction_stub",
            steps: [{ type: "model_output", content: [{ type: "text", text: successContent("google", body) }] }],
          });
        }
        return json(res, 200, {
          candidates: [{ content: { parts: [{ text: successContent("google", body) }], role: "model" }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
        });
      }

      /* ── Anthropic ── */
      if (path === "/v1/messages") {
        const body = await readBody(req);
        const key = req.headers["x-api-key"] || "";
        const verdict = classifyKey(key);
        requests.push({
          provider: "anthropic",
          path,
          query: url.search,
          keyInHeader: Boolean(req.headers["x-api-key"]),
          keyInQuery: url.search.includes(key) && key.length > 0,
          model: body.model,
          ...promptParts(body),
        });
        if (writeError(res, "anthropic", verdict)) return;
        return json(res, 200, {
          id: "msg_stub",
          type: "message",
          role: "assistant",
          content: [{ type: "text", text: successContent("anthropic", body) }],
          stop_reason: "end_turn",
        });
      }

      return json(res, 404, { error: { message: `stub: unhandled ${path}` } });
    } catch (err) {
      console.error("[stub-ai]", err);
      json(res, 500, { error: { message: String(err?.message ?? err) } });
    }
  });

  return {
    server,
    _state: { requests },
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
