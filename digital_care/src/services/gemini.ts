import { GoogleGenAI } from "@google/genai";
import { env } from "../config";
import { systemPrompt } from "../prompts/systemPrompt";

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

const blockedPatterns = [
  /how\s+to\s+build\s+a\s+bomb/i,
  /bypass\s+building\s+codes?/i,
  /commit\s+fraud/i,
  /illegal/i
];

export const generateAiReply = async (
  fullHistory: string,
  latestUserMessage: string
): Promise<string> => {
  if (blockedPatterns.some((pattern) => pattern.test(latestUserMessage))) {
    return "I can only help with safe and legal landscaping or construction topics. I can help with project planning, scope ideas, and quote scheduling.";
  }

  const input = [
    "Conversation history (oldest to newest):",
    fullHistory,
    "",
    `Latest customer message: ${latestUserMessage}`,
    "",
    "Respond as the assistant."
  ].join("\n");

  try {
    const response = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: input,
      config: {
        systemInstruction: systemPrompt,
        temperature: 0.3
      }
    });

    const text = response.text?.trim();
    if (!text) {
      return "I can help with landscaping and construction questions, share our portfolio, or schedule a quote. Reply with 'menu' to see options.";
    }

    return text;
  } catch (error) {
    console.error("Gemini error:", error);
    return "I hit a temporary AI issue. I can still help with deterministic options: reply 'portfolio' or 'schedule quote'.";
  }
};

export type FlowIntent =
  | "affirmative"
  | "negative"
  | "busy"
  | "provide_address"
  | "choose_slot"
  | "unknown";

export type FlowIntentResult = {
  intent: FlowIntent;
  slot?: string;
};

const extractJsonObject = (text: string): string | null => {
  const match = text.match(/\{[\s\S]*\}/);
  return match ? match[0] : null;
};

export const parseFlowIntent = async (params: {
  stage: "address_confirm" | "time_confirm";
  userMessage: string;
  suggestedSlot?: string;
  slotSuggestions?: string[];
}): Promise<FlowIntentResult> => {
  const prompt =
    params.stage === "address_confirm"
      ? [
          "Classify user response in address confirmation step.",
          "Return JSON only with shape: {\"intent\":\"affirmative|negative|provide_address|unknown\"}.",
          "If user confirms address, intent=affirmative.",
          "If user rejects/corrects, intent=negative or provide_address.",
          `User message: ${params.userMessage}`
        ].join("\n")
      : [
          "Classify user response in inspection time confirmation step.",
          "Return JSON only with shape: {\"intent\":\"affirmative|negative|busy|choose_slot|unknown\",\"slot\":\"...optional...\"}.",
          "Use choose_slot only if user explicitly mentions a specific window.",
          `Suggested slot: ${params.suggestedSlot ?? ""}`,
          `Available slots: ${(params.slotSuggestions ?? []).join(", ")}`,
          `User message: ${params.userMessage}`
        ].join("\n");

  try {
    const response = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: prompt,
      config: {
        temperature: 0
      }
    });

    const text = response.text?.trim() ?? "";
    const jsonText = extractJsonObject(text);
    if (!jsonText) {
      return { intent: "unknown" };
    }

    const parsed = JSON.parse(jsonText) as FlowIntentResult;
    if (!parsed.intent) {
      return { intent: "unknown" };
    }

    return parsed;
  } catch {
    return { intent: "unknown" };
  }
};

export type ConversationState = {
  userAlias?: string;
  projectInquiry?: string;
  projectType?: string;
  portfolioLink?: string;
  address?: string;
  verifiedAddress?: string;
  city?: string;
  timeWindow?: string;
  timeConfirmed?: boolean;
  bookingIntent?: boolean;
  detailsConfirmationPending?: boolean;
  detailsConfirmed?: boolean;
};

export type ConversationTurnResult = {
  reply: string;
  updates: Partial<ConversationState>;
};

const conversationGuardrails = `
You are a professional, friendly landscaping/construction assistant.
Keep messages short and simple.
Rules:
1) Ask at most one question per message.
2) Do not ask for information already known.
3) Required fields to complete booking: project inquiry, address, user alias, time window confirmation.
4) If project inquiry is known but booking not confirmed, share one relevant portfolio link and ask if they want to book inspection.
5) If user is Chinese, reply in Simplified Chinese. When asking name in Chinese, use exactly: 怎么称呼您？
6) Keep tone neutral and human; avoid hype and long explanations.
7) Stay within landscaping/construction domain.
8) Output JSON only with this shape:
{"reply":"...","updates":{"userAlias":"?","projectInquiry":"?","projectType":"?","portfolioLink":"?","address":"?","timeWindow":"?","timeConfirmed":true/false,"bookingIntent":true/false}}
Use only fields you can infer confidently.`;

export const runConversationTurn = async (params: {
  history: string;
  latestUserMessage: string;
  state: ConversationState;
  suggestedTimeWindow?: string;
  nextTimeWindow?: string;
  portfolioCatalog: Array<{ type: string; link: string }>;
}): Promise<ConversationTurnResult> => {
  const input = [
    conversationGuardrails,
    "",
    "Known state JSON:",
    JSON.stringify(params.state),
    "",
    `Suggested time window: ${params.suggestedTimeWindow ?? ""}`,
    `Next time window: ${params.nextTimeWindow ?? ""}`,
    "",
    "Portfolio catalog JSON:",
    JSON.stringify(params.portfolioCatalog),
    "",
    "Conversation history (oldest to newest):",
    params.history,
    "",
    `Latest customer message: ${params.latestUserMessage}`
  ].join("\n");

  try {
    const response = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: input,
      config: {
        temperature: 0.2
      }
    });

    const text = response.text?.trim() ?? "";
    const jsonText = extractJsonObject(text);
    if (!jsonText) {
      return { reply: "Could you share a bit more detail?", updates: {} };
    }

    const parsed = JSON.parse(jsonText) as ConversationTurnResult;
    if (!parsed.reply || typeof parsed.reply !== "string") {
      return { reply: "Could you share a bit more detail?", updates: {} };
    }

    return {
      reply: parsed.reply.trim(),
      updates: parsed.updates ?? {}
    };
  } catch (error) {
    console.error("Conversation turn parse error:", error);
    return { reply: "Could you share a bit more detail?", updates: {} };
  }
};
