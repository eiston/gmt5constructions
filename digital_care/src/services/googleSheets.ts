import { google } from "googleapis";
import { env } from "../config";

export const PROJECT_SHEET_COLUMNS = [
  "user_id",
  "contact_phone",
  "user_alias",
  "project_inquiry",
  "project_address",
  "verified_address",
  "city",
  "appointment_window",
  "channel",
  "status",
  "created_at",
  "updated_at",
  "last_message_at",
  "notes"
] as const;

const REQUIRED_COLUMNS: Array<(typeof PROJECT_SHEET_COLUMNS)[number]> = [
  "user_id",
  "user_alias",
  "project_inquiry",
  "project_address",
  "appointment_window"
];

export type ProjectLeadInput = {
  user_id: string;
  contact_phone: string;
  user_alias: string;
  project_inquiry: string;
  project_address: string;
  verified_address?: string;
  city?: string;
  appointment_window: string;
  channel: string;
  status?: string;
  created_at?: string;
  updated_at?: string;
  last_message_at?: string;
  notes?: string;
};

type SheetRecord = {
  rowNumber: number;
  valuesByHeader: Record<string, string>;
};

const isSheetsEnabled = (): boolean => {
  return env.GOOGLE_SHEETS_ENABLED === "true";
};

const hasSheetsConfig = (): boolean => {
  return Boolean(
    env.GOOGLE_SHEETS_SPREADSHEET_ID &&
      env.GOOGLE_SHEETS_TAB_NAME &&
      env.GOOGLE_SHEETS_CLIENT_EMAIL &&
      env.GOOGLE_SHEETS_PRIVATE_KEY
  );
};

const normalizeHeader = (value: string): string => {
  return value.trim().toLowerCase().replace(/\s+/g, "_");
};

const quotedTab = (): string => {
  const tab = env.GOOGLE_SHEETS_TAB_NAME as string;
  const escaped = tab.replace(/'/g, "''");
  return `'${escaped}'`;
};

const columnLetter = (index1Based: number): string => {
  let n = index1Based;
  let out = "";

  while (n > 0) {
    const remainder = (n - 1) % 26;
    out = String.fromCharCode(65 + remainder) + out;
    n = Math.floor((n - 1) / 26);
  }

  return out;
};

const getSheetsClient = async () => {
  const rawKey = env.GOOGLE_SHEETS_PRIVATE_KEY as string;
  const privateKey = rawKey.replace(/\\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r/g, "").trim();

  const auth = new google.auth.JWT({
    email: env.GOOGLE_SHEETS_CLIENT_EMAIL,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  });

  await auth.authorize();

  return google.sheets({ version: "v4", auth });
};

const getHeaders = async (): Promise<string[]> => {
  const sheets = await getSheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: env.GOOGLE_SHEETS_SPREADSHEET_ID,
    range: `${quotedTab()}!1:1`
  });

  const raw = response.data.values?.[0] ?? [];
  return raw.map((h) => normalizeHeader(String(h ?? ""))).filter(Boolean);
};

const assertRequiredHeaders = (headers: string[]): void => {
  const missing = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length > 0) {
    throw new Error(
      `Missing required sheet columns in '${env.GOOGLE_SHEETS_TAB_NAME}': ${missing.join(", ")}`
    );
  }
};

const rowToHeaderMap = (headers: string[], row: string[]): Record<string, string> => {
  const out: Record<string, string> = {};
  headers.forEach((header, idx) => {
    out[header] = String(row[idx] ?? "").trim();
  });
  return out;
};

const readRecords = async (headers: string[]): Promise<SheetRecord[]> => {
  const sheets = await getSheetsClient();
  const endCol = columnLetter(headers.length);

  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: env.GOOGLE_SHEETS_SPREADSHEET_ID,
    range: `${quotedTab()}!A2:${endCol}`
  });

  const rows = response.data.values ?? [];
  return rows.map((row, idx) => ({
    rowNumber: idx + 2,
    valuesByHeader: rowToHeaderMap(headers, row.map((v) => String(v ?? "")))
  }));
};

const toRowByHeaders = (
  headers: string[],
  existing: Record<string, string> | null,
  payload: Partial<Record<(typeof PROJECT_SHEET_COLUMNS)[number], string>>
): string[] => {
  const merged: Record<string, string> = { ...(existing ?? {}) };
  for (const [key, value] of Object.entries(payload)) {
    if (typeof value === "string") {
      merged[key] = value;
    }
  }
  return headers.map((header) => merged[header] ?? "");
};

export const upsertProjectLead = async (input: ProjectLeadInput): Promise<void> => {
  if (!isSheetsEnabled() || !hasSheetsConfig()) {
    return;
  }

  if (!input.user_id || !input.user_alias || !input.project_inquiry || !input.project_address || !input.appointment_window) {
    return;
  }

  const headers = await getHeaders();
  assertRequiredHeaders(headers);

  const nowIso = new Date().toISOString();
  const payload: Partial<Record<(typeof PROJECT_SHEET_COLUMNS)[number], string>> = {
    user_id: input.user_id,
    contact_phone: input.contact_phone,
    user_alias: input.user_alias,
    project_inquiry: input.project_inquiry,
    project_address: input.project_address,
    verified_address: input.verified_address ?? "",
    city: input.city ?? "",
    appointment_window: input.appointment_window,
    channel: input.channel,
    status: input.status ?? "scheduled",
    created_at: input.created_at ?? nowIso,
    updated_at: input.updated_at ?? nowIso,
    last_message_at: input.last_message_at ?? nowIso,
    notes: input.notes ?? ""
  };

  const records = await readRecords(headers);
  const existing = records.find((r) => r.valuesByHeader.user_id === input.user_id);

  const sheets = await getSheetsClient();
  const endCol = columnLetter(headers.length);

  if (existing) {
    const rowValues = toRowByHeaders(headers, existing.valuesByHeader, payload);
    await sheets.spreadsheets.values.update({
      spreadsheetId: env.GOOGLE_SHEETS_SPREADSHEET_ID,
      range: `${quotedTab()}!A${existing.rowNumber}:${endCol}${existing.rowNumber}`,
      valueInputOption: "RAW",
      requestBody: { values: [rowValues] }
    });
    return;
  }

  const rowValues = toRowByHeaders(headers, null, payload);
  await sheets.spreadsheets.values.append({
    spreadsheetId: env.GOOGLE_SHEETS_SPREADSHEET_ID,
    range: `${quotedTab()}!A:${endCol}`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: [rowValues] }
  });
};

export type SheetScheduleRow = {
  address: string;
  appointment: string;
};

export const readSheetSchedulingRows = async (): Promise<SheetScheduleRow[]> => {
  if (!isSheetsEnabled() || !hasSheetsConfig()) {
    return [];
  }

  const headers = await getHeaders();
  if (!headers.includes("project_address") || !headers.includes("appointment_window")) {
    return [];
  }

  const records = await readRecords(headers);
  return records
    .map((record) => ({
      address: record.valuesByHeader.project_address ?? "",
      appointment: record.valuesByHeader.appointment_window ?? ""
    }))
    .filter((row) => Boolean(row.appointment));
};
