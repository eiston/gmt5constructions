# Digital Care WhatsApp Bot (Baileys + Gemini + Postgres)

This is a local TypeScript demo for a landscaping/construction WhatsApp assistant.

## Features

- WhatsApp bot using Baileys or Twilio (toggle by env)
- Gemini AI responses with guardrails
- Full chat memory sent to Gemini (conversation transcript)
- Deterministic flows:
  - `portfolio`
  - `schedule quote`
  - `menu`
- Postgres on Docker
- Prisma ORM with persisted contacts/messages/quote requests

## Prerequisites

- Node.js 20+
- Docker running
- WhatsApp account for pairing

## Environment

1. Copy `.env.example` values into `.env`.
2. Ensure these are set:

- `GEMINI_API_KEY`
- `DATABASE_URL`
- `GEMINI_MODEL` (default: `gemini-3-flash-preview`)
- `CHAT_PROVIDER` (`baileys` or `twilio`)

## First-time setup

```bash
npm install
npm run bootstrap
```

This will:

- Start Postgres container
- Generate Prisma client
- Apply migrations

## Run bot

```bash
npm run dev
```

If `CHAT_PROVIDER=baileys`, scan the QR in terminal from WhatsApp.

If QR linking fails, use pairing code instead:

1. Set `PAIRING_PHONE_NUMBER` in `.env` (country code + number, digits only, e.g. `15551234567`).
2. Reset old auth files:

```bash
npm run auth:reset
```

3. Start bot again:

```bash
npm run dev
```

4. In WhatsApp mobile app, open `Linked Devices` and choose `Link with phone number`, then enter the code printed in terminal.

## Twilio mode

Set in `.env`:

- `CHAT_PROVIDER=twilio`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN` (or `TWILIO_SECRET`, both supported)
- `TWILIO_WEBHOOK_PORT` (default `3000`)

Run:

```bash
npm run dev:twilio
```

Expose local webhook with ngrok (or similar) and configure Twilio WhatsApp webhook URL to:

`https://<your-public-url>/twilio/webhook`

## Google Sheets auto-update

Set in `.env`:

- `GOOGLE_SHEETS_ENABLED=true`
- `GOOGLE_SHEETS_SPREADSHEET_ID=...`
- `GOOGLE_SHEETS_TAB_NAME=New Project`
- `GOOGLE_SHEETS_CLIENT_EMAIL=...@...iam.gserviceaccount.com`
- `GOOGLE_SHEETS_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n"`

Behavior:

- Bot writes to Google Sheets only when required fields are complete:
  - `user_id`
  - `user_alias`
  - `project_inquiry`
  - `project_address`
  - `appointment_window`
- It upserts by `user_id`:
  - updates existing row if same `user_id` exists
  - appends a new row otherwise
- Header names are matched by normalized text (lowercase, spaces -> underscores).

Recommended columns for `New Project` tab:

- `user_id`
- `contact_phone`
- `user_alias`
- `project_inquiry`
- `project_address`
- `verified_address`
- `city`
- `appointment_window`
- `channel`
- `status`
- `created_at`
- `updated_at`
- `last_message_at`
- `notes`

Scheduling behavior in quote flow:

- Asks for project address first, then verifies it with Google Maps and requests confirmation.
- Asks what to call the customer (alias), then asks for project inquiry, then suggests time.
- Suggests broader inspection windows for routing flexibility:
  - Friday: `afternoon`
  - Weekends: `morning` or `afternoon`
- Capacity per broad window: 6 inspections.
- Location-aware ranking:
  - groups nearby addresses in similar windows
  - avoids mixing very far addresses in the same window when possible
- Prefers windows within the current week.
- If user says they are busy, bot proposes next available windows.
- If chosen slot is full, bot auto-falls back to the next available slot.
- Appointment slot format stored in sheet column `K Appointment`:
  - `YYYY-MM-DD morning` or `YYYY-MM-DD afternoon`

Smoke test:

```bash
npm run sheets:smoke
```

## Useful scripts

- `npm run dev` - run bot in watch mode
- `npm run dev:baileys` - run Baileys provider explicitly
- `npm run dev:twilio` - run Twilio provider explicitly
- `npm run build` - TypeScript build
- `npm run start` - run compiled app
- `npm run db:up` - start Postgres
- `npm run db:down` - stop Postgres
- `npm run prisma:studio` - inspect DB
- `npm run auth:reset` - clear WhatsApp auth/pairing state
- `npm run sheets:smoke` - append a test row to Google Sheets

## Demo messages

Send these from WhatsApp:

- `menu`
- `portfolio`
- `schedule quote`

Then test AI:

- `What is better for a backyard patio: pavers or stamped concrete?`

## Notes

- Auth/session files are stored at `data/auth`.
- To reset WhatsApp pairing, delete `data/auth` then restart.
