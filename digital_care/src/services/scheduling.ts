import { AppointmentPeriod, AppointmentStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { readSheetSchedulingRows } from "./googleSheets";
import { geocodeAddress, haversineKm } from "./maps";

const DEFAULT_SETTINGS_ID = "default";
const SEARCH_DAYS = 30;
const NEAR_KM = 20;
const FAR_KM = 45;

type WindowPeriod = "morning" | "afternoon";

type BookingWindowRule = {
  id: string;
  dayOfWeek: number;
  period: WindowPeriod;
  label: string | null;
  startHour: number;
  endHour: number;
  capacity: number;
  enabled: boolean;
};

export type BookingSettingsSnapshot = {
  id: string;
  timezone: string;
  minimumLeadDays: number;
  windows: BookingWindowRule[];
};

type Booking = {
  windowKey: string;
  address?: string | null;
};

export type BookingSettingsInput = {
  timezone: string;
  minimumLeadDays: number;
  windows: Array<{
    id?: string;
    dayOfWeek: number;
    period: WindowPeriod;
    label?: string | null;
    startHour: number;
    endHour: number;
    capacity: number;
    enabled: boolean;
  }>;
};

export type CreateAppointmentInput = {
  contactId?: string;
  fullName: string;
  projectInquiry: string;
  channel: string;
  address: string;
  verifiedAddress?: string | null;
  city?: string | null;
  slot: string;
  notes?: string | null;
  quoteRequestId?: string;
};

export type CreateAppointmentResult =
  | { ok: true; appointmentId: string; normalizedSlot: string }
  | { ok: false; reason: "invalid_slot" | "outside_policy" | "unavailable"; suggestions: string[] };

const DEFAULT_WINDOWS: Array<Omit<BookingWindowRule, "id">> = [
  {
    dayOfWeek: 5,
    period: "afternoon",
    label: "Friday afternoon",
    startHour: 13,
    endHour: 18,
    capacity: 6,
    enabled: true
  },
  {
    dayOfWeek: 6,
    period: "morning",
    label: "Saturday morning",
    startHour: 9,
    endHour: 13,
    capacity: 6,
    enabled: true
  },
  {
    dayOfWeek: 6,
    period: "afternoon",
    label: "Saturday afternoon",
    startHour: 13,
    endHour: 18,
    capacity: 6,
    enabled: true
  },
  {
    dayOfWeek: 0,
    period: "morning",
    label: "Sunday morning",
    startHour: 9,
    endHour: 13,
    capacity: 6,
    enabled: true
  },
  {
    dayOfWeek: 0,
    period: "afternoon",
    label: "Sunday afternoon",
    startHour: 13,
    endHour: 18,
    capacity: 6,
    enabled: true
  }
];

const two = (n: number): string => String(n).padStart(2, "0");

const toDateKey = (date: Date): string => {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};

const dateFromDateKey = (dateKey: string): Date => {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const addDays = (value: Date, days: number): Date => {
  const next = new Date(value);
  next.setDate(next.getDate() + days);
  return next;
};

const startOfDay = (value: Date): Date => {
  const next = new Date(value);
  next.setHours(0, 0, 0, 0);
  return next;
};

const toPeriodEnum = (period: WindowPeriod): AppointmentPeriod => {
  return period === "morning" ? AppointmentPeriod.MORNING : AppointmentPeriod.AFTERNOON;
};

const toPeriodString = (period: AppointmentPeriod | WindowPeriod): WindowPeriod => {
  return period === AppointmentPeriod.MORNING || period === "morning" ? "morning" : "afternoon";
};

const toWindowKey = (date: Date, period: WindowPeriod): string => {
  return `${toDateKey(date)} ${period}`;
};

export const normalizeWindowKey = (value: string): string | null => {
  const trimmed = value.trim().toLowerCase();
  const broad = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(morning|afternoon)$/i);
  if (broad) {
    return `${broad[1]} ${broad[2].toLowerCase()}`;
  }

  const legacy = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):00-(\d{1,2}):00$/);
  if (!legacy) {
    return null;
  }

  return `${legacy[1]} ${Number(legacy[2]) < 12 ? "morning" : "afternoon"}`;
};

