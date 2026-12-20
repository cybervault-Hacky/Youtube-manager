import type { AutomationSettings, CategoryRules, Personality } from "@/lib/db/types";

export function defaultPersonality(userId: string): Personality {
  return {
    userId,
    warmth: 70,
    humor: 45,
    formality: 35,
    language: "English",
    emojiPolicy: "occasional",
    signature: "",
    customInstructions:
      "Always thank the viewer for commenting. Keep replies under two sentences when possible.",
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Defaults a brand-new user gets. Approval mode is the default: the engine
 * may discover and draft, but NOTHING publishes until the user explicitly
 * opts in to automatic mode (autoReply ON + reviewBeforeSend OFF).
 */
export function defaultCategoryRules(): CategoryRules {
  return {
    positive: "auto",
    question: "auto",
    suggestion: "auto",
    negative: "queue",
    spam: "queue",
    abusive: "queue",
    unclear: "queue",
  };
}

export function defaultAutomation(userId: string): AutomationSettings {
  return {
    userId,
    autoReply: false,
    autoResolve: false,
    reviewBeforeSend: true,
    sentimentThreshold: 60,
    maxRepliesPerDay: 25,
    quietHoursEnabled: true,
    quietStart: "22:00",
    quietEnd: "08:00",
    blockedWords: [],
    keywords: [],
    engineEnabled: true,
    emergencyStop: false,
    categoryRules: defaultCategoryRules(),
    reviewSpam: true,
    reviewAbusive: true,
    minDelaySeconds: 60,
    maxGenerationRetries: 2,
    syncIntervalMinutes: 15,
    aiKeyId: null,
    lastPublishAt: null,
    updatedAt: new Date().toISOString(),
  };
}
