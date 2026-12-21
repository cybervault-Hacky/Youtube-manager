import type {
  AutomationSettings,
  CategoryRules,
  Personality,
  PersonalityPreset,
} from "@/lib/db/types";

/**
 * Preset starting points. Clicking one applies these values (the user can
 * still fine-tune afterwards — any manual slider edit marks the profile
 * "custom").
 */
export const PERSONALITY_PRESETS: Record<
  Exclude<PersonalityPreset, "custom">,
  {
    label: string;
    blurb: string;
    warmth: number;
    humor: number;
    formality: number;
    casualSlang: boolean;
  }
> = {
  friendly: {
    label: "Friendly",
    blurb: "Warm, appreciative, viewer-first.",
    warmth: 90,
    humor: 50,
    formality: 30,
    casualSlang: false,
  },
  funny: {
    label: "Funny",
    blurb: "Playful, witty, a little self-deprecating.",
    warmth: 70,
    humor: 85,
    formality: 20,
    casualSlang: false,
  },
  professional: {
    label: "Professional",
    blurb: "Polished, precise, brand-safe.",
    warmth: 55,
    humor: 15,
    formality: 85,
    casualSlang: false,
  },
  casual: {
    label: "Casual",
    blurb: "Relaxed, chatty, natural slang.",
    warmth: 75,
    humor: 55,
    formality: 15,
    casualSlang: true,
  },
};

export function defaultPersonality(userId: string, channelId: string | null = null): Personality {
  return {
    userId,
    channelId,
    preset: "custom",
    warmth: 70,
    humor: 45,
    formality: 35,
    language: "English",
    emojiPolicy: "occasional",
    autoLanguage: true,
    casualSlang: false,
    avoidRepetitive: true,
    replyLength: "medium",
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
