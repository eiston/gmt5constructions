import express, { Request, Response } from "express";
import pino from "pino";
import { env } from "../config";
import { ChatChannel, handleIncomingText } from "../services/chatService";

const logger = pino({ level: "info" });

type MetaMessagingEvent = {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: { text?: string; is_echo?: boolean };
};

type MetaWebhookBody = {
  object?: string;
  entry?: Array<{
    id?: string;
    messaging?: MetaMessagingEvent[];
  }>;
};

const getVerifyToken = (): string => env.META_WEBHOOK_VERIFY_TOKEN ?? "";

const inferChannel = (object: string | undefined): ChatChannel | null => {
  if (object === "page") {
    return "meta_messenger";
  }

  if (object === "instagram") {
    return "meta_instagram";
  }

  return null;
};

const getAccessToken = (channel: ChatChannel): string | null => {
  if (channel === "meta_messenger") {
    return env.META_PAGE_ACCESS_TOKEN ?? null;
  }

  if (channel === "meta_instagram") {
    return env.META_INSTAGRAM_ACCESS_TOKEN ?? null;
  }

  return null;
};

const sendMetaText = async (params: {
  channel: ChatChannel;
  actorId: string;
  recipientId: string;
  text: string;
}): Promise<void> => {
  const accessToken = getAccessToken(params.channel);
  if (!accessToken) {
    throw new Error(`Missing access token for ${params.channel}`);
  }

  const response = await fetch(
    `https://graph.facebook.com/${env.META_GRAPH_API_VERSION}/${params.actorId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipient: { id: params.recipientId },
        messaging_type: "RESPONSE",
        message: { text: params.text }
      })
    }
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Meta send API failed (${response.status}): ${body}`);
  }
};

const handleMessagingEvent = async (channel: ChatChannel, event: MetaMessagingEvent): Promise<void> => {
  const senderId = event.sender?.id;
  const actorId = event.recipient?.id;
  const text = event.message?.text?.trim();

  if (!senderId || !actorId || !text || event.message?.is_echo) {
    return;
  }

  const replies = await handleIncomingText({
    channelUserId: `${channel}:${senderId}`,
    text,
    channel
  });

  for (const reply of replies) {
    await sendMetaText({
      channel,
      actorId,
      recipientId: senderId,
      text: reply
    });
  }
};

export const startMetaBot = async (): Promise<void> => {
  const app = express();
  app.use(express.json());

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, provider: "meta" });
  });

  app.get("/meta/webhook", (req: Request, res: Response) => {
    const mode = String(req.query["hub.mode"] ?? "");
    const token = String(req.query["hub.verify_token"] ?? "");
    const challenge = String(req.query["hub.challenge"] ?? "");

    if (mode === "subscribe" && token === getVerifyToken()) {
      res.status(200).send(challenge);
      return;
    }

    res.sendStatus(403);
  });

  app.post("/meta/webhook", async (req: Request, res: Response) => {
    const body = req.body as MetaWebhookBody;
    const channel = inferChannel(body.object);

    if (!channel) {
      logger.warn({ object: body.object }, "Ignoring unsupported Meta webhook object");
      res.sendStatus(200);
      return;
    }

    try {
      for (const entry of body.entry ?? []) {
        for (const event of entry.messaging ?? []) {
          await handleMessagingEvent(channel, event);
        }
      }

      res.sendStatus(200);
    } catch (error) {
      logger.error({ error, body }, "Failed to process Meta webhook");
      res.sendStatus(500);
    }
  });

  app.listen(env.META_WEBHOOK_PORT, () => {
    logger.info(
      { port: env.META_WEBHOOK_PORT },
      "Meta webhook server started. Configure Meta Webhooks to GET/POST /meta/webhook"
    );
  });

  logger.warn(
    {
      hasVerifyToken: Boolean(env.META_WEBHOOK_VERIFY_TOKEN),
      hasPageToken: Boolean(env.META_PAGE_ACCESS_TOKEN),
      hasInstagramToken: Boolean(env.META_INSTAGRAM_ACCESS_TOKEN)
    },
    "Meta env check"
  );
};
