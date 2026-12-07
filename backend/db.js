/**
 * CashVibe — Database Bootstrap, Non-Destructive Migration 0007, RFC 6238 TOTP & Initial Seed Data (JavaScript ES Module)
 */

import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ensureUserLedgerAccounts, postDoubleEntryTransaction } from './ledger.js';

const DB_PATH = path.resolve(process.cwd(), 'cashvibe_d1.sqlite');

export const SUPER_OWNER_TELEGRAM_ID = String(process.env.SUPER_ADMIN_ID || '8670903515').trim();
export const SUPER_OWNER_LOGIN_ID = String(process.env.ADMIN_LOGIN_ID || 'cashbibe@334356').trim();

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateRandomBase32Secret(byteLength = 20) {
  const randomBytes = crypto.randomBytes(byteLength);
  let bits = '';
  for (const byte of randomBytes) {
    bits += byte.toString(2).padStart(8, '0');
  }
  let base32 = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    base32 += BASE32_ALPHABET[parseInt(chunk, 2)];
  }
  return base32;
}

export function decodeBase32ToBuffer(secretStr) {
  const clean = String(secretStr || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) {
    return Buffer.from(String(secretStr || ''), 'utf8');
  }
  let bits = '';
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx >= 0) {
      bits += idx.toString(2).padStart(5, '0');
    }
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function buildOtpAuthUri({ loginId = SUPER_OWNER_LOGIN_ID, secret, issuer = 'CashVibe' }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(loginId)}`;
  const params = new URLSearchParams({
    secret: String(secret || '').replace(/\s+/g, ''),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function hashPasswordLegacyStatic(password, salt = 'cashvibe_static_salt_v1') {
  return crypto.pbkdf2Sync(String(password), salt, 10000, 32, 'sha256').toString('hex');
}

export function isSetupRequiredHash(storedHash) {
  if (!storedHash) return true;
  const s = String(storedHash);
  return (
    s === 'SETUP_REQUIRED' ||
    s === 'SETUP_BY_SUPER_OWNER_REQUIRED' ||
    s.startsWith('PENDING_TOTP_CONFIRM:')
  );
}

export function verifyPassword(candidatePassword, storedHash) {
  if (!candidatePassword || !storedHash || isSetupRequiredHash(storedHash)) {
    return false;
  }
  const strHash = String(storedHash);
  if (strHash.startsWith('scrypt$')) {
    const parts = strHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(String(candidatePassword), salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  }
  // Support verifying legacy PBKDF2 hashes if already migrated in an existing DB
  const legacyCandidate = Buffer.from(hashPasswordLegacyStatic(candidatePassword), 'hex');
  const storedBuf = Buffer.from(strHash, 'hex');
  if (legacyCandidate.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(legacyCandidate, storedBuf);
}

export function generateTotpCode(secretBase32OrAscii, windowOffset = 0) {
  const counter = Math.floor(Date.now() / 1000 / 30) + windowOffset;
  const buffer = Buffer.alloc(8);
  buffer.writeBigInt64BE(BigInt(counter), 0);

  const keyBuffer = decodeBase32ToBuffer(secretBase32OrAscii);
  const hmac = crypto.createHmac('sha1', keyBuffer).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 1000000;
  return otp.toString().padStart(6, '0');
}

export function verifyTotpCode(secret, candidateCode) {
  const clean = String(candidateCode || '').trim();
  if (!/^\d{6}$/.test(clean) || !secret) return false;
  for (const offset of [-1, 0, 1]) {
    if (generateTotpCode(secret, offset) === clean) {
      return true;
    }
  }
  return false;
}

export const CANONICAL_TABLE_COLUMNS = {
  system_settings: ['setting_key', 'setting_value_json', 'description', 'updated_by_admin_id', 'updated_at'],
  admin_users: [
    'id', 'email', 'username', 'telegram_id', 'password_hash', 'totp_secret', 'totp_enabled',
    'role_name', 'is_super_owner', 'permissions_json', 'status', 'last_login_at', 'created_at', 'updated_at',
  ],
  admin_sessions: ['session_id', 'admin_id', 'token_hash', 'totp_verified', 'ip_address', 'user_agent', 'expires_at', 'created_at'],
  admin_audit_logs: [
    'id', 'admin_id', 'admin_username', 'action_type', 'target_entity_type', 'target_entity_id',
    'before_state_json', 'after_state_json', 'ip_address', 'created_at',
  ],
  users: [
    'id', 'telegram_id', 'username', 'first_name', 'last_name', 'language_code', 'is_telegram_premium',
    'avatar_url', 'referral_code', 'referred_by_user_id', 'funnel_stage', 'discussion_group_verified',
    'updates_channel_verified', 'device_verified', 'primary_device_id', 'risk_score', 'risk_tier',
    'account_status', 'restriction_reason', 'restricted_duplicate_of_user_id', 'checkin_streak_days',
    'last_checkin_date', 'created_at', 'last_active_at',
  ],
  device_profiles: [
    'device_id', 'device_token_hash', 'hardware_signature_hash', 'platform_os', 'screen_geometry',
    'webgl_renderer_hash', 'primary_owner_user_id', 'linked_account_count', 'family_sharing_mode',
    'device_risk_score', 'first_seen_at', 'last_seen_at',
  ],
  user_device_sessions: [
    'id', 'user_id', 'device_id', 'ip_address', 'ip_subnet_prefix', 'asn_number',
    'is_datacenter_ip', 'relationship_classification', 'session_risk_score', 'created_at', 'last_seen_at',
  ],
  device_security_logs: [
    'id', 'device_id', 'user_id', 'original_owner_user_id', 'event_type', 'details_json', 'ip_address', 'created_at',
  ],
  device_change_requests: [
    'id', 'user_id', 'old_device_id', 'new_device_id', 'new_hardware_signature', 'new_platform_os',
    'reason', 'status', 'reviewed_by_admin_id', 'admin_note', 'created_at', 'reviewed_at',
  ],
  ledger_accounts: [
    'id', 'account_code', 'user_id', 'account_category', 'normal_balance_side',
    'total_debits_paise', 'total_credits_paise', 'current_balance_paise', 'version', 'created_at', 'updated_at',
  ],
  user_wallet_summaries: [
    'user_id', 'available_account_id', 'pending_account_id', 'clearing_account_id',
    'available_paise', 'pending_paise', 'withdrawal_locked_paise', 'lifetime_earned_paise',
    'withdrawn_paise', 'version', 'updated_at',
  ],
  ledger_transactions: [
    'id', 'idempotency_key', 'transaction_type', 'user_id', 'reference_type', 'reference_id',
    'total_amount_paise', 'description', 'metadata_json', 'created_by', 'created_at',
  ],
  ledger_entries: [
    'id', 'transaction_id', 'account_id', 'user_id', 'entry_side',
    'debit_paise', 'credit_paise', 'running_account_balance_paise', 'created_at',
  ],
  advertisers: [
    'id', 'company_name', 'contact_person', 'contact_email', 'escrow_account_id',
    'total_deposited_paise', 'allocated_budget_paise', 'status', 'created_at',
  ],
  tasks: [
    'id', 'advertiser_id', 'title', 'subtitle', 'detailed_description', 'thumbnail_url',
    'category', 'verification_type', 'proof_requirement', 'proof_instructions',
    'reward_paise', 'total_budget_paise', 'reserved_budget_paise', 'spent_budget_paise',
    'max_user_completions', 'current_completions', 'per_user_completion_limit', 'per_device_completion_cap',
    'estimated_completion_minutes', 'pending_hold_hours', 'telegram_target_chat_id', 'telegram_invite_link',
    'bot_admin_verified', 'required_watch_seconds', 'instructions_steps_json', 'instruction_images_json',
    'tutorial_video_url', 'external_links_json', 'is_featured', 'sort_priority',
    'scheduled_start_at', 'expires_at', 'status', 'created_at', 'updated_at',
  ],
  task_submissions: [
    'id', 'task_id', 'user_id', 'device_id', 'status', 'reward_paise_locked', 'user_notes',
    'screenshot_proof_urls_json', 'screenshot_perceptual_hash', 'video_proof_url',
    'telegram_chat_id', 'telegram_message_id', 'telegram_file_id', 'telegram_message_link',
    'proof_storage_status', 'proof_file_hash', 'proof_stored_at',
    'pending_ledger_tx_id', 'settlement_ledger_tx_id', 'reviewed_by_admin_id', 'rejection_reason',
    'started_at', 'submitted_at', 'reviewed_at',
  ],
  referrals: [
    'id', 'referrer_user_id', 'referred_user_id', 'referred_device_id', 'referred_ip_subnet',
    'funnel_status', 'referrer_reward_paise', 'referred_welcome_paise', 'ineligibility_reason',
    'settlement_ledger_tx_id', 'created_at', 'qualified_at',
  ],
  reward_rules: ['rule_key', 'config_json', 'is_enabled', 'updated_at'],
  spin_wheel_slices: ['id', 'label', 'reward_paise', 'probability_weight', 'color_hex', 'daily_global_limit', 'sort_order', 'is_active'],
  scratch_card_pools: ['id', 'tier_name', 'min_reward_paise', 'max_reward_paise', 'probability_weight', 'accent_color', 'is_active'],
  user_reward_claims: ['id', 'user_id', 'reward_type', 'claim_day_key', 'amount_paise', 'ledger_tx_id', 'metadata_json', 'created_at'],
  achievements: ['id', 'code', 'title', 'description', 'icon_name', 'milestone_type', 'target_value', 'reward_paise', 'is_active'],
  user_achievements: ['id', 'user_id', 'achievement_id', 'ledger_tx_id', 'claimed_at'],
  gift_codes: [
    'id', 'code', 'title', 'reward_paise', 'total_budget_paise', 'max_redemptions', 'current_redemptions',
    'min_completed_tasks_required', 'require_device_verified', 'expires_at', 'status', 'created_by_admin_id', 'created_at',
  ],
  gift_code_redemptions: ['id', 'gift_code_id', 'user_id', 'device_id', 'reward_paise', 'ledger_tx_id', 'redeemed_at'],
  withdrawal_requests: [
    'id', 'user_id', 'device_id', 'requested_amount_paise', 'platform_fee_paise', 'net_payout_paise',
    'payout_method', 'upi_vpa', 'bank_account_holder', 'bank_account_number_masked', 'bank_ifsc',
    'status', 'lock_ledger_tx_id', 'settlement_ledger_tx_id', 'utr_reference_number',
    'processed_by_admin_id', 'rejection_reason', 'requested_at', 'processed_at',
  ],
  broadcast_campaigns: [
    'id', 'title', 'target_segment', 'message_markdown', 'banner_image_url', 'cta_button_text', 'cta_button_url',
    'total_recipients', 'delivered_count', 'failed_count', 'status', 'created_by_admin_id', 'created_at', 'completed_at',
  ],
  support_tickets: ['id', 'user_id', 'category', 'subject', 'status', 'priority', 'assigned_admin_id', 'created_at', 'updated_at'],
  support_messages: ['id', 'ticket_id', 'sender_type', 'sender_id', 'sender_name', 'message_text', 'attachment_url', 'created_at'],
  error_logs: ['id', 'service_surface', 'severity', 'error_code', 'message', 'stack_trace', 'correlation_id', 'user_id', 'created_at'],
  database_backups: ['id', 'r2_object_key', 'size_bytes', 'row_count_summary_json', 'triggered_by_admin_id', 'created_at'],
};

const SAFE_COLUMN_DEFAULTS = {
  setting_value_json: "'{}'",
  description: "'Migrated setting'",
  updated_at: () => String(Date.now()),
  created_at: () => String(Date.now()),
  last_active_at: () => String(Date.now()),
  first_seen_at: () => String(Date.now()),
  last_seen_at: () => String(Date.now()),
  expires_at: () => String(Date.now() + 86400000),
  email: () => `'migrated_${crypto.randomBytes(4).toString('hex')}@cashvibe.app'`,
  username: () => `'user_${crypto.randomBytes(4).toString('hex')}'`,
  password_hash: "'SETUP_REQUIRED'",
  totp_secret: () => `'${generateRandomBase32Secret(20)}'`,
  totp_enabled: '1',
  role_name: "'SUPPORT_AGENT'",
  is_super_owner: '0',
  permissions_json: "'{}'",
  status: "'ACTIVE'",
  token_hash: () => `'tok_${crypto.randomBytes(8).toString('hex')}'`,
  totp_verified: '0',
  ip_address: "'127.0.0.1'",
  user_agent: "'Migrated Session'",
  admin_id: "'admin_super_owner'",
  admin_username: "'cashbibe@334356'",
  action_type: "'LEGACY_MIGRATION'",
  target_entity_type: "'SYSTEM'",
  telegram_id: () => `'tg_${crypto.randomBytes(5).toString('hex')}'`,
  first_name: "'Earner'",
  referral_code: () => `'CV-${crypto.randomBytes(3).toString('hex').toUpperCase()}'`,
  funnel_stage: "'BOT_STARTED'",
  risk_tier: "'LOW'",
  account_status: "'ACTIVE'",
  device_token_hash: () => `'dtok_${crypto.randomBytes(6).toString('hex')}'`,
  hardware_signature_hash: "'hw_migrated'",
  platform_os: "'Android (Telegram WebView)'",
  screen_geometry: "'412x915'",
  ip_subnet_prefix: "'127.0.0.0/24'",
  relationship_classification: "'PRIMARY_OWNER'",
  event_type: "'PRIMARY_DEVICE_REGISTERED'",
  details_json: "'{}'",
};

/**
 * Inspects an existing SQLite/D1 database and non-destructively repairs any
 * incompatible simplified tables while preserving and migrating 100% of existing rows.
 */
export function inspectAndRepairDatabaseSchema(db, { seedDemoData = true } = {}) {
  db.pragma('foreign_keys = OFF');

  const existingTables = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name)
  );

  const repairedTables = [];

  for (const [tableName, requiredCols] of Object.entries(CANONICAL_TABLE_COLUMNS)) {
    if (!existingTables.has(tableName)) continue;

    const actualCols = db
      .prepare(`PRAGMA table_info(${tableName})`)
      .all()
      .map((c) => c.name);
    const actualColSet = new Set(actualCols);
    const missingCols = requiredCols.filter((c) => !actualColSet.has(c));

    if (missingCols.length > 0) {
      const backupName = `_legacy_backup_${tableName}`;
      // If a backup table doesn't already exist, rename the simplified incompatible table to _legacy_backup_<table>
      if (!existingTables.has(backupName)) {
        db.exec(`ALTER TABLE ${tableName} RENAME TO ${backupName}`);
        existingTables.add(backupName);
        existingTables.delete(tableName);
        repairedTables.push({ tableName, missingCols, backupName });
      }
    }
  }

  // Create all 27 canonical tables, triggers, and indexes
  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'backend/schema.sql'), 'utf8');
  db.exec(schemaSql);
  runMigration0010(db);

  // If any _legacy_backup_<table> exists and contains rows, migrate all compatible data into the canonical table
  const currentAllTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '_legacy_backup_%'")
    .all()
    .map((r) => r.name);

  const migratedRowCounts = {};
  for (const backupName of currentAllTables) {
    const targetTable = backupName.replace(/^_legacy_backup_/, '');
    if (!CANONICAL_TABLE_COLUMNS[targetTable]) continue;

    const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM ${backupName}`).get();
    const rowCount = Number(countRow?.cnt || 0);
    migratedRowCounts[targetTable] = rowCount;

    if (rowCount > 0) {
      const backupCols = db
        .prepare(`PRAGMA table_info(${backupName})`)
        .all()
        .map((c) => c.name);
      const backupColSet = new Set(backupCols);
      const targetInfo = db.prepare(`PRAGMA table_info(${targetTable})`).all();

      const insertCols = [];
      const selectExprs = [];

      for (const colMeta of targetInfo) {
        const colName = colMeta.name;
        if (backupColSet.has(colName)) {
          insertCols.push(colName);
          selectExprs.push(colName);
        } else if (colMeta.notnull === 1 && colMeta.dflt_value === null) {
          insertCols.push(colName);
          const fallback = SAFE_COLUMN_DEFAULTS[colName];
          selectExprs.push(typeof fallback === 'function' ? fallback() : fallback || "''");
        }
      }

      if (insertCols.length > 0) {
        db.exec(
          `INSERT OR IGNORE INTO ${targetTable} (${insertCols.join(', ')}) SELECT ${selectExprs.join(', ')} FROM ${backupName}`
        );
      }
    }
  }

  db.pragma('foreign_keys = ON');

  if (seedDemoData) {
    seedCashVibeDatabase(db);
  }
  runMigration0007(db);
  runMigration0008(db);
  runMigration0009(db);
  runMigration0010(db);

  return { repairedTables, migratedRowCounts };
}

