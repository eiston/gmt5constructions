import { Contact, MessageRole } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { geocodeAddress } from "./maps";
import { upsertProjectLead } from "./googleSheets";
import { createAppointment, getNextAvailableSlots, normalizeWindowKey } from "./scheduling";
import { ConversationState, runConversationTurn } from "./gemini";

export type ChatChannel = "baileys" | "twilio" | "meta_messenger" | "meta_instagram";

const PORTFOLIO_CATALOG: Array<{ type: string; link: string; keywords: RegExp }> = [
  {
    type: "patio",
    link: "https://portfolio.gmt5constructions.com/patio-modern-stone",
    keywords: /(patio|paver|deck|outdoor living|庭院|铺砖)/i
  },
  {
    type: "lawn",
    link: "https://portfolio.gmt5constructions.com/lawn-install-revive",
    keywords: /(lawn|grass|sod|turf|草坪)/i
  },
  {
    type: "irrigation",
    link: "https://portfolio.gmt5constructions.com/irrigation-smart-zones",
    keywords: /(irrigation|sprinkler|drip|灌溉|喷淋)/i
  },
  {
    type: "retaining_wall",
    link: "https://portfolio.gmt5constructions.com/retaining-wall-hillside",
    keywords: /(retaining wall|wall|挡土墙)/i
  },
  {
    type: "driveway",
    link: "https://portfolio.gmt5constructions.com/driveway-concrete-paver",
    keywords: /(driveway|concrete|asphalt|车道)/i
  },
  {
    type: "fence",
    link: "https://portfolio.gmt5constructions.com/fence-wood-metal",
    keywords: /(fence|gate|围栏|大门)/i
  },
  {
    type: "general_landscaping",
    link: "https://portfolio.gmt5constructions.com/landscaping-mixed-projects",
    keywords: /(landscap|garden|yard|construction|园林|花园|施工)/i
  }
];

const ensureContact = async (channelUserId: string, pushName?: string): Promise<Contact> => {
  return prisma.contact.upsert({
    where: { whatsappId: channelUserId },
    create: {
      whatsappId: channelUserId,
      name: pushName
    },
    update: {
      name: pushName ?? undefined
    }
  });
};

const saveMessage = async (contactId: string, role: MessageRole, content: string): Promise<void> => {
  await prisma.message.create({
    data: {
      contactId,
      role,
      content
    }
  });
};

const buildHistoryTranscript = async (contactId: string): Promise<string> => {
  const messages = await prisma.message.findMany({
    where: { contactId },
    orderBy: { createdAt: "asc" }
  });

  return messages
    .map((message) => {
      const who = message.role === "USER" ? "Customer" : "Assistant";
      return `[${message.createdAt.toISOString()}] ${who}: ${message.content}`;
    })
    .join("\n");
};

const parseState = (contact: Contact): ConversationState => {
  if (!contact.flowData || typeof contact.flowData !== "object") {
    return {};
  }

  return contact.flowData as ConversationState;
};

const containsChinese = (input: string): boolean => /[\u4e00-\u9fff]/.test(input);

const isAffirmative = (input: string): boolean =>
  /^(yes|y|correct|looks good|good|ok|confirm|可以|是|对|没问题|正确)$/i.test(input.trim());

const isNegative = (input: string): boolean =>
  /^(no|n|wrong|not right|change|update|不|不是|不对|要改|修改)$/i.test(input.trim());

const hasRequiredBookingFields = (state: ConversationState): boolean => {
  return Boolean(state.userAlias && state.projectInquiry && state.address && state.timeWindow);
};

const buildDetailsConfirmationMessage = (state: ConversationState, chinese: boolean): string => {
  const lines = chinese
    ? [
        "我这边确认一下信息：",
        `称呼：${state.userAlias}`,
        `项目：${state.projectInquiry}`,
        `地址：${state.verifiedAddress ?? state.address}`,
        `上门时间：${state.timeWindow}`,
        "这些都对吗？"
      ]
    : [
        "Quick confirmation:",
        `Name: ${state.userAlias}`,
        `Project: ${state.projectInquiry}`,
        `Address: ${state.verifiedAddress ?? state.address}`,
        `Inspection window: ${state.timeWindow}`,
        "Is this correct?"
      ];

  return lines.join("\n");
};