const parseWindowKey = (value: string): { slotDate: Date; period: WindowPeriod } | null => {
  const normalized = normalizeWindowKey(value);
  if (!normalized) {
    return null;
  }

  const [datePart, period] = normalized.split(" ");
  return { slotDate: dateFromDateKey(datePart), period: period as WindowPeriod };
};

const serializeSettings = (settings: {
  id: string;
  timezone: string;
  minimumLeadDays: number;
  windows: Array<{
    id: string;
    dayOfWeek: number;
    period: AppointmentPeriod;
    label: string | null;
    startHour: number;
    endHour: number;
    capacity: number;
    enabled: boolean;
  }>;
}): BookingSettingsSnapshot => {
  return {
    id: settings.id,
    timezone: settings.timezone,
    minimumLeadDays: settings.minimumLeadDays,
    windows: settings.windows
      .map((window) => ({
        id: window.id,
        dayOfWeek: window.dayOfWeek,
        period: toPeriodString(window.period),
        label: window.label,
        startHour: window.startHour,
        endHour: window.endHour,
        capacity: window.capacity,
        enabled: window.enabled
      }))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startHour - b.startHour)
  };
};

const createDefaultWindows = async (tx: Prisma.TransactionClient): Promise<void> => {
  const existing = await tx.bookingWindow.findMany({
    where: { settingsId: DEFAULT_SETTINGS_ID },
    select: { dayOfWeek: true, period: true }
  });

  const existingKeys = new Set(existing.map((window) => `${window.dayOfWeek}:${window.period}`));
  const missing = DEFAULT_WINDOWS.filter(
    (window) => !existingKeys.has(`${window.dayOfWeek}:${toPeriodEnum(window.period)}`)
  );

  if (missing.length === 0) {
    return;
  }

  await tx.bookingWindow.createMany({
    data: missing.map((window) => ({
      settingsId: DEFAULT_SETTINGS_ID,
      dayOfWeek: window.dayOfWeek,
      period: toPeriodEnum(window.period),
      label: window.label,
      startHour: window.startHour,
      endHour: window.endHour,
      capacity: window.capacity,
      enabled: window.enabled
    }))
  });
};

export const getBookingSettings = async (): Promise<BookingSettingsSnapshot> => {
  const settings = await prisma.$transaction(async (tx) => {
    await tx.bookingSettings.upsert({
      where: { id: DEFAULT_SETTINGS_ID },
      create: { id: DEFAULT_SETTINGS_ID },
      update: {}
    });
    await createDefaultWindows(tx);

    return tx.bookingSettings.findUniqueOrThrow({
      where: { id: DEFAULT_SETTINGS_ID },
      include: { windows: true }
    });
  });

  return serializeSettings(settings);
};

export const updateBookingSettings = async (
  input: BookingSettingsInput
): Promise<BookingSettingsSnapshot> => {
  const sanitizedWindows = input.windows.map((window) => ({
    ...window,
    label: window.label ?? null,
    startHour: Math.max(0, Math.min(23, window.startHour)),
    endHour: Math.max(1, Math.min(23, window.endHour)),
    capacity: Math.max(1, window.capacity)
  }));

  const settings = await prisma.$transaction(async (tx) => {
    await tx.bookingSettings.upsert({
      where: { id: DEFAULT_SETTINGS_ID },
      create: {
        id: DEFAULT_SETTINGS_ID,
        timezone: input.timezone,
        minimumLeadDays: Math.max(3, input.minimumLeadDays)
      },
      update: {
        timezone: input.timezone,
        minimumLeadDays: Math.max(3, input.minimumLeadDays)
      }
    });

    const existingIds = sanitizedWindows.map((window) => window.id).filter(Boolean) as string[];
    await tx.bookingWindow.deleteMany({
      where: {
        settingsId: DEFAULT_SETTINGS_ID,
        ...(existingIds.length > 0 ? { id: { notIn: existingIds } } : {})
      }
    });

    for (const window of sanitizedWindows) {
      if (window.id) {
        await tx.bookingWindow.update({
          where: { id: window.id },
          data: {
            dayOfWeek: window.dayOfWeek,
            period: toPeriodEnum(window.period),
            label: window.label,
            startHour: window.startHour,
            endHour: window.endHour,
            capacity: window.capacity,
            enabled: window.enabled
          }
        });
        continue;
      }

      await tx.bookingWindow.create({
        data: {
          settingsId: DEFAULT_SETTINGS_ID,
          dayOfWeek: window.dayOfWeek,
          period: toPeriodEnum(window.period),
          label: window.label,
          startHour: window.startHour,
          endHour: window.endHour,
          capacity: window.capacity,
          enabled: window.enabled
        }
      });
    }

    return tx.bookingSettings.findUniqueOrThrow({
      where: { id: DEFAULT_SETTINGS_ID },
      include: { windows: true }
    });
  });

  return serializeSettings(settings);
};