export function getDatabaseHealthReport(db) {
  const existingTables = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name)
  );
  const existingTriggers = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'")
      .all()
      .map((r) => r.name)
  );

  const missingTables = [];
  const incompatibleTables = [];
  const verifiedTables = [];

  for (const [tableName, requiredCols] of Object.entries(CANONICAL_TABLE_COLUMNS)) {
    if (!existingTables.has(tableName)) {
      missingTables.push(tableName);
      continue;
    }
    const actualCols = new Set(
      db
        .prepare(`PRAGMA table_info(${tableName})`)
        .all()
        .map((c) => c.name)
    );
    const missingCols = requiredCols.filter((c) => !actualCols.has(c));
    if (missingCols.length > 0) {
      incompatibleTables.push({ tableName, missingCols });
    } else {
      verifiedTables.push(tableName);
    }
  }

  return {
    healthy: missingTables.length === 0 && incompatibleTables.length === 0,
    totalRequiredTables: Object.keys(CANONICAL_TABLE_COLUMNS).length,
    verifiedTablesCount: verifiedTables.length,
    missingTables,
    incompatibleTables,
    triggersCount: existingTriggers.size,
  };
}

let dbInstance = null;

export function getDb() {
  if (dbInstance) return dbInstance;

  dbInstance = new Database(DB_PATH);
  dbInstance.pragma('journal_mode = WAL');
  dbInstance.pragma('foreign_keys = ON');

  inspectAndRepairDatabaseSchema(dbInstance, {
    seedDemoData: process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true',
  });

  return dbInstance;
}

/**
 * Migration 0010: Private Telegram Proof Storage Architecture
 * - Safely adds telegram_chat_id, telegram_message_id, telegram_file_id,
 *   telegram_message_link, proof_storage_status, proof_file_hash, and proof_stored_at
 *   columns to task_submissions without resetting or deleting existing data.
 * - Ensures zero binary image blobs are stored in D1.
 */