const pickPortfolio = (projectInquiry?: string): { type: string; link: string } | null => {
  if (!projectInquiry) {
    return null;
  }

  const found = PORTFOLIO_CATALOG.find((item) => item.keywords.test(projectInquiry));
  if (!found) {
    return null;
  }

  return { type: found.type, link: found.link };
};

const mergeState = (base: ConversationState, updates: Partial<ConversationState>): ConversationState => {
  const merged: ConversationState = { ...base };

  const keys = Object.keys(updates) as Array<keyof ConversationState>;
  for (const key of keys) {
    const value = updates[key];
    if (value !== undefined && value !== null && value !== "") {
      merged[key] = value as never;
    }
  }

  return merged;
};

const maybeGeocode = async (state: ConversationState): Promise<ConversationState> => {
  if (!state.address) {
    return state;
  }

  if (state.verifiedAddress && state.city) {
    return state;
  }

  const geocoded = await geocodeAddress(state.address);
  if (!geocoded) {
    return state;
  }

  return {
    ...state,
    verifiedAddress: geocoded.formattedAddress,
    city: geocoded.city
  };
};

const ensureBookedAppointment = async (
  contactId: string,
  state: ConversationState,
  channel: ChatChannel
): Promise<{ ok: true; normalizedSlot: string } | { ok: false; suggestions: string[] }> => {
  if (!state.userAlias || !state.projectInquiry || !state.address || !state.timeWindow || !state.timeConfirmed) {
    return { ok: false, suggestions: [] };
  }

  const normalizedSlot = normalizeWindowKey(state.timeWindow);
  if (!normalizedSlot) {
    return { ok: false, suggestions: await getNextAvailableSlots(3, state.verifiedAddress ?? state.address) };
  }

  const existingQuote = await prisma.quoteRequest.findFirst({
    where: {
      contactId,
      address: state.address,
      preferredDate: normalizedSlot
    }
  });

  const createdQuote = !existingQuote;
  const quoteRequest =
    existingQuote ??
    (await prisma.quoteRequest.create({
      data: {
        contactId,
        fullName: state.userAlias,
        serviceType: state.projectInquiry,
        propertySize: "Not provided",
        address: state.address,
        preferredDate: normalizedSlot,
        notes: state.portfolioLink ?? null
      }
    }));

  const existingAppointment = await prisma.appointment.findFirst({
    where: { quoteRequestId: quoteRequest.id }
  });

  if (existingAppointment) {
    return { ok: true, normalizedSlot };
  }

  const created = await createAppointment({
    contactId,
    fullName: state.userAlias,
    projectInquiry: state.projectInquiry,
    channel,
    address: state.address,
    verifiedAddress: state.verifiedAddress ?? null,
    city: state.city ?? null,
    slot: normalizedSlot,
    notes: state.portfolioLink ?? null,
    quoteRequestId: quoteRequest.id
  });

  if (!created.ok) {
    if (createdQuote) {
      await prisma.quoteRequest.delete({
        where: { id: quoteRequest.id }
      });
    }
    return { ok: false, suggestions: created.suggestions };
  }

  if (quoteRequest.preferredDate !== created.normalizedSlot) {
    await prisma.quoteRequest.update({
      where: { id: quoteRequest.id },
      data: { preferredDate: created.normalizedSlot }
    });
  }

  return { ok: true, normalizedSlot: created.normalizedSlot };
};

const maybeUpsertSheet = async (
  contact: Contact,
  state: ConversationState,
  channel: ChatChannel
): Promise<void> => {
  if (!state.userAlias || !state.projectInquiry || !state.address || !state.timeWindow || !state.timeConfirmed) {
    return;
  }

  await upsertProjectLead({
    user_id: contact.id,
    contact_phone: contact.whatsappId,
    user_alias: state.userAlias,
    project_inquiry: state.projectInquiry,
    project_address: state.address,
    verified_address: state.verifiedAddress ?? state.address,
    city: state.city ?? "",
    appointment_window: state.timeWindow,
    channel,
    notes: state.portfolioLink ? `portfolio:${state.portfolioLink}` : ""
  });
};

