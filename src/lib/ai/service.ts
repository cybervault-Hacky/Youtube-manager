import "server-only";
import { decrypt } from "@/lib/crypto";
import { findAiKey, listAiKeys, touchAiKey, updateAiKey } from "@/lib/db/queries";
import {
  AiProviderError,
  aiGenerate,
  testProviderConnection,
  type AiErrorKind,
} from "@/lib/ai/providers";
import type { AiKey, ProviderId } from "@/lib/db/types";

/**
 * Reusable AI service — the single place where stored credentials are
 * decrypted, used against a provider adapter, and cleaned up after.
 *
 * Guarantees:
 *  - keys are decrypted only in-memory for the duration of one call and are
 *    never logged, returned, or put in a URL;
 *  - every failure surfaces as AiProviderError with a classified `kind`
 *    (invalid_key | quota | rate_limit | bad_request | provider | network |
 *    timeout) and a message scrubbed of key material;
 *  - successful generation bumps `last_used_at`; connection tests persist
 *    `status` / `last_test_at` / `last_error` for the AI Settings page.
 */

export interface GenerateForUserInput {
  userId: string;
  /** Pin a specific stored key; otherwise `provider`, otherwise newest key. */
  keyId?: string;
  provider?: ProviderId;
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
}

export interface GenerateForUserResult {
  text: string;
  key: AiKey;
}

export async function aiGenerateForUser(
  input: GenerateForUserInput
): Promise<GenerateForUserResult> {
  const keys = await listAiKeys(input.userId);
  const key = input.keyId
    ? keys.find((k) => k.id === input.keyId)
    : input.provider
      ? keys.find((k) => k.provider === input.provider)
      : keys[0];

  if (!key) {
    throw new AiProviderError(
      "No AI API key configured yet. Add one in AI API Settings.",
      "bad_request"
    );
  }

  const text = await aiGenerate({
    provider: key.provider,
    apiKey: decrypt(key.encrypted),
    model: key.model,
    system: input.system,
    user: input.user,
    maxTokens: input.maxTokens,
    temperature: input.temperature,
  });

  await touchAiKey(input.userId, key.id);
  return { text, key };
}

export interface KeyTestResult {
  ok: boolean;
  status: "ok" | "error";
  message: string;
  testedAt: string;
}

/**
 * Runs the server-side connection test for a stored key and persists the
 * outcome. Always resolves (failures become `{ok:false}` + stored error) —
 * only truly unexpected errors reject.
 */
export async function aiTestKey(userId: string, keyId: string): Promise<KeyTestResult> {
  const key = await findAiKey(userId, keyId);
  if (!key) throw new AiProviderError("API key not found.", "bad_request");

  const testedAt = new Date().toISOString();
  try {
    const result = await testProviderConnection({
      provider: key.provider,
      apiKey: decrypt(key.encrypted),
      model: key.model,
    });
    await updateAiKey(userId, keyId, {
      status: "ok",
      lastTestAt: testedAt,
      lastError: null,
    });
    return { ok: true, status: "ok", message: result.message, testedAt };
  } catch (err) {
    const message =
      err instanceof AiProviderError
        ? err.message
        : "Unexpected error while testing the connection.";
    await updateAiKey(userId, keyId, {
      status: "error",
      lastTestAt: testedAt,
      lastError: message,
    });
    return { ok: false, status: "error", message, testedAt };
  }
}

/**
 * Tests an unsaved key supplied in the request body (Add-key modal
 * "Test connection" before saving). The key is used only in-memory for
 * this one provider ping — it is never stored, logged, or returned.
 * Always resolves with a safe, scrubbed message.
 */
export async function aiTestUnsavedKey(input: {
  provider: ProviderId;
  apiKey: string;
  model: string;
}): Promise<KeyTestResult> {
  const testedAt = new Date().toISOString();
  try {
    const result = await testProviderConnection({
      provider: input.provider,
      apiKey: input.apiKey,
      model: input.model,
    });
    return { ok: true, status: "ok", message: result.message, testedAt };
  } catch (err) {
    const message =
      err instanceof AiProviderError
        ? err.message
        : "Unexpected error while testing the connection.";
    return { ok: false, status: "error", message, testedAt };
  }
}

/** Maps a classified provider failure to the HTTP status the API should use. */
export function statusForAiError(kind: AiErrorKind): number {
  switch (kind) {
    case "invalid_key":
    case "bad_request":
      return 400;
    case "quota":
      return 402; // Payment Required — the provider says billing is the issue
    case "rate_limit":
      return 429;
    default:
      return 502;
  }
}
