import type { AutomationSettings, Personality } from "@/lib/db/types";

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
    updatedAt: new Date().toISOString(),
  };
}
