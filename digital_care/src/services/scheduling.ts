import { prisma } from "../lib/prisma";
import { readSheetSchedulingRows } from "./googleSheets";
import { geocodeAddress, haversineKm } from "./maps";

const WINDOW_CAPACITY = 6;
const SEARCH_DAYS = 14;
const NEAR_KM = 20;
const FAR_KM = 45;

type WindowPeriod = "morning" | "afternoon";

type Booking = {
  windowKey: string;
  address?: string;
};

const two = (n: number): string => String(n).padStart(2, "0");

const toDateKey = (date: Date): string => {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};

const dateFromDateKey = (dateKey: string): Date => {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const windowKey = (date: Date, period: WindowPeriod): string => {
  return `${toDateKey(date)} ${period}`;
};

const parseWindowKey = (value: string): string | null => {
  const v = value.trim().toLowerCase();

  const broad = v.match(/^(\d{4}-\d{2}-\d{2})\s+(morning|afternoon)$/i);
  if (broad) {
    return `${broad[1]} ${broad[2].toLowerCase()}`;
  }

  const old = v.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):00-(\d{1,2}):00$/);
  if (!old) {
    return null;
  }

  const start = Number(old[2]);
  const period: WindowPeriod = start < 12 ? "morning" : "afternoon";
  return `${old[1]} ${period}`;
};

const buildCandidateWindows = (from: Date): string[] => {
  const windows: string[] = [];

  for (let i = 0; i < SEARCH_DAYS; i += 1) {
    const day = new Date(from);
    day.setDate(from.getDate() + i);

    const weekday = day.getDay();
    if (weekday === 5) {
      windows.push(windowKey(day, "afternoon"));
      continue;
    }

    if (weekday === 6 || weekday === 0) {
      windows.push(windowKey(day, "morning"));
      windows.push(windowKey(day, "afternoon"));
    }
  }

  return windows;
};

const collectBookings = async (): Promise<Booking[]> => {
  const bookings: Booking[] = [];

  const dbRows = await prisma.quoteRequest.findMany({
    select: { preferredDate: true, address: true }
  });

  for (const row of dbRows) {
    const parsed = parseWindowKey(row.preferredDate);
    if (!parsed) {
      continue;
    }

    bookings.push({ windowKey: parsed, address: row.address });
  }

  try {
    const sheetRows = await readSheetSchedulingRows();
    for (const row of sheetRows) {
      const parsed = parseWindowKey(row.appointment);
      if (!parsed) {
        continue;
      }

      bookings.push({ windowKey: parsed, address: row.address });
    }
  } catch {
    // Continue with DB bookings if sheet read fails.
  }

  return bookings;
};

const countByWindow = (bookings: Booking[]): Map<string, number> => {
  const counts = new Map<string, number>();

  for (const booking of bookings) {
    counts.set(booking.windowKey, (counts.get(booking.windowKey) ?? 0) + 1);
  }

  return counts;
};

const formatWindowLabel = (key: string, chinese: boolean): string => {
  const [datePart, period] = key.split(" ");
  const date = dateFromDateKey(datePart);

  const prettyDate = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  }).format(date);

  const label =
    period === "morning"
      ? chinese
        ? "上午（约 9:00-13:00）"
        : "morning (~9:00-13:00)"
      : chinese
        ? "下午（约 13:00-18:00）"
        : "afternoon (~13:00-18:00)";

  return `${prettyDate} ${label}`;
};

const relativeWindowLabel = (key: string, chinese: boolean): string => {
  const [datePart, period] = key.split(" ");
  const target = dateFromDateKey(datePart);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  const dayDiff = Math.round((target.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));

  const dayText = (() => {
    if (chinese) {
      if (dayDiff === 0) return "今天";
      if (dayDiff === 1) return "明天";
      const week = new Intl.DateTimeFormat("zh-CN", { weekday: "long" }).format(target);
      return dayDiff <= 7 ? `这周${week.replace("星期", "")}` : `下周${week.replace("星期", "")}`;
    }
    if (dayDiff === 0) return "today";
    if (dayDiff === 1) return "tomorrow";
    const week = new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(target);
    return dayDiff <= 7 ? `this ${week}` : `next ${week}`;
  })();

  const periodText = chinese
    ? period === "morning"
      ? "上午"
      : "下午"
    : period === "morning"
      ? "morning"
      : "afternoon";

  return `${dayText} ${periodText}`;
};

