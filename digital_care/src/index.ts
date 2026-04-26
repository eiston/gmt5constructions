import pino from "pino";
import { prisma } from "./lib/prisma";
import { env } from "./config";
import { startBaileysBot } from "./providers/baileys";
import { startMetaBot } from "./providers/meta";
import { startTwilioBot } from "./providers/twilio";

const logger = pino({ level: "info" });

const start = async (): Promise<void> => {
  logger.info({ provider: env.CHAT_PROVIDER }, "Starting chatbot provider");

  if (env.CHAT_PROVIDER === "twilio") {
    await startTwilioBot();
    return;
  }

  if (env.CHAT_PROVIDER === "meta") {
    await startMetaBot();
    return;
  }

  await startBaileysBot();
};

const shutdown = async (): Promise<void> => {
  logger.info("Shutting down");
  await prisma.$disconnect();
  process.exit(0);
};

process.on("SIGINT", () => {
  void shutdown();
});

process.on("SIGTERM", () => {
  void shutdown();
});

void start();