const getWindowRule = (
  settings: BookingSettingsSnapshot,
  slotDate: Date,
  period: WindowPeriod
): BookingWindowRule | null => {
  return (
    settings.windows.find(
      (window) => window.enabled && window.dayOfWeek === slotDate.getDay() && window.period === period
    ) ?? null
  );
};

const buildCandidateWindows = (settings: BookingSettingsSnapshot, from: Date): string[] => {
  const start = addDays(startOfDay(from), settings.minimumLeadDays);
  const windows: string[] = [];

  for (let i = 0; i < SEARCH_DAYS; i += 1) {
    const day = addDays(start, i);
    const dayWindows = settings.windows
      .filter((window) => window.enabled && window.dayOfWeek === day.getDay())
      .sort((a, b) => a.startHour - b.startHour);

    for (const window of dayWindows) {
      windows.push(toWindowKey(day, window.period));
    }
  }

  return windows;
};

const collectBookings = async (from: Date): Promise<Booking[]> => {
  const bookings: Booking[] = [];
  const minDate = startOfDay(from);

  const appointments = await prisma.appointment.findMany({
    where: {
      slotDate: { gte: minDate },
      status: { in: [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED] }
    },
    select: { slotDate: true, period: true, address: true, verifiedAddress: true }
  });

  for (const appointment of appointments) {
    bookings.push({
      windowKey: toWindowKey(appointment.slotDate, toPeriodString(appointment.period)),
      address: appointment.verifiedAddress ?? appointment.address
    });
  }

  const legacyQuotes = await prisma.quoteRequest.findMany({
    where: { createdAt: { gte: addDays(minDate, -120) } },
    select: { preferredDate: true, address: true }
  });

  for (const row of legacyQuotes) {
    const parsed = normalizeWindowKey(row.preferredDate);
    if (parsed) {
      bookings.push({ windowKey: parsed, address: row.address });
    }
  }

  try {
    const sheetRows = await readSheetSchedulingRows();
    for (const row of sheetRows) {
      const parsed = normalizeWindowKey(row.appointment);
      if (parsed) {
        bookings.push({ windowKey: parsed, address: row.address });
      }
    }
  } catch {
    // Continue if Google Sheets is unavailable.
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

  const sameWindow = bookings.filter((booking) => booking.windowKey === candidateWindow && booking.address);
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
  const slotDate = dateFromDateKey(datePart);

  const start = startOfDay(now);
  const day = start.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diffToMonday);

  const end = addDays(start, 7);
  return slotDate >= start && slotDate < end;
};

const countExistingForSlot = async (
  tx: Prisma.TransactionClient,
  slotDate: Date,
  period: WindowPeriod
): Promise<number> => {
  return tx.appointment.count({
    where: {
      slotDate,
      period: toPeriodEnum(period),
      status: { in: [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED] }
    }
  });
};

const buildWindowTimes = (
  slotDate: Date,
  rule: BookingWindowRule
): { windowStart: Date; windowEnd: Date } => {
  const windowStart = new Date(slotDate);
  windowStart.setHours(rule.startHour, 0, 0, 0);

  const windowEnd = new Date(slotDate);
  windowEnd.setHours(rule.endHour, 0, 0, 0);

  return { windowStart, windowEnd };
};