const classifyDistancePenalty = async (
  targetAddress: string | undefined,
  candidateWindow: string,
  bookings: Booking[]
): Promise<number> => {
  if (!targetAddress) {
    return 0;
  }

  const target = await geocodeAddress(targetAddress);
  if (!target) {
    return 0;
  }

  const sameWindow = bookings.filter((b) => b.windowKey === candidateWindow && b.address);
  if (sameWindow.length === 0) {
    return 0;
  }

  let nearCount = 0;
  let farCount = 0;

  for (const booking of sameWindow) {
    const geo = await geocodeAddress(booking.address as string);
    if (!geo) {
      continue;
    }

    const distance = haversineKm(
      { lat: target.lat, lng: target.lng },
      { lat: geo.lat, lng: geo.lng }
    );

    if (distance <= NEAR_KM) {
      nearCount += 1;
    }

    if (distance >= FAR_KM) {
      farCount += 1;
    }
  }

  return farCount * 3 - nearCount * 2;
};

const isWithinSameWeek = (window: string, now: Date): boolean => {
  const [datePart] = window.split(" ");
  const d = dateFromDateKey(datePart);

  const start = new Date(now);
  const day = now.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  start.setDate(now.getDate() + diffToMonday);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(start.getDate() + 7);

  return d >= start && d < end;
};

export const getNextAvailableSlots = async (
  limit: number,
  targetAddress?: string
): Promise<string[]> => {
  const now = new Date();
  const candidates = buildCandidateWindows(now);
  const bookings = await collectBookings();
  const counts = countByWindow(bookings);

  const available = candidates.filter((window) => (counts.get(window) ?? 0) < WINDOW_CAPACITY);

  const scored = await Promise.all(
    available.map(async (window) => {
      const load = counts.get(window) ?? 0;
      const distancePenalty = await classifyDistancePenalty(targetAddress, window, bookings);
      const weekPenalty = isWithinSameWeek(window, now) ? 0 : 2;
      const score = load + distancePenalty + weekPenalty;
      return { window, score };
    })
  );

  return scored
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((item) => item.window);
};

export const isSlotAvailable = async (slot: string): Promise<boolean> => {
  const normalized = parseWindowKey(slot);
  if (!normalized) {
    return false;
  }

  const bookings = await collectBookings();
  const counts = countByWindow(bookings);
  return (counts.get(normalized) ?? 0) < WINDOW_CAPACITY;
};

export const resolveRequestedSlot = (input: string, suggestions: string[]): string | null => {
  const trimmed = input.trim();
  const asNumber = Number(trimmed);

  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= suggestions.length) {
    return suggestions[asNumber - 1] ?? null;
  }

  const parsed = parseWindowKey(trimmed);
  if (!parsed) {
    return null;
  }

  return parsed;
};

export const formatSlotOptions = (slots: string[], chinese: boolean): string => {
  if (slots.length === 0) {
    return chinese
      ? "目前没有合适时段。请告诉我您方便的大概时间，我们人工协调。"
      : "No suitable window is open right now. Share your preferred general time and we can coordinate manually.";
  }

  const lines = slots.map((slot, index) => `${index + 1}) ${formatWindowLabel(slot, chinese)} (${slot})`);

  if (chinese) {
    return [`可选时段：`, ...lines, "回复编号或完整时段。"].join("\n");
  }

  return ["Available windows:", ...lines, "Reply with the number or full window."].join("\n");
};

export const formatSingleWindowQuestion = (slot: string, chinese: boolean): string => {
  const relative = relativeWindowLabel(slot, chinese);
  const exact = formatWindowLabel(slot, chinese);

  if (chinese) {
    return `这个时间可以吗：${relative}？（${exact}）`;
  }

  return `Would this work for inspection: ${relative}? (${exact})`;
};

export const isAffirmativeMessage = (input: string): boolean => {
  return /^(yes|y|ok|works|good|sure|confirm|可以|行|好|好的|确认|没问题)$/i.test(input.trim());
};

export const isNegativeMessage = (input: string): boolean => {
  return /^(no|n|not|can't|cannot|doesn't work|not good|换一个|不行|不方便|不可以|改时间|改期)$/i.test(
    input.trim()
  );
};

export const isBusyMessage = (input: string): boolean => {
  return /(busy|not free|cannot|can't|later|reschedule|没空|不方便|改期|晚点)/i.test(input);
};
