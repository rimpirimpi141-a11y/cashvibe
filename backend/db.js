/**
 * CashVibe — Production Cloudflare D1 Database Adapter & Local SQLite Bridge (JavaScript)
 * Canonical Schema Version: 0001_canonical_production_schema
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  SUPER_OWNER_TELEGRAM_ID,
  SUPER_OWNER_LOGIN_ID,
  MINI_APP_DIRECT_LINK,
  OFFICIAL_TELEGRAM_LINKS,
  PERSISTENT_BOT_REPLY_KEYBOARD,
  ADMIN_BOT_REPLY_KEYBOARD,
  getPersistentBotReplyKeyboard,
  REQUIRED_SCHEMA_SPEC,
  REQUIRED_TRIGGERS,
  REQUIRED_INDEXES,
  hashPassword,
  verifyPassword,
  isSetupRequiredHash,
  isValidBase32TotpSecret,
  isSetupRequiredTotpSecret,
  generateRandomBase32Secret,
  buildTotpOtpAuthUri,
  buildOtpAuthUri,
  generateTotpCode,
  verifyTotpWindow,
  verifyTotpCode,
  generateQrCodeSvgDataUrl,
  verifyTelegramWebAppInitData,
  createMiniAppSessionToken,
  verifyMiniAppSessionToken,
  CURRENT_TERMS_VERSION,
  MIN_TASK_EARNING_WITHDRAWAL_PERCENT,
  isUserTermsAccepted,
  computeTaskEarningWithdrawalRule
} from './edge-core.js';

export {
  SUPER_OWNER_TELEGRAM_ID,
  SUPER_OWNER_LOGIN_ID,
  MINI_APP_DIRECT_LINK,
  OFFICIAL_TELEGRAM_LINKS,
  PERSISTENT_BOT_REPLY_KEYBOARD,
  ADMIN_BOT_REPLY_KEYBOARD,
  getPersistentBotReplyKeyboard,
  REQUIRED_SCHEMA_SPEC,
  REQUIRED_TRIGGERS,
  REQUIRED_INDEXES,
  hashPassword,
  verifyPassword,
  isSetupRequiredHash,
  isValidBase32TotpSecret,
  isSetupRequiredTotpSecret,
  generateRandomBase32Secret,
  buildTotpOtpAuthUri,
  buildOtpAuthUri,
  generateTotpCode,
  verifyTotpWindow,
  verifyTotpCode,
  generateQrCodeSvgDataUrl,
  verifyTelegramWebAppInitData,
  createMiniAppSessionToken,
  verifyMiniAppSessionToken,
  CURRENT_TERMS_VERSION,
  MIN_TASK_EARNING_WITHDRAWAL_PERCENT,
  isUserTermsAccepted,
  computeTaskEarningWithdrawalRule
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let dbInstance = null;

// ============================================================================
// DATABASE INTEGRITY & PRODUCTION HEALTH DIAGNOSTICS
// ============================================================================

export function verifyDatabaseIntegrity(db) {
  const missingTables = [];
  const missingColumns = {};

  for (const [tableName, requiredCols] of Object.entries(REQUIRED_SCHEMA_SPEC)) {
    const exists = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(tableName);
    if (!exists) {
      missingTables.push(tableName);
      continue;
    }
    const existingCols = new Set(db.prepare(`PRAGMA table_info("${tableName}")`).all().map((c) => c.name));
    const tableMissingCols = requiredCols.filter((c) => !existingCols.has(c));
    if (tableMissingCols.length > 0) {
      missingColumns[tableName] = tableMissingCols;
    }
  }

  return {
    healthy: missingTables.length === 0 && Object.keys(missingColumns).length === 0,
    tableCount: Object.keys(REQUIRED_SCHEMA_SPEC).length - missingTables.length,
    expectedTableCount: Object.keys(REQUIRED_SCHEMA_SPEC).length,
    missingTables,
    missingColumns
  };
}

export function getDatabaseHealthReport(db) {
  const integrity = verifyDatabaseIntegrity(db);

  const existingTriggers = new Set(
    db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger'`).all().map((r) => r.name)
  );
  const missingTriggers = REQUIRED_TRIGGERS.filter((t) => !existingTriggers.has(t));

  const existingIndexes = new Set(
    db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).all().map((r) => r.name)
  );
  const missingIndexes = REQUIRED_INDEXES.filter((idx) => !existingIndexes.has(idx));

  let superOwnerOk = false;
  let superOwnerSetupRequired = false;
  let superOwnerCredentialsPreserved = false;
  try {
    const so = db.prepare(`
      SELECT id, email, telegram_id, role_name, is_super_owner, status, password_hash, totp_secret, totp_enabled
      FROM admin_users
      WHERE is_super_owner = 1 AND status = 'ACTIVE'
    `).get();
    superOwnerOk = Boolean(
      so &&
      so.telegram_id === SUPER_OWNER_TELEGRAM_ID &&
      so.email === SUPER_OWNER_LOGIN_ID &&
      so.role_name === 'SUPER_OWNER'
    );
    superOwnerSetupRequired = Boolean(
      so && (isSetupRequiredHash(so.password_hash) || !isValidBase32TotpSecret(so.totp_secret) || so.totp_enabled === 0)
    );
    superOwnerCredentialsPreserved = Boolean(
      so &&
      !isSetupRequiredHash(so.password_hash) &&
      isValidBase32TotpSecret(so.totp_secret) &&
      so.totp_enabled === 1
    );
  } catch {
    superOwnerOk = false;
  }

  let systemSettingsOk = false;
  try {
    const ss = db.prepare(`SELECT setting_key FROM system_settings WHERE setting_key = 'platform_config'`).get();
    systemSettingsOk = Boolean(ss);
  } catch {
    systemSettingsOk = false;
  }

  let ledgerAccountsOk = false;
  let ledgerBalanced = false;
  let ledgerBalancedPerTransaction = false;
  let zeroFictitiousBalanceOk = false;
  try {
    const sysAccounts = db.prepare(`
      SELECT id, normal_balance_side, total_debits_paise, total_credits_paise, current_balance_paise
      FROM ledger_accounts
      WHERE id IN ('sys_acct_treasury', 'sys_acct_reward_expense', 'sys_acct_fee_revenue')
        AND status = 'ACTIVE'
    `).all();
    ledgerAccountsOk = sysAccounts.length === 3 && sysAccounts.every(
      (a) => a.total_debits_paise >= 0 && a.total_credits_paise >= 0 && a.current_balance_paise >= 0
    );

    const txCountRow = db.prepare(`SELECT COUNT(*) AS cnt FROM ledger_transactions`).get();
    if (txCountRow.cnt === 0) {
      zeroFictitiousBalanceOk = sysAccounts.every(
        (a) => a.total_debits_paise === 0 && a.total_credits_paise === 0 && a.current_balance_paise === 0
      );
    } else {
      zeroFictitiousBalanceOk = true;
    }

    const totals = db.prepare(`
      SELECT COALESCE(SUM(debit_paise), 0) AS total_debits, COALESCE(SUM(credit_paise), 0) AS total_credits
      FROM ledger_entries
    `).get();
    const unbalancedTxRow = db.prepare(`
      SELECT COUNT(*) AS unbalanced_count
      FROM ledger_transactions lt
      LEFT JOIN (
        SELECT
          transaction_id,
          COALESCE(SUM(debit_paise), 0) AS tx_debits,
          COALESCE(SUM(credit_paise), 0) AS tx_credits
        FROM ledger_entries
        GROUP BY transaction_id
      ) le ON le.transaction_id = lt.id
      WHERE COALESCE(le.tx_debits, 0) != COALESCE(le.tx_credits, 0)
         OR COALESCE(le.tx_debits, 0) != lt.total_amount_paise
    `).get();
    const orphanEntryRow = db.prepare(`
      SELECT COUNT(*) AS orphan_count
      FROM ledger_entries le
      LEFT JOIN ledger_transactions lt ON lt.id = le.transaction_id
      WHERE lt.id IS NULL
    `).get();

    ledgerBalancedPerTransaction =
      (unbalancedTxRow?.unbalanced_count || 0) === 0 &&
      (orphanEntryRow?.orphan_count || 0) === 0;
    ledgerBalanced = totals.total_debits === totals.total_credits && ledgerBalancedPerTransaction;
  } catch {
    ledgerAccountsOk = false;
    ledgerBalanced = false;
    ledgerBalancedPerTransaction = false;
  }

  let spinProbabilityTotal = 0;
  let scratchProbabilityTotal = 0;
  try {
    spinProbabilityTotal =
      db.prepare(`SELECT COALESCE(SUM(probability_weight), 0) AS total FROM spin_wheel_slices WHERE is_active = 1`).get()?.total || 0;
    scratchProbabilityTotal =
      db.prepare(`SELECT COALESCE(SUM(probability_weight), 0) AS total FROM scratch_card_pools WHERE is_active = 1`).get()?.total || 0;
  } catch {
    spinProbabilityTotal = 0;
    scratchProbabilityTotal = 0;
  }

  let fkViolations = [];
  try {
    fkViolations = db.prepare(`PRAGMA foreign_key_check`).all();
  } catch {
    fkViolations = [];
  }

  return {
    healthy:
      integrity.healthy &&
      missingTriggers.length === 0 &&
      missingIndexes.length === 0 &&
      superOwnerOk &&
      systemSettingsOk &&
      ledgerAccountsOk &&
      zeroFictitiousBalanceOk &&
      ledgerBalanced &&
      spinProbabilityTotal === 100 &&
      scratchProbabilityTotal === 100 &&
      fkViolations.length === 0,
    schema: integrity,
    triggers: {
      expectedCount: REQUIRED_TRIGGERS.length,
      presentCount: REQUIRED_TRIGGERS.length - missingTriggers.length,
      missingTriggers
    },
    indexes: {
      expectedCount: REQUIRED_INDEXES.length,
      presentCount: REQUIRED_INDEXES.length - missingIndexes.length,
      missingIndexes
    },
    superOwnerConfigured: superOwnerOk,
    superOwnerSetupRequired,
    superOwnerCredentialsPreserved,
    systemSettingsConfigured: systemSettingsOk,
    ledgerAccountsConfigured: ledgerAccountsOk,
    zeroFictitiousBalanceVerified: zeroFictitiousBalanceOk,
    doubleEntryLedgerBalanced: ledgerBalanced,
    doubleEntryLedgerBalancedPerTransaction: ledgerBalancedPerTransaction,
    spinProbabilityTotal,
    scratchProbabilityTotal,
    foreignKeyViolationsCount: fkViolations.length
  };
}

export function inspectAndRepairDatabaseSchema(db) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
    db.transaction(() => {
      db.exec(schemaSql);
    })();
  }
  return getDatabaseHealthReport(db);
}

// ============================================================================
// DATABASE INSTANCE INITIALIZER
// ============================================================================

export function getDb() {
  if (dbInstance) return dbInstance;

  const dbPath = path.join(process.cwd(), 'cashvibe_d1.sqlite');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const integrity = verifyDatabaseIntegrity(db);
  if (!integrity.healthy) {
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
    db.transaction(() => {
      db.exec(schemaSql);
    })();
  }

  // Ensure canonical Super Owner row exists in local SQLite without ever overwriting existing credentials
  const superOwnerExists = db
    .prepare(
      `SELECT id FROM admin_users WHERE is_super_owner = 1 OR id = 'admin_super_owner' OR email = ? OR telegram_id = ? LIMIT 1`
    )
    .get(SUPER_OWNER_LOGIN_ID, SUPER_OWNER_TELEGRAM_ID);
  if (!superOwnerExists) {
    db.prepare(
      `INSERT OR IGNORE INTO admin_users (
         id, username, email, telegram_id, password_hash, role_name, is_super_owner,
         permissions_json, totp_secret, totp_enabled, status
       ) VALUES (
         'admin_super_owner', ?, ?, ?, 'SETUP_REQUIRED_NO_DEFAULT_PASSWORD', 'SUPER_OWNER', 1,
         '{"users.view":true,"users.manage":true,"users.wallet_adjust":true,"tasks.manage":true,"submissions.review":true,"withdrawals.process":true,"rewards.configure":true,"giftcodes.manage":true,"broadcast.send":true,"system.configure":true,"admins.manage":true}',
         'SETUP_REQUIRED', 0, 'ACTIVE'
       )`
    ).run(SUPER_OWNER_LOGIN_ID, SUPER_OWNER_LOGIN_ID, SUPER_OWNER_TELEGRAM_ID);
  }

  // Ensure canonical internal advertiser exists so tasks.advertiser_id FK never fails
  db.prepare(
    `INSERT OR IGNORE INTO ledger_accounts (
       id, account_code, user_id, account_category, account_type, owner_type, owner_id,
       currency, normal_balance_side, total_debits_paise, total_credits_paise, current_balance_paise, version, status
     ) VALUES (
       'sys_acct_treasury', 'SYS:TREASURY:INR', NULL, 'SYSTEM_TREASURY_ASSET', 'PLATFORM_TREASURY', 'SYSTEM', 'CASHVIBE_CORE',
       'INR', 'CREDIT', 0, 0, 0, 1, 'ACTIVE'
     )`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO advertisers (
       id, company_name, contact_email, telegram_handle, escrow_account_id, status
     ) VALUES (
       'adv_cashvibe_internal', 'CashVibe Official Internal Campaigns', ?, '@CashVibeofficialbot', 'sys_acct_treasury', 'ACTIVE'
     )`
  ).run(SUPER_OWNER_LOGIN_ID);

  // Permanently disable ₹25 referral milestone achievement (ach_refer_5 / SQUAD_LEADER)
  db.prepare(
    `UPDATE achievements SET is_active = 0 WHERE id = 'ach_refer_5' OR code = 'SQUAD_LEADER' OR milestone_type = 'REFERRALS_QUALIFIED'`
  ).run();

  // Safely add Terms & Conditions tracking columns on existing SQLite users table
  try {
    const userCols = new Set(db.prepare(`PRAGMA table_info("users")`).all().map((c) => c.name));
    if (!userCols.has('terms_accepted')) {
      db.exec(`ALTER TABLE users ADD COLUMN terms_accepted INTEGER NOT NULL DEFAULT 0`);
    }
    if (!userCols.has('terms_version')) {
      db.exec(`ALTER TABLE users ADD COLUMN terms_version TEXT`);
    }
    if (!userCols.has('terms_accepted_at')) {
      db.exec(`ALTER TABLE users ADD COLUMN terms_accepted_at TEXT`);
    }
  } catch {
    // Ignore if already present
  }

  dbInstance = db;
  return dbInstance;
}