export const formatWindowLabel = (key: string, chinese: boolean): string => {
  const parsed = parseWindowKey(key);
  if (!parsed) {
    return key;
  }

  const prettyDate = new Intl.DateTimeFormat(chinese ? "zh-CN" : "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  }).format(parsed.slotDate);

  const periodText = chinese
    ? parsed.period === "morning"
      ? "上午（约 9:00-13:00）"
      : "下午（约 13:00-18:00）"
    : parsed.period === "morning"
      ? "morning (~9:00-13:00)"
      : "afternoon (~13:00-18:00)";

  return `${prettyDate} ${periodText}`;
};

export const getNextAvailableSlots = async (
  limit: number,
  targetAddress?: string
): Promise<string[]> => {
  const settings = await getBookingSettings();
  const now = new Date();
  const candidates = buildCandidateWindows(settings, now);
  const bookings = await collectBookings(addDays(now, -1));
  const counts = countByWindow(bookings);

  const available = candidates.filter((window) => {
    const parsed = parseWindowKey(window);
    if (!parsed) {
      return false;
    }

    const rule = getWindowRule(settings, parsed.slotDate, parsed.period);
    if (!rule) {
      return false;
    }

    return (counts.get(window) ?? 0) < rule.capacity;
  });

  const scored = await Promise.all(
    available.map(async (window) => {
      const parsed = parseWindowKey(window);
      const rule = parsed ? getWindowRule(settings, parsed.slotDate, parsed.period) : null;
      const load = counts.get(window) ?? 0;
      const distancePenalty = await classifyDistancePenalty(targetAddress, window, bookings);
      const weekPenalty = isWithinSameWeek(window, now) ? 0 : 2;
      const capacityPenalty = rule ? load / Math.max(rule.capacity, 1) : load;
      return { window, score: capacityPenalty + distancePenalty + weekPenalty };
    })
  );

  return scored
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((item) => item.window);
};

export const isSlotAvailable = async (slot: string): Promise<boolean> => {
  const parsed = parseWindowKey(slot);
  if (!parsed) {
    return false;
  }

  const settings = await getBookingSettings();
  const earliest = addDays(startOfDay(new Date()), settings.minimumLeadDays);
  if (parsed.slotDate < earliest) {
    return false;
  }

  const rule = getWindowRule(settings, parsed.slotDate, parsed.period);
  if (!rule) {
    return false;
  }

  const bookings = await collectBookings(addDays(parsed.slotDate, -1));
  const counts = countByWindow(bookings);
  return (counts.get(toWindowKey(parsed.slotDate, parsed.period)) ?? 0) < rule.capacity;
};

export const createAppointment = async (
  input: CreateAppointmentInput
): Promise<CreateAppointmentResult> => {
  const parsed = parseWindowKey(input.slot);
  if (!parsed) {
    return { ok: false, reason: "invalid_slot", suggestions: await getNextAvailableSlots(3, input.verifiedAddress ?? input.address) };
  }

  const settings = await getBookingSettings();
  const earliest = addDays(startOfDay(new Date()), settings.minimumLeadDays);
  if (parsed.slotDate < earliest) {
    return { ok: false, reason: "outside_policy", suggestions: await getNextAvailableSlots(3, input.verifiedAddress ?? input.address) };
  }

  const rule = getWindowRule(settings, parsed.slotDate, parsed.period);
  if (!rule) {
    return { ok: false, reason: "invalid_slot", suggestions: await getNextAvailableSlots(3, input.verifiedAddress ?? input.address) };
  }

  const slotKey = toWindowKey(parsed.slotDate, parsed.period);

  try {
    const appointment = await prisma.$transaction(
      async (tx) => {
        const existingCount = await countExistingForSlot(tx, parsed.slotDate, parsed.period);
        if (existingCount >= rule.capacity) {
          return null;
        }

        const { windowStart, windowEnd } = buildWindowTimes(parsed.slotDate, rule);
        return tx.appointment.create({
          data: {
            contactId: input.contactId,
            fullName: input.fullName,
            projectInquiry: input.projectInquiry,
            channel: input.channel,
            address: input.address,
            verifiedAddress: input.verifiedAddress ?? null,
            city: input.city ?? null,
            slotDate: parsed.slotDate,
            period: toPeriodEnum(parsed.period),
            windowStart,
            windowEnd,
            notes: input.notes ?? null,
            quoteRequestId: input.quoteRequestId
          }
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    if (!appointment) {
      return {
        ok: false,
        reason: "unavailable",
        suggestions: await getNextAvailableSlots(3, input.verifiedAddress ?? input.address)
      };
    }

    return { ok: true, appointmentId: appointment.id, normalizedSlot: slotKey };
  } catch {
    return {
      ok: false,
      reason: "unavailable",
      suggestions: await getNextAvailableSlots(3, input.verifiedAddress ?? input.address)
    };
  }
};
