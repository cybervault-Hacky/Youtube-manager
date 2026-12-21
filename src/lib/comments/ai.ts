import "server-only";
import { AiProviderError, PROVIDERS } from "@/lib/ai/providers";
import { aiGenerateForUser } from "@/lib/ai/service";
import type {
  CommentClassification,
  CommentRecord,
  Personality,
} from "@/lib/db/types";

/**
 * Server-side AI analysis for comments: 7-class classification and
 * context-aware reply prompts. Both go through the same provider adapter
 * (OpenAI / Gemini / Anthropic) with the user's own stored key.
 */

export const CLASSIFICATIONS: CommentClassification[] = [
  "positive",
  "question",
  "suggestion",
  "negative",
  "spam",
  "abusive",
  "unclear",
];

export function isClassification(value: unknown): value is CommentClassification {
  return typeof value === "string" && (CLASSIFICATIONS as string[]).includes(value);
}

const CLASSIFY_SYSTEM = [
  "You are a YouTube comment moderator. Classify the viewer comment into exactly one category:",
  "- positive: praise, compliments, hype, thanks",
  "- question: asks the creator something",
  "- suggestion: proposes an idea, improvement or topic",
  "- negative: criticism, disappointment, dislikes",
  "- spam: advertising, scams, repeated/irrelevant promotional content",
  "- abusive: insults, harassment, hate, threats",
  "- unclear: cannot be understood or does not fit the others",
  'Reply with ONLY a JSON object: {"classification":"<one of: positive, question, suggestion, negative, spam, abusive, unclear>"} — no other text.',
].join("\n");

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Runs the AI classifier for one comment and returns the validated label. */
export async function classifyComment(input: {
  userId: string;
  keyId: string;
  comment: CommentRecord;
}): Promise<CommentClassification> {
  const { text } = await aiGenerateForUser({
    userId: input.userId,
    keyId: input.keyId,
    system: CLASSIFY_SYSTEM,
    user: `Video: ${input.comment.videoTitle || "recent upload"}\nComment by ${input.comment.author}: "${input.comment.text}"`,
  });

  const parsed = extractJson(text) as { classification?: unknown } | null;
  if (!parsed || !isClassification(parsed.classification)) {
    throw new AiProviderError(
      "The AI model returned an unexpected format instead of a classification. Try again.",
      "provider"
    );
  }
  return parsed.classification;
}

/** Builds the context block handed to the model when drafting a reply. */
export function buildReplyUserPrompt(
  comment: CommentRecord,
  personality?: Personality
): string {
  const lines = [
    `Video: ${comment.videoTitle || "the creator's recent upload"}`,
    `Viewer ${comment.author}${comment.authorHandle ? ` (${comment.authorHandle})` : ""} commented${comment.likes ? ` (${comment.likes} likes)` : ""}:`,
    `"${comment.text}"`,
  ];

  if (comment.classification) {
    lines.push(`Comment category: ${comment.classification}.`);
  }

  const thread = comment.existingReplies ?? [];
  if (thread.length > 0) {
    lines.push("Replies already on the thread:");
    for (const reply of thread.slice(0, 3)) {
      lines.push(`- ${reply.author}: "${reply.text.slice(0, 160)}"`);
    }
    if (thread.length > 3) lines.push(`(${thread.length - 3} more replies)`);
  }

  if (personality) {
    lines.push(
      `Tune the reply to warmth ${personality.warmth}/100, humor ${personality.humor}/100, formality ${personality.formality}/100.`
    );
  }

  const maxChars =
    personality?.replyLength === "short"
      ? 120
      : personality?.replyLength === "detailed"
        ? 600
        : 280;
  lines.push(
    `Write a single reply under ${maxChars} characters in the creator's voice. No quotes, no preamble.`
  );
  return lines.join("\n");
}

/** Human label for a classification (used in activity details). */
export function classificationLabel(c: CommentClassification): string {
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/** Provider label helper re-exported for route activity messages. */
export function providerLabel(provider: keyof typeof PROVIDERS): string {
  return PROVIDERS[provider].label;
}