function runMigration0010(db) {
  const safeAddColumn = (table, colDef) => {
    const colName = colDef.split(/\s+/)[0];
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === colName)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef}`);
    }
  };

  safeAddColumn('task_submissions', 'telegram_chat_id TEXT');
  safeAddColumn('task_submissions', 'telegram_message_id INTEGER');
  safeAddColumn('task_submissions', 'telegram_file_id TEXT');
  safeAddColumn('task_submissions', 'telegram_message_link TEXT');
  safeAddColumn('task_submissions', "proof_storage_status TEXT NOT NULL DEFAULT 'STORED'");
  safeAddColumn('task_submissions', 'proof_file_hash TEXT');
  safeAddColumn('task_submissions', 'proof_stored_at INTEGER');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_submissions_telegram_msg
      ON task_submissions(telegram_chat_id, telegram_message_id)
      WHERE telegram_message_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_submissions_proof_hash
      ON task_submissions(proof_file_hash)
      WHERE proof_file_hash IS NOT NULL;
  `);

  // Backfill any legacy seeded submission that lacks a Telegram private channel message link
  const defaultProofChannelId = String(process.env.TELEGRAM_PROOF_CHANNEL_ID || '-1002481920311').trim();
  const cleanChannelNum = defaultProofChannelId.replace(/^-100/, '').replace(/^-/, '');
  db.prepare(`
    UPDATE task_submissions
    SET telegram_chat_id = COALESCE(telegram_chat_id, ?),
        telegram_message_id = COALESCE(telegram_message_id, 101),
        telegram_file_id = COALESCE(telegram_file_id, 'AgACAgUAAxkBAAIBZ2dCashVibeProofSeed101'),
        telegram_message_link = COALESCE(telegram_message_link, ?),
        proof_storage_status = COALESCE(proof_storage_status, 'STORED'),
        proof_stored_at = COALESCE(proof_stored_at, submitted_at),
        screenshot_proof_urls_json = '[]'
    WHERE id = 'sub_seed_01' AND (telegram_message_link IS NULL OR telegram_message_link = '')
  `).run(defaultProofChannelId, `https://t.me/c/${cleanChannelNum}/101`);
}

/**
 * Migration 0009: Production Owner & Security Hardening
 * - Configures permanent Super Owner Telegram ID: 8670903515 (or process.env.SUPER_ADMIN_ID)
 * - Configures Super Owner login identifier: cashbibe@334356 (both email & username columns)
 * - Replaces any legacy static TOTP secret or hardcoded seed password with a cryptographically
 *   random RFC 4648 Base32 TOTP secret and secure setup state (or process.env.ADMIN_INITIAL_PASSWORD if provided).
 */
function runMigration0009(db) {
  const superOwner = db.prepare('SELECT * FROM admin_users WHERE is_super_owner = 1').get();
  const now = Date.now();

  if (superOwner) {
    const hasLegacyStaticTotp =
      !superOwner.totp_secret ||
      superOwner.totp_secret.includes('CASHVIBE_') ||
      !/^[A-Z2-7]{16,}$/.test(superOwner.totp_secret);

    const nextTotpSecret = hasLegacyStaticTotp
      ? generateRandomBase32Secret(20)
      : superOwner.totp_secret;

    // Detect if password_hash is still a legacy 64-char hex PBKDF2 seed hash rather than an scrypt$ hash or setup state
    const isLegacySeedPasswordHash =
      /^[0-9a-f]{64}$/i.test(String(superOwner.password_hash || '')) &&
      !String(superOwner.password_hash || '').startsWith('scrypt$');

    let nextPasswordHash = superOwner.password_hash;
    if (process.env.ADMIN_INITIAL_PASSWORD) {
      nextPasswordHash = hashPassword(process.env.ADMIN_INITIAL_PASSWORD);
    } else if (isLegacySeedPasswordHash) {
      nextPasswordHash = 'SETUP_REQUIRED';
    }

    if (
      superOwner.telegram_id !== SUPER_OWNER_TELEGRAM_ID ||
      superOwner.email !== SUPER_OWNER_LOGIN_ID ||
      superOwner.username !== SUPER_OWNER_LOGIN_ID ||
      hasLegacyStaticTotp ||
      nextPasswordHash !== superOwner.password_hash
    ) {
      db.prepare(`
        UPDATE admin_users
        SET email = ?,
            username = ?,
            telegram_id = ?,
            password_hash = ?,
            totp_secret = ?,
            updated_at = ?
        WHERE is_super_owner = 1
      `).run(
        SUPER_OWNER_LOGIN_ID,
        SUPER_OWNER_LOGIN_ID,
        SUPER_OWNER_TELEGRAM_ID,
        nextPasswordHash,
        nextTotpSecret,
        now
      );

      // Invalidate any old sessions when migrating credentials
      if (isLegacySeedPasswordHash || hasLegacyStaticTotp) {
        db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(superOwner.id);
      }
    }
  }

  // Ensure delegated admin rows also never retain static TOTP secrets or hardcoded seed password hashes
  const delegatedAdmins = db.prepare('SELECT * FROM admin_users WHERE is_super_owner = 0').all();
  for (const adm of delegatedAdmins) {
    const hasLegacyTotp = !adm.totp_secret || adm.totp_secret.includes('CASHVIBE_') || !/^[A-Z2-7]{16,}$/.test(adm.totp_secret);
    const isLegacyHash = /^[0-9a-f]{64}$/i.test(String(adm.password_hash || '')) && !String(adm.password_hash || '').startsWith('scrypt$');
    if (hasLegacyTotp || isLegacyHash) {
      db.prepare(`
        UPDATE admin_users
        SET password_hash = ?,
            totp_secret = ?,
            updated_at = ?
        WHERE id = ?
      `).run(
        isLegacyHash ? 'SETUP_BY_SUPER_OWNER_REQUIRED' : adm.password_hash,
        hasLegacyTotp ? generateRandomBase32Secret(20) : adm.totp_secret,
        now,
        adm.id
      );
    }
  }
}

/**
 * Migration 0008: Production Launch Readiness
 * - Configures exact owner-supplied official Telegram links:
 *   - Support Discussion Group: https://t.me/Cashvibehelp (@Cashvibehelp)
 *   - Official Updates Channel: https://t.me/cashvibeUpdates (@cashvibeUpdates)
 *   - Official Telegram Bot: https://t.me/CashVibeofficialbot (CashVibeofficialbot)
 * - Enforces minReferralsForWithdrawal >= 2 in platform_config
 * - Adds performance indexes for server-side Admin User List search, filter & pagination
 */