export const handleIncomingText = async (params: {
  channelUserId: string;
  text: string;
  pushName?: string;
  channel: ChatChannel;
}): Promise<string[]> => {
  const trimmedText = params.text.trim();
  if (!trimmedText) {
    return [];
  }

  const contact = await ensureContact(params.channelUserId, params.pushName);
  await saveMessage(contact.id, "USER", trimmedText);

  const history = await buildHistoryTranscript(contact.id);
  let state = parseState(contact);
  const chinese = containsChinese(trimmedText);

  if (state.detailsConfirmationPending) {
    if (isAffirmative(trimmedText)) {
      state.detailsConfirmationPending = false;
      state.detailsConfirmed = true;

      await prisma.contact.update({
        where: { id: contact.id },
        data: { flowState: "LLM", flowData: state }
      });

      const reply = chinese ? "好的，已确认。我们会按这个安排。" : "Great, confirmed. We will proceed with this plan.";
      await saveMessage(contact.id, "ASSISTANT", reply);
      return [reply];
    }

    if (isNegative(trimmedText)) {
      state.detailsConfirmationPending = false;
      state.detailsConfirmed = false;
      state.timeConfirmed = false;

      await prisma.contact.update({
        where: { id: contact.id },
        data: { flowState: "LLM", flowData: state }
      });

      const reply = chinese
        ? "明白。先告诉我您想改哪一项。"
        : "Understood. Tell me which item you want to update first.";
      await saveMessage(contact.id, "ASSISTANT", reply);
      return [reply];
    }

    const reply = chinese ? "这些信息都对吗？" : "Could you confirm if these details are correct?";
    await saveMessage(contact.id, "ASSISTANT", reply);
    return [reply];
  }

  // Carry name from profile as weak fallback alias.
  if (!state.userAlias && params.pushName) {
    state.userAlias = params.pushName;
  }

  const suggestedSlots = await getNextAvailableSlots(3, state.verifiedAddress ?? state.address);
  const suggestedTimeWindow = state.timeWindow ?? suggestedSlots[0];
  const nextTimeWindow = suggestedSlots.find((slot) => slot !== suggestedTimeWindow);

  const portfolioSeed = pickPortfolio(state.projectInquiry);
  if (portfolioSeed && !state.portfolioLink) {
    state.portfolioLink = portfolioSeed.link;
    state.projectType = portfolioSeed.type;
  }

  const turn = await runConversationTurn({
    history,
    latestUserMessage: trimmedText,
    state,
    suggestedTimeWindow,
    nextTimeWindow,
    portfolioCatalog: PORTFOLIO_CATALOG.map((item) => ({ type: item.type, link: item.link }))
  });

  state = mergeState(state, turn.updates);

  if (state.projectInquiry && (!state.portfolioLink || !state.projectType)) {
    const picked = pickPortfolio(state.projectInquiry);
    if (picked) {
      state.projectType = picked.type;
      state.portfolioLink = picked.link;
    }
  }

  state = await maybeGeocode(state);

  if (hasRequiredBookingFields(state) && state.timeConfirmed) {
    const booking = await ensureBookedAppointment(contact.id, state, params.channel);
    if (!booking.ok) {
      state.timeConfirmed = false;
      state.detailsConfirmationPending = false;
      state.detailsConfirmed = false;

      const fallbackReply = chinese
        ? `这个时间现在不能预约。请从下面时间里选一个：\n${booking.suggestions.join("\n")}`
        : `That time is not available. Please choose one of these windows:\n${booking.suggestions.join("\n")}`;
      await prisma.contact.update({
        where: { id: contact.id },
        data: { flowState: "LLM", flowData: state }
      });
      await saveMessage(contact.id, "ASSISTANT", fallbackReply);
      return [fallbackReply];
    }

    state.timeWindow = booking.normalizedSlot;
    await maybeUpsertSheet(contact, state, params.channel);

    if (!state.detailsConfirmed && !state.detailsConfirmationPending) {
      state.detailsConfirmationPending = true;
    }
  }

  await prisma.contact.update({
    where: { id: contact.id },
    data: {
      flowState: "LLM",
      flowData: state
    }
  });

  let reply = turn.reply || "Could you share one more detail so I can schedule this for you?";
  if (state.detailsConfirmationPending) {
    reply = buildDetailsConfirmationMessage(state, chinese);
  }

  await saveMessage(contact.id, "ASSISTANT", reply);

  return [reply];
};
