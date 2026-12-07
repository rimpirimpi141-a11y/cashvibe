# CashVibe — Production Cloudflare D1 Database Setup Guide

This guide explains how to initialize and verify your production Cloudflare D1 database before activating the Telegram bot webhook.

---

## 1. Which Cloudflare D1 Database to Open

Open your Cloudflare Dashboard and navigate to:

- **Workers & Pages** → **D1 SQL Database**
- Select the database:
  - **Database Name:** `cashvibe-db`
  - **Database ID:** `0692fa7a-b07a-427f-abee-8e4425e559ed`
  - **Worker Binding Name:** `D1_DB`

> **Safety Note:** The initialization script is specifically designed for `cashvibe-db`. It will **never** touch Cloudflare's internal `_cf_KV` table. It cleanly removes the old incomplete test tables/indexes/triggers and creates all 31 canonical CashVibe production tables, 28 indexes, 8 immutability triggers, and clean zero-balance bootstrap records.

---

## 2. Which SQL File to Execute First

Use the single canonical initialization file located in the root of this repository:

- **`CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`**

*(An identical copy is also stored at `migrations/0001_canonical_production_schema.sql` and `backend/schema.sql` so local development, Wrangler CLI, and the D1 Console stay 100% synchronized.)*

---

## 3. How to Execute `CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`

You can execute the script using **either** the Wrangler CLI (recommended for large scripts) **or** the Cloudflare D1 Console in your browser:

### Option A — Using Wrangler CLI (Recommended)

Run the following command from the project root directory:

```bash
npx wrangler d1 execute cashvibe-db --remote --file=CASHVIBE_FINAL_PRODUCTION_DATABASE.sql
```

### Option B — Using Cloudflare Dashboard D1 Console

1. Open **Cloudflare Dashboard** → **Workers & Pages** → **D1 SQL Database** → **`cashvibe-db`**.
2. Click the **Console** tab.
3. Open **`CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`**, copy the entire file contents, paste them into the D1 Console query box, and click **Execute**.

---

## 4. Which Verification SQL to Run Afterward

Immediately after executing `CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`, run the verification script located in the root of this repository:

- **`CASHVIBE_DATABASE_VERIFICATION.sql`**

### Using Wrangler CLI:

```bash
npx wrangler d1 execute cashvibe-db --remote --file=CASHVIBE_DATABASE_VERIFICATION.sql
```

### Using Cloudflare Dashboard D1 Console:

Copy the entire contents of **`CASHVIBE_DATABASE_VERIFICATION.sql`**, paste into the **`cashvibe-db`** Console tab, and click **Execute**.

---

## 5. What Successful Verification Output Looks Like

`CASHVIBE_DATABASE_VERIFICATION.sql` runs 13 automated diagnostic checks and returns a summary table. **Every single row must display `status = PASS`**:

| `check_order` | `check_name` | `expected_result` | `actual_result` | `status` |
| :---: | :--- | :---: | :---: | :---: |
| `1` | `01_REQUIRED_TABLES_COUNT` | `31` | `31` | **`PASS`** |
| `2` | `02_REQUIRED_INDEXES_COUNT` | `28` | `28` | **`PASS`** |
| `3` | `03_REQUIRED_TRIGGERS_COUNT` | `8` | `8` | **`PASS`** |
| `4` | `04_SUPER_OWNER_RECORD` | `1` | `1` | **`PASS`** |
| `5` | `05_SUPER_OWNER_AUTH_STATE_VALID` | `1` | `1` | **`PASS`** |
| `6` | `06_SYSTEM_SETTINGS_CONFIGURED` | `1` | `1` | **`PASS`** |
| `7` | `07_SYSTEM_LEDGER_ACCOUNTS_READY` | `3` | `3` | **`PASS`** |
| `8` | `08_NO_FICTITIOUS_LEDGER_BALANCES` | `0` | `0` | **`PASS`** |
| `9` | `09_DOUBLE_ENTRY_LEDGER_BALANCED` | `0` | `0` | **`PASS`** |
| `10` | `10_TELEGRAM_PROOF_COLUMNS_PRESENT` | `7` | `7` | **`PASS`** |
| `11` | `11_LEDGER_COLUMNS_CANONICAL` | `7` | `7` | **`PASS`** |
| `12` | `12_REWARD_POOLS_WEIGHT_100_PERCENT` | `200` | `200` | **`PASS`** |
| `13` | `13_NO_FAKE_SEED_USERS_OR_TASKS` | `0` | `0` | **`PASS`** |

---

## 6. First-Time Super Owner Password & TOTP Setup

Once all 13 checks return **`PASS`**:

1. Open the **CashVibe Admin Control Panel** in your browser.
2. Enter your Super Owner login identifier:
   - **Login ID:** `cashbibe@334356`
   - *(Linked permanently to Telegram Super Owner ID `8670903515`)*
3. Because the database initializes the Super Owner in `SETUP_REQUIRED` mode (`totp_enabled = 0`), the Admin Panel will prompt you to:
   - Set your initial Super Owner password (requires `ADMIN_INITIAL_SETUP_TOKEN` if configured in Worker secrets).
   - Scan the newly generated 160-bit Base32 TOTP QR code with Google Authenticator / Authy and confirm a live 6-digit code.
