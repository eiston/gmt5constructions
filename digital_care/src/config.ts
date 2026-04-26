import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const envSchema = z.object({
  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required"),
  GEMINI_MODEL: z.string().default("gemini-3-flash-preview"),
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid URL"),
  BOT_NAME: z.string().default("gmt4constructions"),
  BUSINESS_PHONE: z.string().default("+1 (555) 010-2026"),
  PORTFOLIO_URL: z.string().url().default("https://example.com/portfolio"),
  PAIRING_PHONE_NUMBER: z.string().optional(),
  CHAT_PROVIDER: z.enum(["baileys", "twilio", "meta"]).default("baileys"),
  DEBUG_REPLIES: z.string().optional(),
  ALLOW_FROM_ME: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_SECRET: z.string().optional(),
  TWILIO_WHATSAPP_FROM: z.string().optional(),
  TWILIO_WEBHOOK_PORT: z.coerce.number().int().positive().default(3000),
  META_WEBHOOK_PORT: z.coerce.number().int().positive().default(3000),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  META_GRAPH_API_VERSION: z.string().default("v25.0"),
  META_PAGE_ACCESS_TOKEN: z.string().optional(),
  META_INSTAGRAM_ACCESS_TOKEN: z.string().optional(),
  GOOGLE_SHEETS_ENABLED: z.string().optional(),
  GOOGLE_SHEETS_SPREADSHEET_ID: z.string().optional(),
  GOOGLE_SHEETS_TAB_NAME: z.string().optional(),
  GOOGLE_SHEETS_CLIENT_EMAIL: z.string().optional(),
  GOOGLE_SHEETS_PRIVATE_KEY: z.string().optional(),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  SERVICE_BASE_ADDRESS: z.string().optional()
});

const parsedEnv = envSchema.parse(process.env);

export const env = {
  ...parsedEnv,
  TWILIO_AUTH_TOKEN: parsedEnv.TWILIO_AUTH_TOKEN ?? parsedEnv.TWILIO_SECRET
};
