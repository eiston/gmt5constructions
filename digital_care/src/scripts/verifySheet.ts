import { config } from "dotenv";
import { google } from "googleapis";

config();

(async () => {
  const required = [
    "user_id",
    "user_alias",
    "project_inquiry",
    "project_address",
    "appointment_window"
  ];

  const supported = [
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
  ];

  const sid = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
  const tab = process.env.GOOGLE_SHEETS_TAB_NAME;
  const email = process.env.GOOGLE_SHEETS_CLIENT_EMAIL;
  const raw = process.env.GOOGLE_SHEETS_PRIVATE_KEY || "";
  const key = raw.replace(/\\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r/g, "").trim();

  if (!sid || !tab || !email || !key) {
    console.log(JSON.stringify({ ok: false, error: "Missing sheet env vars" }, null, 2));
    return;
  }

  const qt = `'${tab.replace(/'/g, "''")}'`;

  const auth = new google.auth.JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  });

  await auth.authorize();
  const sheets = google.sheets({ version: "v4", auth });

  const headerResp = await sheets.spreadsheets.values.get({
    spreadsheetId: sid,
    range: `${qt}!1:1`
  });

  const headers = (headerResp.data.values?.[0] || []).map((v) => String(v).trim());
  const normalized = headers.map((h) => h.toLowerCase().replace(/\s+/g, "_"));

  const missing = required.filter((c) => !normalized.includes(c));
  const extra = normalized.filter((h) => h && !supported.includes(h));

  const rowsResp = await sheets.spreadsheets.values.get({
    spreadsheetId: sid,
    range: `${qt}!A2:A`
  });

  const dataRows = (rowsResp.data.values || []).filter((r) => String(r[0] || "").trim()).length;

  console.log(
    JSON.stringify(
      {
        ok: missing.length === 0,
        tab,
        headers,
        normalized,
        missing_required: missing,
        unexpected_headers: extra,
        data_rows: dataRows
      },
      null,
      2
    )
  );
})();