function runMigration0008(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_created_at ON users(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_users_last_active ON users(last_active_at DESC);
    CREATE INDEX IF NOT EXISTS idx_users_status_verified ON users(account_status, device_verified, risk_tier);
  `);

  const cfgRow = db.prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'").get();
  if (cfgRow) {
    const current = JSON.parse(cfgRow.setting_value_json || '{}');
    const needsLinkUpdate =
      !current.botUrl ||
      current.botUsername === 'CashVibeOfficialBot' ||
      current.supportGroupUrl === 'https://t.me/CashVibeCommunity' ||
      current.supportGroupUrl === 'https://t.me/CashVibeDiscussion' ||
      current.updatesChannelUrl === 'https://t.me/CashVibeUpdates' ||
      current.minReferralsForWithdrawal === undefined ||
      Number(current.minReferralsForWithdrawal) < 2;

    if (needsLinkUpdate) {
      const updated = {
        ...current,
        appName: 'CashVibe',
        botUsername:
          !current.botUsername || current.botUsername === 'CashVibeOfficialBot'
            ? 'CashVibeofficialbot'
            : current.botUsername,
        botUrl:
          !current.botUrl || current.botUrl.includes('CashVibeOfficialBot')
            ? 'https://t.me/CashVibeofficialbot'
            : current.botUrl,
        mandatoryUpdatesChannel:
          !current.mandatoryUpdatesChannel || current.mandatoryUpdatesChannel === '@CashVibeUpdates'
            ? '@cashvibeUpdates'
            : current.mandatoryUpdatesChannel,
        updatesChannelUrl:
          !current.updatesChannelUrl || current.updatesChannelUrl === 'https://t.me/CashVibeUpdates'
            ? 'https://t.me/cashvibeUpdates'
            : current.updatesChannelUrl,
        mandatoryDiscussionGroup:
          !current.mandatoryDiscussionGroup ||
          current.mandatoryDiscussionGroup === '@CashVibeCommunity' ||
          current.mandatoryDiscussionGroup === '@CashVibeDiscussion'
            ? '@Cashvibehelp'
            : current.mandatoryDiscussionGroup,
        supportGroupUrl:
          !current.supportGroupUrl ||
          current.supportGroupUrl === 'https://t.me/CashVibeCommunity' ||
          current.supportGroupUrl === 'https://t.me/CashVibeDiscussion'
            ? 'https://t.me/Cashvibehelp'
            : current.supportGroupUrl,
        discussionGroupUrl:
          !current.discussionGroupUrl ||
          current.discussionGroupUrl === 'https://t.me/CashVibeCommunity' ||
          current.discussionGroupUrl === 'https://t.me/CashVibeDiscussion'
            ? 'https://t.me/Cashvibehelp'
            : current.discussionGroupUrl,
        minReferralsForWithdrawal: Math.max(2, Math.trunc(Number(current.minReferralsForWithdrawal || 2))),
      };
      db.prepare("UPDATE system_settings SET setting_value_json = ?, updated_at = ? WHERE setting_key = 'platform_config'").run(
        JSON.stringify(updated),
        Date.now()
      );
    }
  }

  // Upgrade any seeded tasks & broadcasts that still point to legacy placeholder Telegram handles
  db.prepare(`
    UPDATE tasks
    SET telegram_invite_link = REPLACE(telegram_invite_link, 'https://t.me/CashVibeUpdates', 'https://t.me/cashvibeUpdates'),
        instructions_steps_json = REPLACE(
          REPLACE(
            REPLACE(
              REPLACE(instructions_steps_json, 'https://t.me/CashVibeUpdates', 'https://t.me/cashvibeUpdates'),
              '@CashVibeUpdates', '@cashvibeUpdates'
            ),
            'https://t.me/CashVibeCommunity', 'https://t.me/Cashvibehelp'
          ),
          '@CashVibeCommunity', '@Cashvibehelp'
        ),
        external_links_json = REPLACE(
          REPLACE(external_links_json, 'https://t.me/CashVibeUpdates', 'https://t.me/cashvibeUpdates'),
          'https://t.me/CashVibeCommunity', 'https://t.me/Cashvibehelp'
        )
    WHERE instructions_steps_json LIKE '%CashVibeUpdates%'
       OR instructions_steps_json LIKE '%CashVibeCommunity%'
       OR external_links_json LIKE '%CashVibeUpdates%'
       OR external_links_json LIKE '%CashVibeCommunity%'
  `).run();

  db.prepare(`
    UPDATE broadcast_campaigns
    SET cta_button_url = REPLACE(cta_button_url, 'https://t.me/CashVibeOfficialBot', 'https://t.me/CashVibeofficialbot')
    WHERE cta_button_url LIKE '%CashVibeOfficialBot%'
  `).run();
}

/**
 * Migration 0007: Non-destructive schema upgrade preserving all existing users, balances, and double-entry ledger records.
 * - Adds strict 1-account-per-device columns & tables (device_security_logs, device_change_requests, primary_owner_user_id)
 * - Upgrades tasks table to support full task builder fields (detailed_description, thumbnail_url, proof_requirement, proof_instructions, per_user_completion_limit, estimated_completion_minutes, and COMPLETED / REJECTED statuses)
 * - Upgrades platform_config with configurable Support Group URL, Updates Channel URL, referral limits, and spin/scratch availability toggles.
 */
function runMigration0007(db) {
  const safeAddColumn = (table, colDef) => {
    const colName = colDef.split(/\s+/)[0];
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === colName)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef}`);
    }
  };

  safeAddColumn('users', 'restriction_reason TEXT');
  safeAddColumn('users', 'restricted_duplicate_of_user_id TEXT');
  safeAddColumn('device_profiles', 'primary_owner_user_id TEXT');

  // Check if tasks table needs upgrade for COMPLETED/REJECTED status check constraint and new columns
  const taskCols = db.prepare('PRAGMA table_info(tasks)').all();
  const hasProofReq = taskCols.some((c) => c.name === 'proof_requirement');

  if (!hasProofReq) {
    db.pragma('foreign_keys = OFF');
    const migrateTasksTx = db.transaction(() => {
      db.exec(`
        CREATE TABLE tasks_v2 (
          id TEXT PRIMARY KEY,
          advertiser_id TEXT REFERENCES advertisers(id),
          title TEXT NOT NULL,
          subtitle TEXT NOT NULL,
          detailed_description TEXT DEFAULT '',
          thumbnail_url TEXT DEFAULT '',
          category TEXT NOT NULL CHECK (
            category IN (
              'TELEGRAM_JOIN',
              'APP_DOWNLOAD',
              'UPI_APPLICATION',
              'GAME_APPLICATION',
              'VIDEO_WATCHING',
              'WEBSITE_OFFER',
              'REGISTRATION',
              'CUSTOM_TASK'
            )
          ),
          verification_type TEXT NOT NULL CHECK (
            verification_type IN ('AUTO_TELEGRAM_JOIN', 'AUTO_TIMER_CHECK', 'MANUAL_SCREENSHOT', 'MANUAL_VIDEO', 'HYBRID_PROOF')
          ),
          proof_requirement TEXT NOT NULL DEFAULT 'PHOTO' CHECK (
            proof_requirement IN ('PHOTO', 'VIDEO', 'BOTH', 'NONE')
          ),
          proof_instructions TEXT DEFAULT '',
          reward_paise INTEGER NOT NULL CHECK (reward_paise > 0),
          total_budget_paise INTEGER NOT NULL CHECK (total_budget_paise >= reward_paise),
          reserved_budget_paise INTEGER NOT NULL DEFAULT 0 CHECK (reserved_budget_paise >= 0),
          spent_budget_paise INTEGER NOT NULL DEFAULT 0 CHECK (spent_budget_paise >= 0),
          max_user_completions INTEGER NOT NULL CHECK (max_user_completions > 0),
          current_completions INTEGER NOT NULL DEFAULT 0 CHECK (current_completions >= 0),
          per_user_completion_limit INTEGER NOT NULL DEFAULT 1 CHECK (per_user_completion_limit >= 1),
          per_device_completion_cap INTEGER NOT NULL DEFAULT 1 CHECK (per_device_completion_cap >= 1),
          estimated_completion_minutes INTEGER NOT NULL DEFAULT 3 CHECK (estimated_completion_minutes >= 1),
          pending_hold_hours INTEGER NOT NULL DEFAULT 0 CHECK (pending_hold_hours >= 0),
          telegram_target_chat_id TEXT,
          telegram_invite_link TEXT,
          bot_admin_verified INTEGER NOT NULL DEFAULT 0 CHECK (bot_admin_verified IN (0, 1)),
          required_watch_seconds INTEGER DEFAULT 0,
          instructions_steps_json TEXT NOT NULL DEFAULT '[]',
          instruction_images_json TEXT NOT NULL DEFAULT '[]',
          tutorial_video_url TEXT,
          external_links_json TEXT NOT NULL DEFAULT '[]',
          is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
          sort_priority INTEGER NOT NULL DEFAULT 100,
          scheduled_start_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (
            status IN ('DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'BUDGET_EXHAUSTED', 'EXPIRED', 'COMPLETED', 'REJECTED')
          ),
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        INSERT INTO tasks_v2 (
          id, advertiser_id, title, subtitle, detailed_description, thumbnail_url,
          category, verification_type, proof_requirement, proof_instructions,
          reward_paise, total_budget_paise, reserved_budget_paise, spent_budget_paise,
          max_user_completions, current_completions, per_user_completion_limit, per_device_completion_cap,
          estimated_completion_minutes, pending_hold_hours, telegram_target_chat_id, telegram_invite_link,
          bot_admin_verified, required_watch_seconds, instructions_steps_json, instruction_images_json,
          tutorial_video_url, external_links_json, is_featured, sort_priority,
          scheduled_start_at, expires_at, status, created_at, updated_at
        )
        SELECT
          id, advertiser_id, title, subtitle,
          subtitle AS detailed_description,
          '/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg' AS thumbnail_url,
          category, verification_type,
          CASE
            WHEN verification_type IN ('AUTO_TELEGRAM_JOIN', 'AUTO_TIMER_CHECK') THEN 'NONE'
            WHEN verification_type = 'MANUAL_VIDEO' THEN 'VIDEO'
            WHEN verification_type = 'HYBRID_PROOF' THEN 'BOTH'
            ELSE 'PHOTO'
          END AS proof_requirement,
          'Upload a clear screenshot or video showing task completion.' AS proof_instructions,
          reward_paise, total_budget_paise, reserved_budget_paise, spent_budget_paise,
          max_user_completions, current_completions, 1, 1,
          3, pending_hold_hours, telegram_target_chat_id, telegram_invite_link,
          bot_admin_verified, required_watch_seconds, instructions_steps_json, instruction_images_json,
          tutorial_video_url, external_links_json, is_featured, sort_priority,
          scheduled_start_at, expires_at, status, created_at, updated_at
        FROM tasks;

        DROP TABLE tasks;
        ALTER TABLE tasks_v2 RENAME TO tasks;
        CREATE INDEX IF NOT EXISTS idx_tasks_discovery ON tasks(status, category, sort_priority ASC, expires_at ASC);
      `);
    });
    migrateTasksTx();
    db.pragma('foreign_keys = ON');
  }

  // Upgrade user_device_sessions CHECK constraint if needed and enforce Strict 1-Account-Per-Device policy on seeded data
  const devPrimary = db.prepare("SELECT * FROM device_profiles WHERE device_id = 'dev_primary_01'").get();
  if (devPrimary && !devPrimary.primary_owner_user_id) {
    const now = Date.now();
    // Set Arjun (usr_arjun_01) as the original primary owner of dev_primary_01
    db.prepare("UPDATE device_profiles SET primary_owner_user_id = 'usr_arjun_01', family_sharing_mode = 0, device_risk_score = 85 WHERE device_id = 'dev_primary_01'").run();
    db.prepare("UPDATE device_profiles SET primary_owner_user_id = 'usr_neha_03' WHERE device_id = 'dev_friend_02'").run();
    db.prepare("UPDATE device_profiles SET primary_owner_user_id = 'usr_kabir_04' WHERE device_id = 'dev_friend_03'").run();

    // Under the new Strict One-Account-Per-Device policy, Sneha (2nd account on dev_primary_01) is placed in REVIEW_HOLD / RESTRICTED without deleting her balance or ledger history
    db.prepare(`
      UPDATE users
      SET account_status = 'REVIEW_HOLD',
          risk_tier = 'RESTRICTED',
          risk_score = 90,
          restriction_reason = 'Strict 1-Account-Per-Device Policy: Device dev_primary_01 is already registered to primary account Arjun Verma (usr_arjun_01).',
          restricted_duplicate_of_user_id = 'usr_arjun_01'
      WHERE id = 'usr_sneha_family_02'
    `).run();

    db.prepare(`
      UPDATE referrals
      SET funnel_status = 'FLAGGED_SUSPICIOUS',
          ineligibility_reason = 'Blocked by Strict 1-Account-Per-Device Policy: Duplicate account detected on primary owner device.'
      WHERE referred_user_id = 'usr_sneha_family_02'
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO device_security_logs (
        id, device_id, user_id, original_owner_user_id, event_type, details_json, ip_address, created_at
      ) VALUES
        ('dlog_seed_01', 'dev_primary_01', 'usr_arjun_01', 'usr_arjun_01', 'PRIMARY_DEVICE_REGISTERED', '{"hardware":"Pixel 8 Adreno 740","status":"ACTIVE_PRIMARY_OWNER"}', '49.36.128.44', ?),
        ('dlog_seed_02', 'dev_primary_01', 'usr_sneha_family_02', 'usr_arjun_01', 'DUPLICATE_ACCOUNT_BLOCKED', '{"reason":"Second account detected on registered device dev_primary_01","action":"SENT_TO_ADMIN_REVIEW_HOLD","primaryAccountPreserved":true}', '49.36.128.44', ?)
    `).run(now - 86400000 * 10, now - 3600000);

    // Seed a sample legitimate phone replacement request for Kabir
    db.prepare(`
      INSERT OR IGNORE INTO device_change_requests (
        id, user_id, old_device_id, new_device_id, new_hardware_signature, new_platform_os, reason, status, created_at
      ) VALUES (
        'dcr_seed_01', 'usr_kabir_04', 'dev_friend_03', 'dev_kabir_oneplus12',
        'hw_sig_oneplus12_snapdragon8gen3', 'Android 15 (OnePlus 12 Telegram WebView)',
        'Upgraded from my old Samsung phone to a new OnePlus 12 handset.', 'PENDING', ?
      )
    `).run(now - 7200000);
  }

  // Ensure platform_config has all new Admin Reward Settings and Support/Updates URLs
  const cfgRow = db.prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'").get();
  if (cfgRow) {
    const current = JSON.parse(cfgRow.setting_value_json);
    if (current.supportGroupUrl === undefined || current.maxReferralsPerUser === undefined) {
      const merged = {
        ...current,
        botUsername: current.botUsername || 'CashVibeofficialbot',
        botUrl: current.botUrl || 'https://t.me/CashVibeofficialbot',
        mandatoryUpdatesChannel: current.mandatoryUpdatesChannel || '@cashvibeUpdates',
        mandatoryDiscussionGroup: current.mandatoryDiscussionGroup || '@Cashvibehelp',
        updatesChannelUrl: current.updatesChannelUrl || 'https://t.me/cashvibeUpdates',
        supportGroupUrl: current.supportGroupUrl || 'https://t.me/Cashvibehelp',
        discussionGroupUrl: current.discussionGroupUrl || 'https://t.me/Cashvibehelp',
        minWithdrawalPaise: current.minWithdrawalPaise ?? 5000,
        referralRewardPaise: current.referralRewardPaise ?? 500,
        referredWelcomeBonusPaise: current.referredWelcomeBonusPaise ?? 250,
        maxReferralsPerUser: current.maxReferralsPerUser ?? 50,
        minReferralsForWithdrawal: Math.max(2, Number(current.minReferralsForWithdrawal ?? 2)),
        requireChannelVerifyForReferral: current.requireChannelVerifyForReferral ?? true,
        requireDeviceVerifyForReferral: current.requireDeviceVerifyForReferral ?? true,
        requireFirstTaskForReferral: current.requireFirstTaskForReferral ?? true,
        blockSameDeviceReferrals: true,
        strictOneAccountPerDevice: true,
        checkinEnabled: current.checkinEnabled ?? true,
        defaultDailyCheckinPaise: current.defaultDailyCheckinPaise ?? 100,
        spinEnabled: current.spinEnabled ?? true,
        dailySpinLimit: current.dailySpinLimit ?? 2,
        weeklySpinLimit: current.weeklySpinLimit ?? 10,
        scratchEnabled: current.scratchEnabled ?? true,
        dailyScratchLimit: current.dailyScratchLimit ?? 2,
        weeklyScratchLimit: current.weeklyScratchLimit ?? 10,
        weeklyLimitsEnabled: current.weeklyLimitsEnabled ?? true,
      };
      db.prepare("UPDATE system_settings SET setting_value_json = ?, updated_at = ? WHERE setting_key = 'platform_config'").run(
        JSON.stringify(merged),
        Date.now()
      );
    }
  }
}

