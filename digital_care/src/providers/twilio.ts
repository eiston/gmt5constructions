import express, { Request, Response } from "express";
import pino from "pino";
import twilio from "twilio";
import { env } from "../config";
import { handleIncomingText } from "../services/chatService";

const logger = pino({ level: "info" });

const normalizeTwilioAddress = (address: string): string => {
  return address.replace(/^whatsapp:/, "");
};

export const startTwilioBot = async (): Promise<void> => {
  const app = express();
  app.use(express.urlencoded({ extended: false }));

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, provider: "twilio" });
  });

  app.post("/twilio/webhook", async (req: Request, res: Response) => {
    const fromRaw = String(req.body.From ?? "");
    const body = String(req.body.Body ?? "").trim();
    const profileName = req.body.ProfileName ? String(req.body.ProfileName) : undefined;
    logger.info(
      {
        fromRaw,
        body,
        waId: req.body.WaId,
        profileName
      },
      "Twilio inbound webhook"
    );

    const twiml = new twilio.twiml.MessagingResponse();

    if (!fromRaw || !body) {
      twiml.message("I received an empty message. Try sending text like 'menu' or 'schedule quote'.");
      res.type("text/xml").send(twiml.toString());
      return;
    }

    try {
      const whatsappId = normalizeTwilioAddress(fromRaw);

      const replies = await handleIncomingText({
        channelUserId: whatsappId,
        text: body,
        pushName: profileName,
        channel: "twilio"
      });

      for (const reply of replies) {
        twiml.message(reply);
      }

      res.type("text/xml").send(twiml.toString());
    } catch (error) {
      logger.error({ error }, "Failed to process Twilio inbound message");
      twiml.message("Temporary error on our side. Please try again in a moment.");
      res.type("text/xml").send(twiml.toString());
    }
  });

  app.listen(env.TWILIO_WEBHOOK_PORT, () => {
    logger.info(
      { port: env.TWILIO_WEBHOOK_PORT },
      "Twilio webhook server started. Configure Twilio WhatsApp webhook to POST /twilio/webhook"
    );
  });

  logger.warn(
    {
      hasAccountSid: Boolean(env.TWILIO_ACCOUNT_SID),
      hasAuthToken: Boolean(env.TWILIO_AUTH_TOKEN),
      from: env.TWILIO_WHATSAPP_FROM ?? null
    },
    "Twilio env check"
  );
};
