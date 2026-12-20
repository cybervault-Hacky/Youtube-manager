import type { Personality, ProviderId } from "@/lib/store/types";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  keyHint: string;
  defaultModel: string;
  models: string[];
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    keyHint: "sk-…",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    keyHint: "sk-ant-…",
    defaultModel: "claude-3-5-sonnet-latest",
    models: ["claude-3-5-sonnet-latest", "claude-3-5-haiku-latest", "claude-sonnet-4-20250514"],
  },
  google: {
    id: "google",
    label: "Google Gemini",
    keyHint: "AIza…",
    defaultModel: "gemini-2.0-flash",
    models: ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-2.5-pro"],
  },
};

export class AiProviderError extends Error {}

function buildSystemPrompt(personality: Personality): string {
  const emojiLine =
    personality.emojiPolicy === "never"
      ? "Never use emojis."
      : personality.emojiPolicy === "frequent"
        ? "Use emojis naturally and frequently."
        : "Use at most one emoji when it genuinely fits.";
  const tone = [
    `warmth ${personality.warmth}/100`,
    `humor ${personality.humor}/100`,
    `formality ${personality.formality}/100`,
  ].join(", ");

  return [
    "You are the reply assistant for a YouTube creator. Write ONE reply to the viewer comment below.",
    `Tone profile: ${tone}.`,
    `Language: ${personality.language}.`,
    emojiLine,
    "Rules:",
    "- Reply directly to what the viewer said; never ignore their point.",
    "- Max 280 characters unless the comment clearly needs more.",
    "- No hashtags, no @mentions, no links.",
    "- Sound like a human creator, not a brand account.",
    personality.signature ? `- Sign off with: ${personality.signature}` : "",
    personality.customInstructions
      ? `Creator instructions: ${personality.customInstructions}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function timedFetch(url: string, init: RequestInit, ms = 30_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new AiProviderError("The AI provider timed out after 30 seconds.");
    }
    throw new AiProviderError(
      "Could not reach the AI provider. Check your network connection and API key, then try again."
    );
  } finally {
    clearTimeout(timer);
  }
}

function extractText(provider: ProviderId, json: unknown): string {
  const j = json as Record<string, any>;
  if (provider === "openai") {
    const text = j?.choices?.[0]?.message?.content;
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  if (provider === "anthropic") {
    const blocks = j?.content as Array<{ type: string; text?: string }> | undefined;
    const text = blocks?.find((b) => b.type === "text")?.text;
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  if (provider === "google") {
    const text = j?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("");
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  throw new AiProviderError("The AI provider returned an unexpected response shape.");
}

export interface GenerateReplyInput {
  provider: ProviderId;
  apiKey: string;
  model: string;
  personality: Personality;
  comment: string;
  videoTitle?: string;
}

export async function generateReply(input: GenerateReplyInput): Promise<string> {
  const system = buildSystemPrompt(input.personality);
  const user = `Video: ${input.videoTitle ?? "recent upload"}\nViewer comment: "${input.comment}"`;

  let url: string;
  let init: RequestInit;

  if (input.provider === "openai") {
    url = "https://api.openai.com/v1/chat/completions";
    init = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${input.apiKey}`,
      },
      body: JSON.stringify({
        model: input.model || PROVIDERS.openai.defaultModel,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: 300,
        temperature: 0.7,
      }),
    };
  } else if (input.provider === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    init = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": input.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: input.model || PROVIDERS.anthropic.defaultModel,
        system,
        messages: [{ role: "user", content: user }],
        max_tokens: 300,
        temperature: 0.7,
      }),
    };
  } else {
    const model = input.model || PROVIDERS.google.defaultModel;
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(input.apiKey)}`;
    init = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: `${system}\n\n${user}` }] }],
        generationConfig: { maxOutputTokens: 300, temperature: 0.7 },
      }),
    };
  }

  const res = await timedFetch(url, init);
  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const message =
      (json as { error?: { message?: string } })?.error?.message ??
      `The provider responded with status ${res.status}.`;
    if (res.status === 401 || res.status === 403) {
      throw new AiProviderError(`Your API key was rejected by ${PROVIDERS[input.provider].label}. ${message}`);
    }
    if (res.status === 429) {
      throw new AiProviderError(`Rate limited by ${PROVIDERS[input.provider].label}. Try again shortly.`);
    }
    throw new AiProviderError(message);
  }

  return extractText(input.provider, json);
}