function seedCashVibeDatabase(db) {
  const existingOwner = db.prepare('SELECT id FROM admin_users WHERE is_super_owner = 1').get();
  if (existingOwner) return;

  const now = Date.now();

  // 1. Seed Global System Settings
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (setting_key, setting_value_json, description, updated_by_admin_id, updated_at)
    VALUES (?, ?, ?, 'admin_super_owner', ?)
  `);

  insertSetting.run(
    'platform_config',
    JSON.stringify({
      appName: 'CashVibe',
      botUsername: 'CashVibeofficialbot',
      botUrl: 'https://t.me/CashVibeofficialbot',
      mandatoryUpdatesChannel: '@cashvibeUpdates',
      mandatoryDiscussionGroup: '@Cashvibehelp',
      updatesChannelUrl: 'https://t.me/cashvibeUpdates',
      supportGroupUrl: 'https://t.me/Cashvibehelp',
      discussionGroupUrl: 'https://t.me/Cashvibehelp',
      maintenanceMode: false,
      maintenanceMessage: 'CashVibe is upgrading reward servers. Back in a few minutes!',
      minWithdrawalPaise: 5000, // ₹50.00
      maxDailyWithdrawalPaise: 500000, // ₹5,000.00
      withdrawalFeePaise: 0,
      referralRewardPaise: 500, // ₹5.00
      referredWelcomeBonusPaise: 250, // ₹2.50
      maxReferralsPerUser: 50,
      minReferralsForWithdrawal: 2,
      requireChannelVerifyForReferral: true,
      requireDeviceVerifyForReferral: true,
      requireFirstTaskForReferral: true,
      blockSameDeviceReferrals: true,
      strictOneAccountPerDevice: true,
      checkinEnabled: true,
      defaultDailyCheckinPaise: 100,
      spinEnabled: true,
      dailySpinLimit: 2,
      weeklySpinLimit: 10,
      scratchEnabled: true,
      dailyScratchLimit: 2,
      weeklyScratchLimit: 10,
      weeklyLimitsEnabled: true,
    }),
    'Core platform operational and reward parameters',
    now
  );

  // 2. Seed Immutable Super Owner & Delegated Admins
  const superOwnerPermissions = {
    'analytics.view': true,
    'users.view': true,
    'users.manage': true,
    'users.wallet_adjust': true,
    'tasks.manage': true,
    'advertisers.manage': true,
    'submissions.review': true,
    'withdrawals.view': true,
    'withdrawals.process': true,
    'rewards.configure': true,
    'giftcodes.manage': true,
    'broadcast.send': true,
    'support.manage': true,
    'system.monitor': true,
    'system.configure': true,
    'admins.manage': true,
  };

  const insertAdmin = db.prepare(`
    INSERT INTO admin_users (
      id, email, username, telegram_id, password_hash, totp_secret, totp_enabled,
      role_name, is_super_owner, permissions_json, status, last_login_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'ACTIVE', ?, ?, ?)
  `);

  const initialOwnerPasswordHash = process.env.ADMIN_INITIAL_PASSWORD
    ? hashPassword(process.env.ADMIN_INITIAL_PASSWORD)
    : 'SETUP_REQUIRED';

  insertAdmin.run(
    'admin_super_owner',
    SUPER_OWNER_LOGIN_ID,
    SUPER_OWNER_LOGIN_ID,
    SUPER_OWNER_TELEGRAM_ID,
    initialOwnerPasswordHash,
    generateRandomBase32Secret(20),
    'SUPER_OWNER',
    1,
    JSON.stringify(superOwnerPermissions),
    now,
    now,
    now
  );

  insertAdmin.run(
    'admin_finance_01',
    'treasury@cashvibe.app',
    'priya_treasury',
    '700000002',
    'SETUP_BY_SUPER_OWNER_REQUIRED',
    generateRandomBase32Secret(20),
    'FINANCE_ADMIN',
    0,
    JSON.stringify({
      'analytics.view': true,
      'withdrawals.view': true,
      'withdrawals.process': true,
      'rewards.configure': true,
      'users.view': true,
    }),
    now,
    now,
    now
  );

  insertAdmin.run(
    'admin_moderator_01',
    'moderator@cashvibe.app',
    'rohan_moderator',
    '700000003',
    'SETUP_BY_SUPER_OWNER_REQUIRED',
    generateRandomBase32Secret(20),
    'TASK_MODERATOR',
    0,
    JSON.stringify({
      'tasks.manage': true,
      'submissions.review': true,
      'support.manage': true,
      'users.view': true,
    }),
    now,
    now,
    now
  );

  // 3. Seed System Chart of Accounts (Double-Entry Core)
  const insertSysAccount = db.prepare(`
    INSERT INTO ledger_accounts (
      id, account_code, user_id, account_category, normal_balance_side,
      total_debits_paise, total_credits_paise, current_balance_paise, version, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  insertSysAccount.run('sys_acct_treasury', 'SYS:TREASURY_ASSET', 'PLATFORM_TREASURY_ASSET', 'DEBIT', 50000000, 0, 50000000, now, now);
  insertSysAccount.run('sys_acct_reward_expense', 'SYS:REWARD_EXPENSE_POOL', 'PLATFORM_REWARD_EXPENSE', 'CREDIT', 0, 25000000, 25000000, now, now);
  insertSysAccount.run('sys_acct_fee_revenue', 'SYS:FEE_REVENUE', 'PLATFORM_FEE_REVENUE', 'CREDIT', 0, 0, 0, now, now);
  insertSysAccount.run('adv_acct_fintech_labs', 'ADV:FINTECH_LABS:ESCROW', 'ADVERTISER_ESCROW_LIABILITY', 'CREDIT', 0, 15000000, 15000000, now, now);
  insertSysAccount.run('adv_acct_arcade_studios', 'ADV:ARCADE_STUDIOS:ESCROW', 'ADVERTISER_ESCROW_LIABILITY', 'CREDIT', 0, 10000000, 10000000, now, now);

  // 4. Seed Advertisers
  const insertAdvertiser = db.prepare(`
    INSERT INTO advertisers (
      id, company_name, contact_person, contact_email, escrow_account_id,
      total_deposited_paise, allocated_budget_paise, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
  `);

  insertAdvertiser.run('adv_01', 'BharatPay UPI & NeoBank Labs', 'Vikram Mehta', 'campaigns@bharatpay.in', 'adv_acct_fintech_labs', 15000000, 8500000, now);
  insertAdvertiser.run('adv_02', 'NovaPlay Gaming & Web3 Studios', 'Ananya Sharma', 'growth@novaplay.gg', 'adv_acct_arcade_studios', 10000000, 6000000, now);

  // 5. Seed Devices & Users
  const insertDevice = db.prepare(`
    INSERT INTO device_profiles (
      device_id, device_token_hash, hardware_signature_hash, platform_os, screen_geometry,
      webgl_renderer_hash, linked_account_count, family_sharing_mode, device_risk_score, first_seen_at, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertDevice.run('dev_primary_01', 'tok_hash_arjun_pixel8', 'hw_sig_pixel8_adreno740', 'Android 15 (Telegram WebView)', '412x915@2.625x', 'gpu_adreno_740_v1', 2, 0, 85, now - 86400000 * 12, now);
  insertDevice.run('dev_friend_02', 'tok_hash_neha_iphone15', 'hw_sig_iphone15_applegpu', 'iOS 18.2 (Telegram WebView)', '393x852@3x', 'gpu_apple_a16', 1, 0, 8, now - 86400000 * 6, now);
  insertDevice.run('dev_friend_03', 'tok_hash_kabir_samsung', 'hw_sig_s24_mali', 'Android 14 (Telegram WebView)', '384x854@2.8x', 'gpu_immortalis_g720', 1, 0, 12, now - 86400000 * 3, now);

  const insertUser = db.prepare(`
    INSERT INTO users (
      id, telegram_id, username, first_name, last_name, language_code, is_telegram_premium,
      avatar_url, referral_code, referred_by_user_id, funnel_stage,
      discussion_group_verified, updates_channel_verified, device_verified, primary_device_id,
      risk_score, risk_tier, account_status, checkin_streak_days, last_checkin_date, created_at, last_active_at
    ) VALUES (?, ?, ?, ?, ?, 'en', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run('usr_arjun_01', '819204511', 'arjun_vibe', 'Arjun', 'Verma', 1, 'CV-ARJUN99', null, 'ACTIVE_EARNER', 1, 1, 1, 'dev_primary_01', 10, 'LOW', 'ACTIVE', 4, '2026-12-03', now - 86400000 * 12, now);
  insertUser.run('usr_sneha_family_02', '819204599', 'sneha_verma', 'Sneha', 'Verma', 0, 'CV-SNEHA22', 'usr_arjun_01', 'ACTIVE_EARNER', 1, 1, 1, 'dev_primary_01', 90, 'RESTRICTED', 'REVIEW_HOLD', 2, '2026-12-03', now - 86400000 * 8, now - 3600000);
  insertUser.run('usr_neha_03', '918273645', 'neha_kapoor', 'Neha', 'Kapoor', 1, 'CV-NEHA77', 'usr_arjun_01', 'ACTIVE_EARNER', 1, 1, 1, 'dev_friend_02', 8, 'LOW', 'ACTIVE', 6, '2026-12-04', now - 86400000 * 6, now - 1800000);
  insertUser.run('usr_kabir_04', '998877665', 'kabir_plays', 'Kabir', 'Singh', 0, 'CV-KABIR11', 'usr_arjun_01', 'DEVICE_VERIFIED', 1, 1, 1, 'dev_friend_03', 12, 'LOW', 'ACTIVE', 1, '2026-12-04', now - 86400000 * 2, now - 7200000);

  for (const uid of ['usr_arjun_01', 'usr_sneha_family_02', 'usr_neha_03', 'usr_kabir_04']) {
    ensureUserLedgerAccounts(db, uid, now);
  }

  const insertSession = db.prepare(`
    INSERT INTO user_device_sessions (
      id, user_id, device_id, ip_address, ip_subnet_prefix, asn_number,
      is_datacenter_ip, relationship_classification, session_risk_score, created_at, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `);

  insertSession.run('sess_01', 'usr_arjun_01', 'dev_primary_01', '49.36.128.44', '49.36.128.0/24', 'AS55836 Reliance Jio', 'PRIMARY_OWNER', 10, now - 86400000 * 12, now);
  insertSession.run('sess_02', 'usr_sneha_family_02', 'dev_primary_01', '49.36.128.44', '49.36.128.0/24', 'AS55836 Reliance Jio', 'SUSPICIOUS_MULTI_ACCOUNT', 90, now - 86400000 * 8, now);
  insertSession.run('sess_03', 'usr_neha_03', 'dev_friend_02', '106.210.44.19', '106.210.44.0/24', 'AS24560 Bharti Airtel', 'PRIMARY_OWNER', 8, now - 86400000 * 6, now);
  insertSession.run('sess_04', 'usr_kabir_04', 'dev_friend_03', '157.48.91.102', '157.48.91.0/24', 'AS55836 Reliance Jio', 'PRIMARY_OWNER', 12, now - 86400000 * 2, now);

  // 6. Seed 8 Vibrant Multi-Category Tasks
  const insertTask = db.prepare(`
    INSERT INTO tasks (
      id, advertiser_id, title, subtitle, category, verification_type,
      reward_paise, total_budget_paise, reserved_budget_paise, spent_budget_paise,
      max_user_completions, current_completions, per_device_completion_cap, pending_hold_hours,
      telegram_target_chat_id, telegram_invite_link, bot_admin_verified, required_watch_seconds,
      instructions_steps_json, instruction_images_json, tutorial_video_url, external_links_json,
      is_featured, sort_priority, scheduled_start_at, expires_at, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
  `);

  insertTask.run(
    'task_tg_join_01',
    'adv_01',
    'Join CashVibe VIP Deals & Flash Drops Channel',
    'Instant auto-membership verification via CashVibe Bot',
    'TELEGRAM_JOIN',
    'AUTO_TELEGRAM_JOIN',
    400,
    200000,
    0,
    40000,
    500,
    100,
    1,
    0,
    '@CashVibeFlashDeals',
    'https://t.me/cashvibeUpdates',
    1,
    0,
    JSON.stringify([
      {
        stepNumber: 1,
        title: 'Open Official Channel',
        instructionText: 'Tap the official Telegram channel invite button below.',
        linkLabel: 'Open @cashvibeUpdates',
        linkUrl: 'https://t.me/cashvibeUpdates',
        imageUrl: '/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg',
      },
      {
        stepNumber: 2,
        title: 'Verify Membership Instantly',
        instructionText: 'Join the channel and tap Verify Membership to receive ₹4.00 right into your Available Wallet.',
      },
    ]),
    JSON.stringify(['/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg']),
    null,
    JSON.stringify([{ label: 'Open Telegram Channel', url: 'https://t.me/cashvibeUpdates' }]),
    1,
    10,
    now - 86400000,
    now + 86400000 * 30,
    now,
    now
  );

  insertTask.run(
    'task_upi_02',
    'adv_01',
    'BharatPay UPI Lite — Link Bank & Send ₹1 Test Transfer',
    'High-payout fintech offer with fast screenshot verification',
    'UPI_APPLICATION',
    'MANUAL_SCREENSHOT',
    3500,
    3500000,
    7000,
    350000,
    1000,
    100,
    1,
    12,
    null,
    null,
    0,
    0,
    JSON.stringify([
      {
        stepNumber: 1,
        title: 'Install BharatPay App',
        instructionText: 'Download the BharatPay UPI app using the official tracking link.',
        linkLabel: 'Download BharatPay',
        linkUrl: 'https://play.google.com/store',
      },
      {
        stepNumber: 2,
        title: 'Activate UPI Lite & Transfer ₹1',
        instructionText: 'Register with your mobile number, enable UPI Lite, and send a ₹1 test transfer.',
      },
      {
        stepNumber: 3,
        title: 'Upload Screenshot Proof',
        instructionText: 'Upload your payment success screenshot showing the UTR to unlock ₹35.00.',
        imageUrl: '/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg',
      },
    ]),
    JSON.stringify(['/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg']),
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    JSON.stringify([{ label: 'Download BharatPay on Google Play', url: 'https://play.google.com/store' }]),
    1,
    20,
    now - 86400000,
    now + 86400000 * 14,
    now,
    now
  );

  insertTask.run(
    'task_app_03',
    'adv_01',
    'QuickCart Express — Install & Browse 3 Deals',
    'Simple 2-minute install & screenshot task',
    'APP_DOWNLOAD',
    'MANUAL_SCREENSHOT',
    1800,
    1800000,
    0,
    180000,
    1000,
    100,
    1,
    0,
    null,
    null,
    0,
    0,
    JSON.stringify([
      { stepNumber: 1, title: 'Install QuickCart Express', instructionText: 'Install QuickCart Express from the partner link.', linkLabel: 'Install App', linkUrl: 'https://play.google.com/store' },
      { stepNumber: 2, title: 'Capture Wishlist Screenshot', instructionText: 'Add any 3 items to your wishlist and upload the screenshot.' },
    ]),
    JSON.stringify(['/src/assets/images/cashvibe_spin_scratch_banner_1796442005849.jpg']),
    null,
    JSON.stringify([{ label: 'Install QuickCart Express', url: 'https://play.google.com/store' }]),
    1,
    30,
    now - 86400000,
    now + 86400000 * 20,
    now,
    now
  );

  insertTask.run(
    'task_game_04',
    'adv_02',
    'NovaRacer 3D — Reach Garage Level 3',
    'Play 5 minutes, unlock the Turbo Coupe & upload photo/video proof',
    'GAME_APPLICATION',
    'HYBRID_PROOF',
    4500,
    4500000,
    0,
    225000,
    1000,
    50,
    1,
    0,
    null,
    null,
    0,
    0,
    JSON.stringify([
      { stepNumber: 1, title: 'Download NovaRacer 3D', instructionText: 'Install NovaRacer 3D from the official studio link.', linkLabel: 'Play NovaRacer 3D', linkUrl: 'https://novaplay.gg' },
      { stepNumber: 2, title: 'Upgrade to Garage Level 3', instructionText: 'Complete the tutorial race and upgrade your car to Level 3.' },
      { stepNumber: 3, title: 'Submit Photo & Video Proof', instructionText: 'Upload your Level 3 garage screenshot and clip.' },
    ]),
    JSON.stringify(['/src/assets/images/cashvibe_spin_scratch_banner_1796442005849.jpg']),
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    JSON.stringify([{ label: 'Play NovaRacer 3D', url: 'https://novaplay.gg' }]),
    1,
    40,
    now - 86400000,
    now + 86400000 * 25,
    now,
    now
  );

  insertTask.run(
    'task_video_05',
    'adv_02',
    'Watch CashVibe Security & Instant UPI Payout Guide',
    '15-second verified watch timer with instant automatic credit',
    'VIDEO_WATCHING',
    'AUTO_TIMER_CHECK',
    300,
    300000,
    0,
    30000,
    1000,
    100,
    1,
    0,
    null,
    null,
    0,
    15,
    JSON.stringify([
      { stepNumber: 1, title: 'Watch Tutorial Video', instructionText: 'Tap Play Tutorial and run the verified watch timer.' },
      { stepNumber: 2, title: 'Claim Instant Reward', instructionText: 'Tap Claim Reward once the countdown completes.' },
    ]),
    JSON.stringify(['/src/assets/images/cashvibe_browser_gate_hero_1796442004499.jpg']),
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    JSON.stringify([{ label: 'Watch Partner Showcase', url: 'https://t.me/cashvibeUpdates' }]),
    0,
    50,
    now - 86400000,
    now + 86400000 * 30,
    now,
    now
  );

  insertTask.run(
    'task_web_06',
    'adv_01',
    'Compare 2 Zero-Fee Credit Cards on FinCompare Portal',
    'Interactive web exploration with timer verification',
    'WEBSITE_OFFER',
    'AUTO_TIMER_CHECK',
    600,
    600000,
    0,
    60000,
    1000,
    100,
    1,
    0,
    null,
    null,
    0,
    10,
    JSON.stringify([
      { stepNumber: 1, title: 'Explore FinCompare Portal', instructionText: 'Open the partner portal and compare any 2 zero-fee cards.', linkLabel: 'Open FinCompare', linkUrl: 'https://t.me/cashvibeUpdates' },
    ]),
    JSON.stringify([]),
    null,
    JSON.stringify([{ label: 'Open FinCompare Portal', url: 'https://t.me/cashvibeUpdates' }]),
    0,
    60,
    now - 86400000,
    now + 86400000 * 20,
    now,
    now
  );

  insertTask.run(
    'task_reg_07',
    'adv_02',
    'Create a Free Creator Profile on PixelCraft Studio',
    'Verify email & upload profile dashboard screenshot',
    'REGISTRATION',
    'MANUAL_SCREENSHOT',
    2200,
    2200000,
    0,
    110000,
    1000,
    50,
    1,
    0,
    null,
    null,
    0,
    0,
    JSON.stringify([
      { stepNumber: 1, title: 'Register Creator Profile', instructionText: 'Create a free account on PixelCraft Studio and verify email.' },
      { stepNumber: 2, title: 'Submit Dashboard Screenshot', instructionText: 'Upload a screenshot of your welcome dashboard.' },
    ]),
    JSON.stringify([]),
    null,
    JSON.stringify([{ label: 'Register on PixelCraft', url: 'https://t.me/cashvibeUpdates' }]),
    0,
    70,
    now - 86400000,
    now + 86400000 * 25,
    now,
    now
  );

  insertTask.run(
    'task_custom_08',
    'adv_02',
    'Share Your CashVibe Payout Feedback in Community Poll',
    'Post your review & submit proof screenshot',
    'CUSTOM_TASK',
    'MANUAL_SCREENSHOT',
    1000,
    1000000,
    0,
    50000,
    1000,
    50,
    1,
    0,
    null,
    null,
    0,
    0,
    JSON.stringify([
      { stepNumber: 1, title: 'Vote in Community Poll', instructionText: 'Open @Cashvibehelp and share your favorite task category.', linkLabel: 'Open @Cashvibehelp', linkUrl: 'https://t.me/Cashvibehelp' },
    ]),
    JSON.stringify([]),
    null,
    JSON.stringify([{ label: 'Open Community Poll', url: 'https://t.me/Cashvibehelp' }]),
    0,
    80,
    now - 86400000,
    now + 86400000 * 30,
    now,
    now
  );

  // 7. Seed Double-Entry Ledger Transactions
  postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:arjun:task_approved_01',
    transactionType: 'TASK_REWARD_SETTLEMENT',
    userId: 'usr_arjun_01',
    referenceType: 'TASK',
    referenceId: 'task_game_04',
    description: 'NovaRacer 3D Level 3 Reward Approved',
    createdBy: 'admin_super_owner',
    entries: [
      { accountId: 'adv_acct_arcade_studios', entrySide: 'DEBIT', amountPaise: 4500 },
      { accountId: 'acct_avail_usr_arjun_01', entrySide: 'CREDIT', amountPaise: 4500, userId: 'usr_arjun_01' },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: 4500, withdrawnDeltaPaise: 0 },
  });

  postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:arjun:checkin_bundle',
    transactionType: 'DAILY_CHECKIN_REWARD',
    userId: 'usr_arjun_01',
    referenceType: 'CHECKIN',
    referenceId: 'streak_day_4',
    description: '4-Day Check-In Streak Cumulative Bonus',
    createdBy: 'SYSTEM',
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: 1200 },
      { accountId: 'acct_avail_usr_arjun_01', entrySide: 'CREDIT', amountPaise: 1200, userId: 'usr_arjun_01' },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: 1200, withdrawnDeltaPaise: 0 },
  });

  const refTx = postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:arjun:referral_neha',
    transactionType: 'REFERRAL_REWARD',
    userId: 'usr_arjun_01',
    referenceType: 'REFERRAL',
    referenceId: 'ref_neha_03',
    description: 'Qualified Referral Bonus — Friend Neha Kapoor completed 1st task',
    createdBy: 'SYSTEM',
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: 500 },
      { accountId: 'acct_avail_usr_arjun_01', entrySide: 'CREDIT', amountPaise: 500, userId: 'usr_arjun_01' },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: 500, withdrawnDeltaPaise: 0 },
  });

  postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:arjun:spin_jackpot',
    transactionType: 'SPIN_WHEEL_REWARD',
    userId: 'usr_arjun_01',
    referenceType: 'SPIN_WHEEL',
    referenceId: 'spin_seed_01',
    description: 'CashVibe Lucky Wheel — Royal Purple Jackpot Slice',
    createdBy: 'SYSTEM',
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: 2500 },
      { accountId: 'acct_avail_usr_arjun_01', entrySide: 'CREDIT', amountPaise: 2500, userId: 'usr_arjun_01' },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: 2500, withdrawnDeltaPaise: 0 },
  });

  const pendingSubTx = postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:arjun:sub_pending_upi',
    transactionType: 'TASK_PENDING_ESCROW',
    userId: 'usr_arjun_01',
    referenceType: 'TASK_SUBMISSION',
    referenceId: 'sub_seed_01',
    description: 'Pending Escrow: BharatPay UPI Lite Proof Under Review',
    createdBy: 'usr_arjun_01',
    entries: [
      { accountId: 'adv_acct_fintech_labs', entrySide: 'DEBIT', amountPaise: 3500 },
      { accountId: 'acct_pend_usr_arjun_01', entrySide: 'CREDIT', amountPaise: 3500, userId: 'usr_arjun_01' },
    ],
  });

  const seedProofChannelId = String(process.env.TELEGRAM_PROOF_CHANNEL_ID || '-1002481920311').trim();
  const seedCleanChannelNum = seedProofChannelId.replace(/^-100/, '').replace(/^-/, '');

  db.prepare(`
    INSERT INTO task_submissions (
      id, task_id, user_id, device_id, status, reward_paise_locked, user_notes,
      screenshot_proof_urls_json, screenshot_perceptual_hash, video_proof_url,
      telegram_chat_id, telegram_message_id, telegram_file_id, telegram_message_link,
      proof_storage_status, proof_file_hash, proof_stored_at,
      pending_ledger_tx_id, settlement_ledger_tx_id, reviewed_by_admin_id, rejection_reason,
      started_at, submitted_at, reviewed_at
    ) VALUES (?, 'task_upi_02', 'usr_arjun_01', 'dev_primary_01', 'PENDING_APPROVAL', 3500, ?, '[]', 'dhash_9f8e7d6c5b4a', NULL, ?, 101, 'AgACAgUAAxkBAAIBZ2dCashVibeProofSeed101', ?, 'STORED', 'sha256_seed_proof_101', ?, ?, NULL, NULL, NULL, ?, ?, NULL)
  `).run(
    'sub_seed_01',
    'Completed ₹1 UPI Lite transfer to merchant QR. UTR: 633819204411.',
    seedProofChannelId,
    `https://t.me/c/${seedCleanChannelNum}/101`,
    now - 3600000,
    pendingSubTx.transaction.id,
    now - 7200000,
    now - 3600000
  );

  postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:neha:earnings',
    transactionType: 'TASK_REWARD_SETTLEMENT',
    userId: 'usr_neha_03',
    referenceType: 'TASK',
    referenceId: 'task_upi_02',
    description: 'Approved UPI & Game Tasks Bundle',
    createdBy: 'admin_super_owner',
    entries: [
      { accountId: 'adv_acct_fintech_labs', entrySide: 'DEBIT', amountPaise: 6800 },
      { accountId: 'acct_avail_usr_neha_03', entrySide: 'CREDIT', amountPaise: 6800, userId: 'usr_neha_03' },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: 6800, withdrawnDeltaPaise: 0 },
  });

  const nehaWithdrawLockTx = postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:neha:withdraw_lock_01',
    transactionType: 'WITHDRAWAL_LOCK',
    userId: 'usr_neha_03',
    referenceType: 'WITHDRAWAL',
    referenceId: 'wd_seed_01',
    description: 'UPI Withdrawal Request Locked in Clearing (nehakapoor@okaxis)',
    createdBy: 'usr_neha_03',
    entries: [
      { accountId: 'acct_avail_usr_neha_03', entrySide: 'DEBIT', amountPaise: 5000, userId: 'usr_neha_03' },
      { accountId: 'acct_clear_usr_neha_03', entrySide: 'CREDIT', amountPaise: 5000, userId: 'usr_neha_03' },
    ],
  });

  db.prepare(`
    INSERT INTO withdrawal_requests (
      id, user_id, device_id, requested_amount_paise, platform_fee_paise, net_payout_paise,
      payout_method, upi_vpa, bank_account_holder, bank_account_number_masked, bank_ifsc,
      status, lock_ledger_tx_id, settlement_ledger_tx_id, utr_reference_number,
      processed_by_admin_id, rejection_reason, requested_at, processed_at
    ) VALUES (
      'wd_seed_01', 'usr_neha_03', 'dev_friend_02', 5000, 0, 5000,
      'UPI_ID', 'nehakapoor@okaxis', NULL, NULL, NULL,
      'PENDING', ?, NULL, NULL, NULL, NULL, ?, NULL
    )
  `).run(nehaWithdrawLockTx.transaction.id, now - 1800000);

  postDoubleEntryTransaction(db, {
    idempotencyKey: 'seed:sneha:earnings',
    transactionType: 'DAILY_CHECKIN_REWARD',
    userId: 'usr_sneha_family_02',
    referenceType: 'CHECKIN',
    referenceId: 'streak_day_2',
    description: 'Prior Check-in Balance (Preserved During Duplicate Device Hold)',
    createdBy: 'SYSTEM',
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: 1400 },
      { accountId: 'acct_avail_usr_sneha_family_02', entrySide: 'CREDIT', amountPaise: 1400, userId: 'usr_sneha_family_02' },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: 1400, withdrawnDeltaPaise: 0 },
  });

  // 8. Seed Referral Funnel Rows
  const insertReferral = db.prepare(`
    INSERT INTO referrals (
      id, referrer_user_id, referred_user_id, referred_device_id, referred_ip_subnet,
      funnel_status, referrer_reward_paise, referred_welcome_paise, ineligibility_reason,
      settlement_ledger_tx_id, created_at, qualified_at
    ) VALUES (?, 'usr_arjun_01', ?, ?, ?, ?, 500, 250, ?, ?, ?, ?)
  `);

  insertReferral.run('ref_neha_03', 'usr_neha_03', 'dev_friend_02', '106.210.44.0/24', 'REWARD_SETTLED', null, refTx.transaction.id, now - 86400000 * 6, now - 86400000 * 5);
  insertReferral.run('ref_kabir_04', 'usr_kabir_04', 'dev_friend_03', '157.48.91.0/24', 'DEVICE_VERIFIED', 'Awaiting friend to complete 1st approved task to unlock ₹5.00 referral bonus.', null, now - 86400000 * 2, null);
  insertReferral.run('ref_sneha_family_02', 'usr_sneha_family_02', 'dev_primary_01', '49.36.128.0/24', 'FLAGGED_SUSPICIOUS', 'Blocked by Strict 1-Account-Per-Device Policy: Duplicate account detected on primary owner device.', null, now - 86400000 * 8, null);

  // 9. Seed Configurable Reward Rules, Spin Wheel Slices (totaling 100%), Scratch Pools (totaling 100%), Gift Codes & Achievements
  const insertRule = db.prepare(`
    INSERT INTO reward_rules (rule_key, config_json, is_enabled, updated_at)
    VALUES (?, ?, 1, ?)
  `);

  insertRule.run(
    'daily_checkin_ladder',
    JSON.stringify({
      days: [
        { day: 1, rewardPaise: 100, label: '₹1.00' },
        { day: 2, rewardPaise: 150, label: '₹1.50' },
        { day: 3, rewardPaise: 200, label: '₹2.00' },
        { day: 4, rewardPaise: 250, label: '₹2.50' },
        { day: 5, rewardPaise: 300, label: '₹3.00' },
        { day: 6, rewardPaise: 400, label: '₹4.00' },
        { day: 7, rewardPaise: 1000, label: '₹10.00 Mega Chest' },
      ],
    }),
    now
  );

  const insertSlice = db.prepare(`
    INSERT INTO spin_wheel_slices (id, label, reward_paise, probability_weight, color_hex, daily_global_limit, sort_order, is_active)
    VALUES (?, ?, ?, ?, ?, NULL, ?, 1)
  `);

  // Probabilities sum to 35 + 30 + 20 + 10 + 4 + 1 = 100%
  insertSlice.run('slice_1', '₹0.50 Spark', 50, 35, '#10B981', 1);
  insertSlice.run('slice_2', '₹1.00 Boost', 100, 30, '#3B82F6', 2);
  insertSlice.run('slice_3', '₹2.50 Gem', 250, 20, '#8B5CF6', 3);
  insertSlice.run('slice_4', '₹5.00 Star', 500, 10, '#F59E0B', 4);
  insertSlice.run('slice_5', '₹10.00 Crown', 1000, 4, '#EC4899', 5);
  insertSlice.run('slice_6', '₹25.00 Jackpot', 2500, 1, '#D97706', 6);

  const insertScratch = db.prepare(`
    INSERT INTO scratch_card_pools (id, tier_name, min_reward_paise, max_reward_paise, probability_weight, accent_color, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);

  // Probabilities sum to 65 + 28 + 7 = 100%
  insertScratch.run('scratch_emerald', 'Emerald Scratch', 100, 300, 65, '#10B981');
  insertScratch.run('scratch_royal', 'Royal Purple Scratch', 300, 750, 28, '#8B5CF6');
  insertScratch.run('scratch_gold', 'Radiant Gold Jackpot', 800, 2000, 7, '#F59E0B');

  // Seed historical reward claims so Check-in History and Spin & Scratch History tabs have rich initial records
  const insertClaim = db.prepare(`
    INSERT OR IGNORE INTO user_reward_claims (id, user_id, reward_type, claim_day_key, amount_paise, ledger_tx_id, metadata_json, created_at)
    VALUES (?, 'usr_arjun_01', ?, ?, ?, NULL, ?, ?)
  `);
  insertClaim.run('clm_seed_chk_1', 'DAILY_CHECKIN', '2026-12-01', 100, JSON.stringify({ streakDay: 1 }), now - 86400000 * 3);
  insertClaim.run('clm_seed_chk_2', 'DAILY_CHECKIN', '2026-12-02', 150, JSON.stringify({ streakDay: 2 }), now - 86400000 * 2);
  insertClaim.run('clm_seed_chk_3', 'DAILY_CHECKIN', '2026-12-03', 200, JSON.stringify({ streakDay: 3 }), now - 86400000 * 1);
  insertClaim.run('clm_seed_spn_1', 'DAILY_SPIN', '2026-12-03_spin_1', 2500, JSON.stringify({ label: '₹25.00 Jackpot' }), now - 86400000 * 1);
  insertClaim.run('clm_seed_scr_1', 'SCRATCH_CARD', '2026-12-03_scratch_1', 250, JSON.stringify({ tierName: 'Emerald Scratch' }), now - 43200000);

  const insertGiftCode = db.prepare(`
    INSERT INTO gift_codes (
      id, code, title, reward_paise, total_budget_paise, max_redemptions, current_redemptions,
      min_completed_tasks_required, require_device_verified, expires_at, status, created_by_admin_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, ?, 'ACTIVE', 'admin_super_owner', ?)
  `);

  insertGiftCode.run('gift_welcome_01', 'CASHVIBE2026', 'Official CashVibe Launch Drop', 500, 500000, 1000, 0, now + 86400000 * 30, now);
  insertGiftCode.run('gift_vip_02', 'VIBEGOLD10', 'VIP Earner ₹10 Booster Code', 1000, 200000, 200, 1, now + 86400000 * 14, now);

  const insertAchievement = db.prepare(`
    INSERT INTO achievements (id, code, title, description, icon_name, milestone_type, target_value, reward_paise, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  insertAchievement.run('ach_01', 'FIRST_EARN', 'First Vibe Earner', 'Earn at least ₹10.00 in lifetime verified rewards', 'Sparkles', 'EARNINGS_PAISE', 1000, 200);
  insertAchievement.run('ach_02', 'STREAK_3', '3-Day Streak Champion', 'Maintain a 3-day daily check-in streak', 'Flame', 'CHECKIN_STREAK', 3, 300);
  insertAchievement.run('ach_03', 'SQUAD_LEADER', 'First Verified Referral', 'Refer 1 friend who completes their first task', 'Users', 'REFERRALS_QUALIFIED', 1, 500);
  insertAchievement.run('ach_04', 'PRO_EARNER', '₹100 Club Milestone', 'Cross ₹100.00 in lifetime earnings', 'Trophy', 'EARNINGS_PAISE', 10000, 1000);

  db.prepare(`
    INSERT INTO broadcast_campaigns (
      id, title, target_segment, message_markdown, banner_image_url, cta_button_text, cta_button_url,
      total_recipients, delivered_count, failed_count, status, created_by_admin_id, created_at, completed_at
    ) VALUES (
      'bc_seed_01', 'CashVibe Launch Bonus & Gift Code Drop', 'ALL_USERS',
      '🎉 *Welcome to CashVibe!* Redeem code CASHVIBE2026 inside the Mini App for an instant ₹5.00 wallet credit!',
      '/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg',
      'Open CashVibe Mini App', 'https://t.me/CashVibeofficialbot/app',
      4, 4, 0, 'COMPLETED', 'admin_super_owner', ?, ?
    )
  `).run(now - 86400000, now - 86390000);

  db.prepare(`
    INSERT INTO admin_audit_logs (
      id, admin_id, admin_username, action_type, target_entity_type, target_entity_id,
      before_state_json, after_state_json, ip_address, created_at
    ) VALUES (
      'audit_seed_01', 'admin_super_owner', 'dipak_super_owner', 'SYSTEM_BOOTSTRAP',
      'PLATFORM', 'CashVibe_v1', NULL,
      '{"status":"INITIALIZED","ledgerMode":"DOUBLE_ENTRY_PAISE","superOwnerProtected":true}',
      '127.0.0.1', ?
    )
  `).run(now);
}
