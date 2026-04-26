# Digital Care Messaging Bot (WhatsApp + Meta + Gemini + Postgres)

This is a local TypeScript demo for a landscaping/construction messaging assistant.

## Features

- WhatsApp bot using Baileys or Twilio
- Meta webhook provider for Facebook Messenger and Instagram Messaging API
- Gemini AI responses with guardrails
- Full chat memory sent to Gemini (conversation transcript)
- Database-backed appointment booking with configurable windows
- Minimum 3-day lead time enforced for new appointments
- Next.js admin dashboard built with shadcn UI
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
- `CHAT_PROVIDER` (`baileys`, `twilio`, or `meta`)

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

## Meta mode

Set in `.env`:

- `CHAT_PROVIDER=meta`
- `META_WEBHOOK_PORT=3000`
- `META_WEBHOOK_VERIFY_TOKEN=...`
- `META_GRAPH_API_VERSION=v25.0`
- `META_PAGE_ACCESS_TOKEN=...` for Facebook Messenger
- `META_INSTAGRAM_ACCESS_TOKEN=...` for Instagram Messaging API

Run:

```bash
npm run dev
```

Expose local webhook with ngrok (or similar) and configure Meta Webhooks to:

`https://<your-public-url>/meta/webhook`

Use the same URL for both the webhook callback and verification flow.

### Meta access requirements

Facebook Messenger:

- Create a Meta app and add the `Messenger` product.
- Add `Webhooks` and subscribe your Facebook Page.
- Request the `pages_manage_metadata` and `pages_messaging` permissions in App Review before production use.
- Use a Page access token tied to the connected Facebook Page.

Instagram Messaging API:

- Create a Meta app and add `Instagram Graph API` and `Webhooks`.
- Connect an Instagram professional account to a Facebook Page.
- Request `instagram_business_manage_messages` in App Review before production use.
- Use an access token that can send messages on behalf of the connected Instagram business account.

Development/testing notes:

- In development mode, Meta typically restricts messaging access to app roles, test users, and assets connected to the app.
- End-to-end testing should be done with a test Page / Instagram professional account and app-role testers before App Review is approved.

## TikTok status

The codebase does not include a TikTok DM provider.

Current reason:

- TikTok for Developers publicly exposes products such as `Login Kit`, `Share Kit`, `Content Posting API`, `Display API`, and `Research API`.
- No public inbound DM/webhook API comparable to Meta Messenger / Instagram Messaging API was validated during this integration pass.

Recommended next step:

- If TikTok DM ingestion is a hard requirement, confirm with TikTok sales / partner support whether you need access to a separate partner-only business messaging product. Do not commit to TikTok DM support until TikTok gives you official developer documentation and approval requirements.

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

## Booking dashboard

Run the web dashboard on port `3001`:

```bash
npm run web:dev
```

Production build:

```bash
npm run web:build
npm run web:start
```

The dashboard lets you:

- review appointments stored in Postgres
- update appointment status
- configure lead time, booking windows, and per-window capacity

Before using the new booking system, apply the Prisma migration:

```bash
npm run prisma:migrate
```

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
- `npm run dev:meta` - run Meta provider explicitly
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
