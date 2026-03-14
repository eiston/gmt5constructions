import { config as loadEnv } from "dotenv";
import { upsertProjectLead } from "../services/googleSheets";

loadEnv();

const main = async (): Promise<void> => {
  await upsertProjectLead({
    user_id: "system-smoke-test",
    contact_phone: "system-smoke-test",
    user_alias: "Smoke Test",
    project_inquiry: "Google Sheets integration test row",
    project_address: "1600 Amphitheatre Parkway, Mountain View, CA",
    verified_address: "1600 Amphitheatre Pkwy, Mountain View, CA 94043, USA",
    city: "Mountain View",
    appointment_window: "2026-03-15 afternoon",
    channel: "system",
    notes: "safe to delete"
  });

  console.log("Sheets smoke test upsert completed (if GOOGLE_SHEETS_ENABLED=true and headers match).");
};

main().catch((error) => {
  console.error("Sheets smoke test failed:", error);
  process.exitCode = 1;
});
