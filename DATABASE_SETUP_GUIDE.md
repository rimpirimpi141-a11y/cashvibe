# CashVibe — Production Cloudflare D1 Database Setup & Verification Guide

This guide explains how to initialize and verify your production Cloudflare D1 database (`cashvibe-db`) while strictly preserving your existing Super Owner credentials (`password_hash`, `totp_secret`, and `totp_enabled = 1`).

---

## 1. Target Cloudflare D1 Database

Open your Cloudflare Dashboard and navigate to:

- **Workers & Pages** → **D1 SQL Database**
- Select the database:
  - **Database Name:** `cashvibe-db`
  - **Database ID:** `0692fa7a-b07a-427f-abee-8e4425e559ed`
  - **Worker Binding Name:** `D1_DB`

> **Strict Safety Guarantees:**
> 1. **Never modifies `_cf_KV`:** Cloudflare's internal `_cf_KV` table is completely untouched.
> 2. **Preserves Super Owner Authentication & TOTP:** `admin_users`, `admin_sessions`, `admin_audit_logs`, and `system_settings` are **never dropped**. Your existing Super Owner (`cashbibe@334356` / Telegram ID `8670903515`) retains its existing `password_hash`, `totp_secret`, and `totp_enabled = 1` without modification.
> 3. **D1-Compatible Foreign Key Handling:** Uses `PRAGMA defer_foreign_keys = ON;` and strict child-before-parent topological ordering instead of relying on `PRAGMA foreign_keys = OFF/ON`.

---

## 2. Which SQL File to Execute First

Use the single canonical initialization file located in the root of this repository:

- **`CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`**

*(Identical synchronized copies are also stored at `migrations/0001_canonical_production_schema.sql` and `backend/schema.sql`.)*

---

## 3. How to Execute `CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`

### Option A — Using Wrangler CLI (Recommended)

Run the following command from the project root directory:

```bash
npx wrangler d1 execute cashvibe-db --remote --file=CASHVIBE_FINAL_PRODUCTION_DATABASE.sql
```

### Option B — Using Cloudflare Dashboard D1 Console

1. Open **Cloudflare Dashboard** → **Workers & Pages** → **D1 SQL Database** → **`cashvibe-db`**.
2. Click the **Console** tab.
3. Copy the entire contents of **`CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`**, paste them into the D1 Console query box, and click **Execute**.

---

## 4. Which Verification SQL to Run Afterward

Immediately after executing `CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`, run the 18-point verification script:

- **`CASHVIBE_DATABASE_VERIFICATION.sql`**

### Using Wrangler CLI:

```bash
npx wrangler d1 execute cashvibe-db --remote --file=CASHVIBE_DATABASE_VERIFICATION.sql
```

And to run the SQLite foreign-key integrity check directly:

```bash
npx wrangler d1 execute cashvibe-db --remote --command="PRAGMA foreign_key_check;"
```
*(Expected result for `PRAGMA foreign_key_check;`: `0` rows returned.)*

---

## 5. Expected Verification Output (All 18 Checks = `PASS`)

`CASHVIBE_DATABASE_VERIFICATION.sql` executes 18 diagnostic checks. **Every single row must return `status = PASS`**:

| `check_order` | `check_name` | `expected_result` | `actual_result` | `status` |
| :---: | :--- | :---: | :---: | :---: |
| `1` | `01_REQUIRED_TABLES_COUNT` | `31` | `31` | **`PASS`** |
| `2` | `02_REQUIRED_INDEXES_COUNT` | `28` | `28` | **`PASS`** |
| `3` | `03_REQUIRED_TRIGGERS_COUNT` | `8` | `8` | **`PASS`** |
| `4` | `04_SUPER_OWNER_IDENTITY` | `1` | `1` | **`PASS`** |
| `5` | `05_SUPER_OWNER_PASSWORD_HASH_PRESERVED` | `1` | `1` | **`PASS`** |
| `6` | `06_SUPER_OWNER_TOTP_SECRET_PRESERVED` | `1` | `1` | **`PASS`** |
| `7` | `07_SUPER_OWNER_TOTP_ENABLED_PRESERVED` | `1` | `1` | **`PASS`** |
| `8` | `08_SYSTEM_SETTINGS_CONFIGURED` | `1` | `1` | **`PASS`** |
| `9` | `09_SYSTEM_LEDGER_ACCOUNTS_READY` | `3` | `3` | **`PASS`** |
| `10` | `10_NO_FICTITIOUS_OPENING_BALANCES` | `0` | `0` | **`PASS`** |
| `11` | `11_LEDGER_BALANCED_PER_TRANSACTION` | `0` | `0` | **`PASS`** |
| `12` | `12_TELEGRAM_PROOF_COLUMNS_PRESENT` | `7` | `7` | **`PASS`** |
| `13` | `13_REQUIRED_FINANCIAL_COLUMNS_PRESENT` | `12` | `12` | **`PASS`** |
| `14` | `14_SPIN_PROBABILITY_TOTAL_100` | `100` | `100` | **`PASS`** |
| `15` | `15_SCRATCH_PROBABILITY_TOTAL_100` | `100` | `100` | **`PASS`** |
| `16` | `16_NO_DEMO_DATA_SEEDED` | `0` | `0` | **`PASS`** |
| `17` | `17_CANONICAL_COLUMN_DEFAULTS` | `3` | `3` | **`PASS`** |
| `18` | `18_ALL_31_TABLES_SCHEMA_VALID` | `31` | `31` | **`PASS`** |

---

## 6. Post-Database Activation Steps (Worker Deployment & Bot Webhook)

Once all 18 database verification checks return **`PASS`**:

1. **Configure Worker Secrets** (if not already set):
   ```bash
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   npx wrangler secret put PROOF_STORAGE_CHANNEL_ID
   ```
2. **Deploy the Cloudflare Worker**:
   ```bash
   npx wrangler deploy
   ```
3. **Register the Telegram Bot Webhook**:
   ```bash
   curl -X POST "https://api.telegram.org/bot<YOUR_TELEGRAM_BOT_TOKEN>/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{
       "url": "https://<YOUR_WORKER_SUBDOMAIN>.workers.dev/api/v1/bot/webhook",
       "secret_token": "<YOUR_TELEGRAM_WEBHOOK_SECRET>",
       "allowed_updates": ["message", "callback_query", "my_chat_member"]
     }'
   ```
