import type { CommentRecord } from "@/lib/store/types";

/**
 * Clearly-labelled sample content used to preview the Comment Manager and
 * Analytics screens before a real YouTube channel is connected. Every record
 * is flagged `preview: true` and the UI shows a persistent "sample data"
 * notice — nothing here is presented as live channel data.
 */

interface SeedComment {
  author: string;
  handle: string;
  hue: number;
  text: string;
  videoTitle: string;
  likes: number;
  minutesAgo: number;
  sentiment: CommentRecord["sentiment"];
}

const SEEDS: SeedComment[] = [
  {
    author: "Maya Rodriguez",
    handle: "@mayabuilds",
    hue: 350,
    text: "This editing style is insane 🔥 how long did it take to put the whole sequence together?",
    videoTitle: "I Built an AI Agent in 24 Hours",
    likes: 128,
    minutesAgo: 24,
    sentiment: "positive",
  },
  {
    author: "Devon Clarke",
    handle: "@devoncodes",
    hue: 210,
    text: "3:42 is the part everyone came for 😂 but honestly the whole breakdown was worth it",
    videoTitle: "I Built an AI Agent in 24 Hours",
    likes: 64,
    minutesAgo: 95,
    sentiment: "positive",
  },
  {
    author: "Priya Nair",
    handle: "@priyacreates",
    hue: 150,
    text: "What mic are you using? The audio is crystal clear compared to last month's videos",
    videoTitle: "My Full Studio Setup for 2026",
    likes: 41,
    minutesAgo: 180,
    sentiment: "question",
  },
  {
    author: "Tomás Herrera",
    handle: "@tomash",
    hue: 40,
    text: "Been following since 200k subs — the growth and quality jump has been crazy to watch",
    videoTitle: "The Tool That Changed My Workflow",
    likes: 212,
    minutesAgo: 320,
    sentiment: "positive",
  },
  {
    author: "Jordan Lee",
    handle: "@jordanlee",
    hue: 280,
    text: "Honestly the last two minutes felt repetitive, but the first half was great",
    videoTitle: "The Tool That Changed My Workflow",
    likes: 17,
    minutesAgo: 420,
    sentiment: "negative",
  },
  {
    author: "Aisha Bello",
    handle: "@aishab",
    hue: 10,
    text: "Could you do a follow-up on how you handle rate limits in production? That part went too fast",
    videoTitle: "I Built an AI Agent in 24 Hours",
    likes: 89,
    minutesAgo: 610,
    sentiment: "question",
  },
  {
    author: "Leo Fischer",
    handle: "@leomakes",
    hue: 190,
    text: "The timestamps in the description saved me so much time, thank you for doing those",
    videoTitle: "My Full Studio Setup for 2026",
    likes: 33,
    minutesAgo: 1_440,
    sentiment: "positive",
  },
  {
    author: "Spam Bot 3000",
    handle: "@freefollowersnow",
    hue: 0,
    text: "CLAIM YOUR FREE GIFT CARD NOW click my profile link limited time!!!",
    videoTitle: "The Tool That Changed My Workflow",
    likes: 0,
    minutesAgo: 1_560,
    sentiment: "negative",
  },
];

export function buildPreviewComments(userId: string, channelId: string): CommentRecord[] {
  const now = Date.now();
  return SEEDS.map((seed, i) => ({
    id: `prev_${channelId}_${i}`,
    userId,
    channelId,
    author: seed.author,
    authorHandle: seed.handle,
    avatarHue: seed.hue,
    text: seed.text,
    videoTitle: seed.videoTitle,
    likes: seed.likes,
    createdAt: new Date(now - seed.minutesAgo * 60_000).toISOString(),
    status: "new" as const,
    sentiment: seed.sentiment,
    preview: true,
  }));
}

/** Sample engagement series for the analytics preview (labelled in the UI). */
export const SAMPLE_ENGAGEMENT = {
  views: [4210, 5180, 4760, 6390, 7120, 6840, 8450, 9210, 8870, 10240, 11560, 10980, 12740, 13920],
  comments: [128, 154, 141, 190, 216, 203, 251, 274, 260, 305, 341, 322, 376, 412],
  labels: ["Dec 7", "Dec 8", "Dec 9", "Dec 10", "Dec 11", "Dec 12", "Dec 13", "Dec 14", "Dec 15", "Dec 16", "Dec 17", "Dec 18", "Dec 19", "Dec 20"],
  sentiment: { positive: 68, neutral: 19, negative: 8, question: 5 },
};
