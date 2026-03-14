import { Contact } from "@prisma/client";
import { env } from "../config";

export type QuoteFlowState =
  | "QUOTE_NAME"
  | "QUOTE_PROJECT"
  | "QUOTE_SERVICE"
  | "QUOTE_SIZE"
  | "QUOTE_ADDRESS"
  | "QUOTE_ADDRESS_CONFIRM"
  | "QUOTE_DATE"
  | "QUOTE_NOTES";

export type QuoteFlowData = {
  fullName?: string;
  serviceType?: string;
  propertySize?: string;
  address?: string;
  city?: string;
  verifiedAddress?: string;
  addressLat?: number;
  addressLng?: number;
  preferredDate?: string;
  notes?: string;
  slotSuggestions?: string[];
  proposedSlot?: string;
};

export type DeterministicResult = {
  handled: boolean;
  nextState?: QuoteFlowState | null;
  nextData?: QuoteFlowData;
  replies: string[];
  shouldCreateQuote?: boolean;
};

const MENU = `I can help with:\n1) portfolio\n2) schedule quote\n3) landscaping or construction questions`;
const MENU_ZH = `我可以帮您：\n1) 查看案例（portfolio）\n2) 预约报价（schedule quote）\n3) 咨询园林或施工问题`;

const normalize = (input: string): string => input.trim().toLowerCase();
const containsChinese = (input: string): boolean => /[\u4e00-\u9fff]/.test(input);
const isAffirmative = (text: string): boolean =>
  ["yes", "y", "correct", "ok", "sure", "right", "确认", "是", "对", "没错"].includes(text);
const isNegative = (text: string): boolean =>
  ["no", "n", "not", "wrong", "nope", "不", "不是", "不对", "错了"].includes(text);
const looksLikeAddressText = (input: string): boolean =>
  /(\d+.+(st|street|rd|road|ave|avenue|dr|drive|blvd|lane|ln|ct|court))|,|#|apt|suite|号|街|路|大道|巷|弄/i.test(
    input.trim()
  );

const looksLikeProjectIntent = (text: string): boolean => {
  return /(need|want|quote|estimate|inspection|install|repair|patio|lawn|irrigation|retaining wall|driveway|fence|landscap|construct|想做|需要|报价|上门|庭院|草坪|灌溉|挡土墙|围栏|施工)/i.test(
    text
  );
};

export const parseFlowData = (contact: Contact): QuoteFlowData => {
  if (!contact.flowData || typeof contact.flowData !== "object") {
    return {};
  }
  return contact.flowData as QuoteFlowData;
};

export const handleDeterministicFlow = (
  contact: Contact,
  incomingText: string
): DeterministicResult => {
  const text = normalize(incomingText);
  const isChinese = containsChinese(incomingText);
  const currentState = (contact.flowState ?? null) as QuoteFlowState | null;
  const data = parseFlowData(contact);

  if (["menu", "help", "start", "菜单", "帮助", "开始"].includes(text)) {
    return { handled: true, replies: [isChinese ? MENU_ZH : MENU], nextState: null, nextData: {} };
  }

  if (text.includes("portfolio") || text.includes("案例") || text.includes("作品")) {
    return {
      handled: true,
      replies: isChinese
        ? [`案例链接：${env.PORTFOLIO_URL}`]
        : [`Portfolio: ${env.PORTFOLIO_URL}`],
      nextState: null,
      nextData: {}
    };
  }

  if (
    text === "schedule quote" ||
    text === "book quote" ||
    text === "quote" ||
    text === "预约报价" ||
    text === "报价" ||
    text === "预约"
  ) {
    return {
      handled: true,
      replies: [
        isChinese
          ? "麻烦先发一下项目地址。"
          : "Could you share the project address first?"
      ],
      nextState: "QUOTE_ADDRESS",
      nextData: {}
    };
  }

  if (!currentState && looksLikeProjectIntent(incomingText)) {
    return {
      handled: true,
      replies: [
        isChinese ? "收到，麻烦先发一下项目地址。" : "Got it, please share the project address first."
      ],
      nextState: "QUOTE_ADDRESS",
      nextData: { serviceType: incomingText.trim() }
    };
  }

  if (!currentState) {
    return { handled: false, replies: [] };
  }

  if (text === "cancel" || text === "取消") {
    return {
      handled: true,
      replies: [isChinese ? "已取消。" : "Canceled."],
      nextState: null,
      nextData: {}
    };
  }

  switch (currentState) {
    case "QUOTE_ADDRESS":
      return {
        handled: true,
        nextState: "QUOTE_ADDRESS_CONFIRM",
        nextData: { ...data, address: incomingText.trim() },
        replies: [isChinese ? "收到，我先核对一下地址。" : "Thanks, let me quickly verify the address."]
      };

    case "QUOTE_ADDRESS_CONFIRM": {
      if (isAffirmative(text)) {
        return {
          handled: true,
          nextState: "QUOTE_NAME",
          nextData: { ...data },
          replies: [isChinese ? "好的，怎么称呼您？" : "Great. What should we call you?"]
        };
      }

      if (isNegative(text)) {
        return {
          handled: true,
          nextState: "QUOTE_ADDRESS_CONFIRM",
          nextData: { ...data },
          replies: [isChinese ? "明白，请发一下正确地址。" : "Got it. Please send the correct address."]
        };
      }

      if (!looksLikeAddressText(incomingText)) {
        return {
          handled: true,
          nextState: "QUOTE_ADDRESS_CONFIRM",
          nextData: { ...data },
          replies: [isChinese ? "收到。这个地址正确吗？" : "Thanks. Is this address correct?"]
        };
      }

      return {
        handled: true,
        nextState: "QUOTE_ADDRESS_CONFIRM",
        nextData: { ...data, address: incomingText.trim() },
        replies: [
          isChinese
            ? "好的，地址更新了，我再核对一次。"
            : "Perfect, updated. I’ll verify this one."
        ]
      };
    }

    case "QUOTE_NAME":
      return {
        handled: true,
        nextState: "QUOTE_PROJECT",
        nextData: { ...data, fullName: incomingText.trim() },
        replies: [
          isChinese
            ? "好的，请简单说一下您这次要做的项目。"
            : "Thanks. Could you briefly describe the project?"
        ]
      };

    case "QUOTE_PROJECT":
      return {
        handled: true,
        nextState: "QUOTE_DATE",
        nextData: { ...data, serviceType: incomingText.trim() },
        replies: [isChinese ? "好的，我来给您一个上门时间建议。" : "Great. I will suggest an inspection window."]
      };

    case "QUOTE_DATE":
      return {
        handled: true,
        nextState: null,
        nextData: { ...data, preferredDate: incomingText.trim() },
        shouldCreateQuote: true,
        replies: [isChinese ? "已记录这个上门时间。" : "Noted. I have recorded that inspection window."]
      };

    // Legacy states from older runs; route back to concise flow.
    case "QUOTE_SERVICE":
    case "QUOTE_SIZE":
    case "QUOTE_NOTES":
      return {
        handled: true,
        nextState: "QUOTE_PROJECT",
        nextData: { ...data },
        replies: [
          isChinese
            ? "为了简化流程，请简单说一下您要做的项目。"
            : "To keep this simple, briefly describe your project."
        ]
      };

    default:
      return { handled: false, replies: [] };
  }
};
