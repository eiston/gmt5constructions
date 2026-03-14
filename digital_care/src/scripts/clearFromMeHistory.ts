import { config as loadEnv } from "dotenv";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";

loadEnv();

const selfJidFromEnv = process.env.SELF_WHATSAPP_JID?.trim();

const main = async (): Promise<void> => {
  const contacts = await prisma.contact.findMany({
    where: {
      OR: [
        { whatsappId: { endsWith: "@lid" } },
        ...(selfJidFromEnv ? [{ whatsappId: selfJidFromEnv }] : [])
      ]
    },
    select: { id: true, whatsappId: true }
  });

  if (contacts.length === 0) {
    console.log("No self-chat contacts found. Nothing to clear.");
    return;
  }

  const contactIds = contacts.map((c) => c.id);

  const deletedMessages = await prisma.message.deleteMany({
    where: {
      contactId: { in: contactIds }
    }
  });

  await prisma.contact.updateMany({
    where: { id: { in: contactIds } },
    data: { flowState: null, flowData: Prisma.DbNull }
  });

  console.log(`Cleared ${deletedMessages.count} messages from ${contacts.length} self-chat contact(s).`);
  for (const contact of contacts) {
    console.log(`- ${contact.whatsappId}`);
  }
};

main()
  .catch((error) => {
    console.error("Failed to clear self-chat history:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
