import { config } from "dotenv";
import { google } from "googleapis";

config();

(async () => {
  const sid = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
  const email = process.env.GOOGLE_SHEETS_CLIENT_EMAIL;
  const raw = process.env.GOOGLE_SHEETS_PRIVATE_KEY || "";
  const key = raw.replace(/\\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r/g, "").trim();

  if (!sid || !email || !key) {
    console.log("Missing sheet env vars");
    return;
  }

  const auth = new google.auth.JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"]
  });

  await auth.authorize();
  const sheets = google.sheets({ version: "v4", auth });

  const meta = await sheets.spreadsheets.get({ spreadsheetId: sid });
  const titles = (meta.data.sheets || []).map((s) => s.properties?.title || "");

  console.log(
    JSON.stringify(
      {
        spreadsheetTitle: meta.data.properties?.title || "",
        sheetTitles: titles
      },
      null,
      2
    )
  );
})();
