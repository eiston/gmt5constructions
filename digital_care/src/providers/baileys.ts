import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  WAMessage
} from "baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";
import { handleIncomingText } from "../services/chatService";
import { env } from "../config";

const logger = pino({ level: "info" });
const botSentMessageIds = new Set<string>();
const allowFromMeInDirectChats = env.ALLOW_FROM_ME !== "false";

const extractText = (message: WAMessage): string | null => {
  const content = message.message;
  if (!content) {
    return null;
  }

  if (content.conversation) {
    return content.conversation;
  }

  if (content.extendedTextMessage?.text) {
    return content.extendedTextMessage.text;
  }

  if (content.imageMessage?.caption) {
    return content.imageMessage.caption;
  }

  if (content.videoMessage?.caption) {
    return content.videoMessage.caption;
  }

  return null;
};

const normalizeJid = (jid: string): string => {
  return jid.split(":")[0];
};

const shouldHandleMessage = (message: WAMessage, selfJid?: string): boolean => {
  const jid = message.key.remoteJid;
  if (!jid) {
    return false;
  }

  const isDirectChat = jid.endsWith("@s.whatsapp.net") || jid.endsWith("@lid");
  if (!isDirectChat) {
    return false;
  }

  if (message.key.fromMe) {
    if (allowFromMeInDirectChats) {
      return true;
    }

    return Boolean(selfJid && normalizeJid(jid) === normalizeJid(selfJid));
  }

  return true;
};

const normalizePhoneForPairing = (input: string): string => {
  return input.replace(/\D/g, "");
};

const trackBotMessage = (messageId?: string | null): void => {
  if (!messageId) {
    return;
  }

  botSentMessageIds.add(messageId);
  if (botSentMessageIds.size > 1000) {
    const oldest = botSentMessageIds.values().next().value;
    if (oldest) {
      botSentMessageIds.delete(oldest);
    }
  }
};

export const startBaileysBot = async (): Promise<void> => {
  const { state, saveCreds } = await useMultiFileAuthState("data/auth");
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger
  });

  let pairingRequested = false;

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      qrcode.generate(qr, { small: true });
      logger.info("Scan the QR code above with WhatsApp to pair this bot.");
    }

    if (connection === "open") {
      logger.info("WhatsApp connection open");
      return;
    }

    if (connection === "close") {
      const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      logger.warn({ statusCode }, "WhatsApp connection closed");
      if (shouldReconnect) {
        void startBaileysBot();
      }
    }
  });

  if (!state.creds.registered && env.PAIRING_PHONE_NUMBER) {
    const phoneNumber = normalizePhoneForPairing(env.PAIRING_PHONE_NUMBER);
    if (!pairingRequested && phoneNumber.length >= 8) {
      pairingRequested = true;
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(phoneNumber);
          logger.info(
            { code },
            "Use this pairing code in WhatsApp: Linked Devices > Link with phone number"
          );
        } catch (error) {
          logger.error({ error }, "Failed to request pairing code");
        }
      }, 2000);
    } else {
      logger.warn(
        "PAIRING_PHONE_NUMBER is set but invalid. Use country code + number, digits only."
      );
    }
  }

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" && type !== "append") {
      return;
    }

    const selfJid = sock.user?.id;

    for (const message of messages) {
      if (!shouldHandleMessage(message, selfJid)) {
        continue;
      }

      if (message.key.id && botSentMessageIds.has(message.key.id)) {
        continue;
      }

      const text = extractText(message);
      if (!text) {
        continue;
      }

      const whatsappId = message.key.remoteJid as string;

      try {
        const replies = await handleIncomingText({
          channelUserId: whatsappId,
          text,
          pushName: message.pushName ?? undefined,
          channel: "baileys"
        });

        for (const reply of replies) {
          const sent = await sock.sendMessage(whatsappId, { text: reply });
          trackBotMessage(sent?.key?.id);
        }
      } catch (error) {
        logger.error({ error }, "Failed to process inbound message");
        const sent = await sock.sendMessage(whatsappId, {
          text: "Temporary error on our side. Please try again in a moment."
        });
        trackBotMessage(sent?.key?.id);
      }
    }
  });
};
