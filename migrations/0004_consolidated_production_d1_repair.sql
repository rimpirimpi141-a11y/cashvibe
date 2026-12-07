-- ============================================================================
-- CashVibe — Migration 0004: Consolidated Non-Destructive Production D1 Repair
-- Target Database : cashvibe-db (Binding: D1_DB, ID: 0692fa7a-b07a-427f-abee-8e4425e559ed)
-- Engine          : Cloudflare D1 (Distributed SQLite)
-- Purpose         :
--   1. Non-destructively archives the 8 pre-existing simplified tables in
--      cashvibe-db (system_settings, admin_users, admin_sessions,
--      admin_audit_logs, users, device_profiles, user_device_sessions,
--      device_security_logs) by renaming them to `_legacy_backup_<table>`
--      rather than blindly dropping them. Any rows that might exist are 100%
--      preserved.
--   2. Creates all 27 canonical production tables matching backend/schema.sql,
--      backend/ledger.js, backend/api.js, and backend/db.js down to every
--      column name, foreign key, and CHECK constraint (fixing all schema
--      mismatches present in 0001_initial_schema.sql).
--   3. Creates all 8 database triggers (Super Owner immutability, Audit Log
--      immutability, and Double-Entry Ledger Transaction/Entry immutability)
--      and all production indexes.
--   4. Seeds ONLY genuine production bootstrap rows (platform_config with
--      official links @CashVibeofficialbot / @cashvibeUpdates / @Cashvibehelp,
--      Super Owner Telegram ID 8670903515 & Login ID cashbibe@334356 in
--      SETUP_REQUIRED state, system chart of accounts, check-in ladder,
--      spin slices, scratch pools, and achievement milestones). Zero fake
--      demo users or fake task submissions are seeded.
-- ============================================================================

PRAGMA foreign_keys = OFF;

-- ============================================================================
-- STEP 1: NON-DESTRUCTIVE ARCHIVAL OF THE 8 PRE-EXISTING SIMPLIFIED TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS system_settings (setting_key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS admin_users (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS admin_sessions (session_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS admin_audit_logs (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS device_profiles (device_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS user_device_sessions (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS device_security_logs (id TEXT PRIMARY KEY);

ALTER TABLE system_settings RENAME TO _legacy_backup_system_settings;
ALTER TABLE admin_users RENAME TO _legacy_backup_admin_users;
ALTER TABLE admin_sessions RENAME TO _legacy_backup_admin_sessions;
ALTER TABLE admin_audit_logs RENAME TO _legacy_backup_admin_audit_logs;
ALTER TABLE users RENAME TO _legacy_backup_users;
ALTER TABLE device_profiles RENAME TO _legacy_backup_device_profiles;
ALTER TABLE user_device_sessions RENAME TO _legacy_backup_user_device_sessions;
ALTER TABLE device_security_logs RENAME TO _legacy_backup_device_security_logs;

-- ============================================================================
-- STEP 2: FULL CANONICAL PRODUCTION SCHEMA (ALL 27 TABLES)
-- ============================================================================

-- 1. SYSTEM SETTINGS
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value_json TEXT NOT NULL,
  description TEXT NOT NULL,
  updated_by_admin_id TEXT,
  updated_at INTEGER NOT NULL
);

-- 2. ADMIN USERS
CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  telegram_id TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  totp_secret TEXT NOT NULL,
  totp_enabled INTEGER NOT NULL DEFAULT 1 CHECK (totp_enabled IN (0, 1)),
  role_name TEXT NOT NULL CHECK (
    role_name IN ('SUPER_OWNER', 'OPERATIONS_ADMIN', 'FINANCE_ADMIN', 'TASK_MODERATOR', 'SUPPORT_AGENT')
  ),
  is_super_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_super_owner IN (0, 1)),
  permissions_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_singleton_super_owner
  ON admin_users(is_super_owner) WHERE is_super_owner = 1;

-- 3. ADMIN SESSIONS
CREATE TABLE IF NOT EXISTS admin_sessions (
  session_id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  totp_verified INTEGER NOT NULL DEFAULT 0 CHECK (totp_verified IN (0, 1)),
  ip_address TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- 4. ADMIN AUDIT LOGS
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id),
  admin_username TEXT NOT NULL,
  action_type TEXT NOT NULL,
  target_entity_type TEXT NOT NULL,
  target_entity_id TEXT,
  before_state_json TEXT,
  after_state_json TEXT,
  ip_address TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 5. USERS
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  telegram_id TEXT NOT NULL UNIQUE,
  username TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT,
  language_code TEXT DEFAULT 'en',
  is_telegram_premium INTEGER NOT NULL DEFAULT 0 CHECK (is_telegram_premium IN (0, 1)),
  avatar_url TEXT,
  referral_code TEXT NOT NULL UNIQUE,
  referred_by_user_id TEXT REFERENCES users(id),
  funnel_stage TEXT NOT NULL DEFAULT 'BOT_STARTED' CHECK (
    funnel_stage IN ('BOT_STARTED', 'CHANNEL_VERIFIED', 'DEVICE_VERIFIED', 'MINIAPP_OPENED', 'MINI_APP_OPENED', 'ACTIVE_EARNER')
  ),
  discussion_group_verified INTEGER NOT NULL DEFAULT 0 CHECK (discussion_group_verified IN (0, 1)),
  updates_channel_verified INTEGER NOT NULL DEFAULT 0 CHECK (updates_channel_verified IN (0, 1)),
  device_verified INTEGER NOT NULL DEFAULT 0 CHECK (device_verified IN (0, 1)),
  primary_device_id TEXT,
  risk_score INTEGER NOT NULL DEFAULT 0 CHECK (risk_score >= 0 AND risk_score <= 100),
  risk_tier TEXT NOT NULL DEFAULT 'LOW' CHECK (
    risk_tier IN ('LOW', 'FAMILY_SHARED', 'ELEVATED', 'RESTRICTED', 'MEDIUM', 'HIGH')
  ),
  account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (
    account_status IN ('ACTIVE', 'REVIEW_HOLD', 'RESTRICTED', 'SUSPENDED')
  ),
  restriction_reason TEXT,
  restricted_duplicate_of_user_id TEXT,
  checkin_streak_days INTEGER NOT NULL DEFAULT 0,
  last_checkin_date TEXT,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);

-- 6. DEVICE PROFILES
CREATE TABLE IF NOT EXISTS device_profiles (
  device_id TEXT PRIMARY KEY,
  device_token_hash TEXT NOT NULL UNIQUE,
  hardware_signature_hash TEXT NOT NULL,
  platform_os TEXT NOT NULL,
  screen_geometry TEXT NOT NULL,
  webgl_renderer_hash TEXT,
  primary_owner_user_id TEXT REFERENCES users(id),
  linked_account_count INTEGER NOT NULL DEFAULT 1,
  family_sharing_mode INTEGER NOT NULL DEFAULT 0 CHECK (family_sharing_mode IN (0, 1)),
  device_risk_score INTEGER NOT NULL DEFAULT 0 CHECK (device_risk_score >= 0 AND device_risk_score <= 100),
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

-- 7. USER DEVICE SESSIONS
CREATE TABLE IF NOT EXISTS user_device_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES device_profiles(device_id),
  ip_address TEXT NOT NULL,
  ip_subnet_prefix TEXT NOT NULL,
  asn_number TEXT,
  is_datacenter_ip INTEGER NOT NULL DEFAULT 0 CHECK (is_datacenter_ip IN (0, 1)),
  relationship_classification TEXT NOT NULL DEFAULT 'PRIMARY_OWNER' CHECK (
    relationship_classification IN (
      'PRIMARY_OWNER',
      'LEGITIMATE_FAMILY_MEMBER',
      'HOUSEHOLD_FAMILY_SHARED',
      'REPLACED_PHONE_APPROVED',
      'SUSPICIOUS_MULTI_ACCOUNT',
      'DUPLICATE_BLOCKED'
    )
  ),
  session_risk_score INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  UNIQUE(user_id, device_id)
);

-- 8. DEVICE SECURITY LOGS
CREATE TABLE IF NOT EXISTS device_security_logs (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  original_owner_user_id TEXT,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'PRIMARY_DEVICE_REGISTERED',
      'DUPLICATE_ACCOUNT_BLOCKED',
      'DEVICE_CHANGE_REQUESTED',
      'DEVICE_CHANGE_APPROVED',
      'DEVICE_CHANGE_REJECTED',
      'ADMIN_RELEASED_DUPLICATE',
      'ADMIN_PERMANENT_RESTRICT',
      'ADMIN_PERMANENTLY_RESTRICTED'
    )
  ),
  details_json TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT NOT NULL DEFAULT '127.0.0.1',
  created_at INTEGER NOT NULL
);

-- 9. DEVICE CHANGE REQUESTS
CREATE TABLE IF NOT EXISTS device_change_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  old_device_id TEXT,
  new_device_id TEXT NOT NULL,
  new_hardware_signature TEXT NOT NULL,
  new_platform_os TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by_admin_id TEXT REFERENCES admin_users(id),
  admin_note TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);

-- 10. LEDGER ACCOUNTS (Double-Entry Chart of Accounts)
CREATE TABLE IF NOT EXISTS ledger_accounts (
  id TEXT PRIMARY KEY,
  account_code TEXT NOT NULL UNIQUE,
  user_id TEXT REFERENCES users(id),
  account_category TEXT NOT NULL CHECK (
    account_category IN (
      'PLATFORM_TREASURY_ASSET',
      'ADVERTISER_ESCROW_LIABILITY',
      'USER_AVAILABLE_LIABILITY',
      'USER_PENDING_LIABILITY',
      'USER_WITHDRAWAL_CLEARING',
      'PLATFORM_REWARD_EXPENSE',
      'PLATFORM_FEE_REVENUE'
    )
  ),
  normal_balance_side TEXT NOT NULL CHECK (normal_balance_side IN ('DEBIT', 'CREDIT')),
  total_debits_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_debits_paise >= 0),
  total_credits_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_credits_paise >= 0),
  current_balance_paise INTEGER NOT NULL DEFAULT 0 CHECK (current_balance_paise >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, account_category)
);

-- 11. USER WALLET SUMMARIES (Authoritative Projection)
CREATE TABLE IF NOT EXISTS user_wallet_summaries (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  available_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  pending_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  clearing_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  available_paise INTEGER NOT NULL DEFAULT 0 CHECK (available_paise >= 0),
  pending_paise INTEGER NOT NULL DEFAULT 0 CHECK (pending_paise >= 0),
  withdrawal_locked_paise INTEGER NOT NULL DEFAULT 0 CHECK (withdrawal_locked_paise >= 0),
  lifetime_earned_paise INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_earned_paise >= 0),
  withdrawn_paise INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn_paise >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

-- 12. LEDGER TRANSACTIONS (Immutable Journal Headers)
CREATE TABLE IF NOT EXISTS ledger_transactions (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN (
      'SYSTEM_CAPITAL_SEED',
      'ADVERTISER_ESCROW_DEPOSIT',
      'TASK_PENDING_ESCROW',
      'TASK_REWARD_HOLD',
      'TASK_REWARD_SETTLEMENT',
      'TASK_PENDING_REVERSAL',
      'TASK_REWARD_HOLD_REVERSAL',
      'DAILY_CHECKIN_REWARD',
      'SPIN_WHEEL_REWARD',
      'SCRATCH_CARD_REWARD',
      'GIFT_CODE_REWARD',
      'ACHIEVEMENT_REWARD',
      'REFERRAL_REWARD',
      'PROMOTIONAL_REWARD',
      'WITHDRAWAL_LOCK',
      'WITHDRAWAL_PAID_SETTLEMENT',
      'WITHDRAWAL_REJECT_REFUND',
      'ADMIN_MANUAL_ADJUSTMENT'
    )
  ),
  user_id TEXT REFERENCES users(id),
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise > 0),
  description TEXT NOT NULL,
  metadata_json TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 13. LEDGER ENTRIES (Immutable Balanced Debit/Credit Lines)
CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES ledger_transactions(id),
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  user_id TEXT REFERENCES users(id),
  entry_side TEXT NOT NULL CHECK (entry_side IN ('DEBIT', 'CREDIT')),
  debit_paise INTEGER NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise INTEGER NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  running_account_balance_paise INTEGER NOT NULL CHECK (running_account_balance_paise >= 0),
  created_at INTEGER NOT NULL,
  CHECK (
    (entry_side = 'DEBIT' AND debit_paise > 0 AND credit_paise = 0) OR
    (entry_side = 'CREDIT' AND credit_paise > 0 AND debit_paise = 0)
  )
);

-- 14. ADVERTISERS
CREATE TABLE IF NOT EXISTS advertisers (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  contact_person TEXT,
  contact_email TEXT,
  escrow_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  total_deposited_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_deposited_paise >= 0),
  allocated_budget_paise INTEGER NOT NULL DEFAULT 0 CHECK (allocated_budget_paise >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'ARCHIVED')),
  created_at INTEGER NOT NULL
);

-- 15. TASKS
CREATE TABLE IF NOT EXISTS tasks (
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

-- 16. TASK SUBMISSIONS (With Private Telegram Proof Storage Columns)
CREATE TABLE IF NOT EXISTS task_submissions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL REFERENCES device_profiles(device_id),
  status TEXT NOT NULL CHECK (
    status IN ('STARTED', 'IN_PROGRESS', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'EXPIRED')
  ),
  reward_paise_locked INTEGER NOT NULL CHECK (reward_paise_locked > 0),
  user_notes TEXT,
  screenshot_proof_urls_json TEXT NOT NULL DEFAULT '[]',
  screenshot_perceptual_hash TEXT,
  video_proof_url TEXT,
  telegram_chat_id TEXT,
  telegram_message_id INTEGER,
  telegram_file_id TEXT,
  telegram_message_link TEXT,
  proof_storage_status TEXT NOT NULL DEFAULT 'STORED',
  proof_file_hash TEXT,
  proof_stored_at INTEGER,
  pending_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
  settlement_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
  reviewed_by_admin_id TEXT REFERENCES admin_users(id),
  rejection_reason TEXT,
  started_at INTEGER NOT NULL,
  submitted_at INTEGER,
  reviewed_at INTEGER,
  UNIQUE(task_id, user_id)
);

-- 17. REFERRALS
CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_user_id TEXT NOT NULL REFERENCES users(id),
  referred_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  referred_device_id TEXT REFERENCES device_profiles(device_id),
  referred_ip_subnet TEXT,
  funnel_status TEXT NOT NULL DEFAULT 'BOT_STARTED' CHECK (
    funnel_status IN (
      'BOT_STARTED',
      'CHANNELS_JOINED',
      'DEVICE_VERIFIED',
      'FIRST_TASK_COMPLETED',
      'REWARD_SETTLED',
      'INELIGIBLE_SHARED_HOUSEHOLD_DEVICE',
      'FLAGGED_SUSPICIOUS'
    )
  ),
  referrer_reward_paise INTEGER NOT NULL DEFAULT 500 CHECK (referrer_reward_paise >= 0),
  referred_welcome_paise INTEGER NOT NULL DEFAULT 250 CHECK (referred_welcome_paise >= 0),
  ineligibility_reason TEXT,
  settlement_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
  created_at INTEGER NOT NULL,
  qualified_at INTEGER,
  CHECK (referrer_user_id != referred_user_id)
);

-- 18. REWARD RULES
CREATE TABLE IF NOT EXISTS reward_rules (
  rule_key TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  updated_at INTEGER NOT NULL
);

-- 19. SPIN WHEEL SLICES
CREATE TABLE IF NOT EXISTS spin_wheel_slices (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  reward_paise INTEGER NOT NULL CHECK (reward_paise >= 0),
  probability_weight INTEGER NOT NULL CHECK (probability_weight > 0),
  color_hex TEXT NOT NULL,
  daily_global_limit INTEGER,
  sort_order INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

-- 20. SCRATCH CARD POOLS
CREATE TABLE IF NOT EXISTS scratch_card_pools (
  id TEXT PRIMARY KEY,
  tier_name TEXT NOT NULL,
  min_reward_paise INTEGER NOT NULL CHECK (min_reward_paise > 0),
  max_reward_paise INTEGER NOT NULL CHECK (max_reward_paise >= min_reward_paise),
  probability_weight INTEGER NOT NULL CHECK (probability_weight > 0),
  accent_color TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

-- 21. USER REWARD CLAIMS
CREATE TABLE IF NOT EXISTS user_reward_claims (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  reward_type TEXT NOT NULL CHECK (
    reward_type IN ('DAILY_CHECKIN', 'DAILY_SPIN', 'SPIN_WHEEL', 'SCRATCH_CARD', 'ACHIEVEMENT', 'PROMO_BONUS')
  ),
  claim_day_key TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  ledger_tx_id TEXT REFERENCES ledger_transactions(id),
  metadata_json TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, reward_type, claim_day_key)
);

-- 22. ACHIEVEMENTS
CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  icon_name TEXT NOT NULL,
  milestone_type TEXT NOT NULL CHECK (
    milestone_type IN ('TASKS_COMPLETED', 'REFERRALS_QUALIFIED', 'CHECKIN_STREAK', 'EARNINGS_PAISE')
  ),
  target_value INTEGER NOT NULL CHECK (target_value > 0),
  reward_paise INTEGER NOT NULL CHECK (reward_paise > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

-- 23. USER ACHIEVEMENTS
CREATE TABLE IF NOT EXISTS user_achievements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  achievement_id TEXT NOT NULL REFERENCES achievements(id),
  ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
  claimed_at INTEGER NOT NULL,
  UNIQUE(user_id, achievement_id)
);

-- 24. GIFT CODES
CREATE TABLE IF NOT EXISTS gift_codes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  reward_paise INTEGER NOT NULL CHECK (reward_paise > 0),
  total_budget_paise INTEGER NOT NULL CHECK (total_budget_paise >= reward_paise),
  max_redemptions INTEGER NOT NULL CHECK (max_redemptions > 0),
  current_redemptions INTEGER NOT NULL DEFAULT 0 CHECK (current_redemptions >= 0),
  min_completed_tasks_required INTEGER NOT NULL DEFAULT 0,
  require_device_verified INTEGER NOT NULL DEFAULT 1 CHECK (require_device_verified IN (0, 1)),
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'EXHAUSTED', 'DEPLETED', 'EXPIRED')),
  created_by_admin_id TEXT NOT NULL REFERENCES admin_users(id),
  created_at INTEGER NOT NULL
);

-- 25. GIFT CODE REDEMPTIONS
CREATE TABLE IF NOT EXISTS gift_code_redemptions (
  id TEXT PRIMARY KEY,
  gift_code_id TEXT NOT NULL REFERENCES gift_codes(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL REFERENCES device_profiles(device_id),
  reward_paise INTEGER NOT NULL,
  ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
  redeemed_at INTEGER NOT NULL,
  UNIQUE(gift_code_id, user_id),
  UNIQUE(gift_code_id, device_id)
);

-- 26. WITHDRAWAL REQUESTS
CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL REFERENCES device_profiles(device_id),
  requested_amount_paise INTEGER NOT NULL CHECK (requested_amount_paise > 0),
  platform_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_paise >= 0),
  net_payout_paise INTEGER NOT NULL CHECK (net_payout_paise > 0),
  payout_method TEXT NOT NULL CHECK (payout_method IN ('UPI_ID', 'BANK_IMPS')),
  upi_vpa TEXT,
  bank_account_holder TEXT,
  bank_account_number_masked TEXT,
  bank_ifsc TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'PROCESSING', 'PAID', 'REJECTED')
  ),
  lock_ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
  settlement_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
  utr_reference_number TEXT UNIQUE,
  processed_by_admin_id TEXT REFERENCES admin_users(id),
  rejection_reason TEXT,
  requested_at INTEGER NOT NULL,
  processed_at INTEGER,
  CHECK (requested_amount_paise = net_payout_paise + platform_fee_paise)
);

-- 27. BROADCAST CAMPAIGNS, SUPPORT TICKETS, SUPPORT MESSAGES, ERROR LOGS & BACKUPS
CREATE TABLE IF NOT EXISTS broadcast_campaigns (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  target_segment TEXT NOT NULL CHECK (
    target_segment IN ('ALL_USERS', 'CHANNEL_UNVERIFIED', 'UNVERIFIED_CHANNEL_USERS', 'ACTIVE_EARNERS', 'INACTIVE_7D', 'PENDING_WITHDRAWAL_USERS')
  ),
  message_markdown TEXT NOT NULL,
  banner_image_url TEXT,
  cta_button_text TEXT,
  cta_button_url TEXT,
  total_recipients INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'QUEUED', 'SENDING', 'COMPLETED', 'CANCELLED')),
  created_by_admin_id TEXT NOT NULL REFERENCES admin_users(id),
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  category TEXT NOT NULL CHECK (category IN ('WITHDRAWAL', 'TASK_PROOF', 'REFERRAL', 'ACCOUNT', 'OTHER')),
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'AWAITING_USER', 'RESOLVED', 'CLOSED')),
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  assigned_admin_id TEXT REFERENCES admin_users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_type TEXT NOT NULL CHECK (sender_type IN ('USER', 'ADMIN')),
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  message_text TEXT NOT NULL,
  attachment_url TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS error_logs (
  id TEXT PRIMARY KEY,
  service_surface TEXT NOT NULL CHECK (
    service_surface IN ('BOT_WORKER', 'API_WORKER', 'MINI_APP', 'MINI_APP_CLIENT', 'ADMIN_PANEL', 'QUEUE_CONSUMER')
  ),
  severity TEXT NOT NULL CHECK (severity IN ('WARN', 'ERROR', 'CRITICAL')),
  error_code TEXT NOT NULL,
  message TEXT NOT NULL,
  stack_trace TEXT,
  correlation_id TEXT NOT NULL DEFAULT 'corr_default',
  user_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS database_backups (
  id TEXT PRIMARY KEY,
  r2_object_key TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  row_count_summary_json TEXT NOT NULL,
  triggered_by_admin_id TEXT REFERENCES admin_users(id),
  created_at INTEGER NOT NULL
);

-- ============================================================================
-- STEP 3: IMMUTABILITY & SECURITY TRIGGERS (SUPPORTED BY CLOUDFLARE D1)
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS trg_protect_super_owner_delete
BEFORE DELETE ON admin_users
FOR EACH ROW
WHEN OLD.is_super_owner = 1
BEGIN
  SELECT RAISE(ABORT, 'SECURITY_VIOLATION: The Super Owner account cannot be deleted.');
END;

CREATE TRIGGER IF NOT EXISTS trg_protect_super_owner_update
BEFORE UPDATE ON admin_users
FOR EACH ROW
WHEN OLD.is_super_owner = 1 AND (
  NEW.is_super_owner != 1 OR
  NEW.role_name != 'SUPER_OWNER' OR
  NEW.status != 'ACTIVE'
)
BEGIN
  SELECT RAISE(ABORT, 'SECURITY_VIOLATION: The Super Owner role and active status are immutable.');
END;

CREATE TRIGGER IF NOT EXISTS trg_immutable_admin_audit_update
BEFORE UPDATE ON admin_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'IMMUTABLE_TABLE: admin_audit_logs cannot be modified.');
END;

CREATE TRIGGER IF NOT EXISTS trg_immutable_admin_audit_delete
BEFORE DELETE ON admin_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'IMMUTABLE_TABLE: admin_audit_logs cannot be deleted.');
END;

CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_tx_update
BEFORE UPDATE ON ledger_transactions
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Posted ledger transactions cannot be modified.');
END;

CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_tx_delete
BEFORE DELETE ON ledger_transactions
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Posted ledger transactions cannot be deleted.');
END;

CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_entries_update
BEFORE UPDATE ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Posted ledger entries cannot be modified.');
END;

CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_entries_delete
BEFORE DELETE ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Posted ledger entries cannot be deleted.');
END;

-- ============================================================================
-- STEP 4: ALL PRODUCTION INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id);
CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users(referred_by_user_id);
CREATE INDEX IF NOT EXISTS idx_users_funnel_status ON users(funnel_stage, account_status);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_last_active ON users(last_active_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_status_verified ON users(account_status, device_verified, risk_tier);
CREATE INDEX IF NOT EXISTS idx_device_hardware_sig ON device_profiles(hardware_signature_hash);
CREATE INDEX IF NOT EXISTS idx_user_device_lookup ON user_device_sessions(device_id, user_id);
CREATE INDEX IF NOT EXISTS idx_session_ip_subnet ON user_device_sessions(ip_subnet_prefix);
CREATE INDEX IF NOT EXISTS idx_device_sec_logs_time ON device_security_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_device_change_req_status ON device_change_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_accounts_user ON ledger_accounts(user_id, account_category);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_user_time ON ledger_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_ref ON ledger_transactions(reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_account_time ON ledger_entries(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_discovery ON tasks(status, category, sort_priority ASC, expires_at ASC);
CREATE INDEX IF NOT EXISTS idx_submissions_review_queue ON task_submissions(status, submitted_at ASC);
CREATE INDEX IF NOT EXISTS idx_submissions_user ON task_submissions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_device_task ON task_submissions(task_id, device_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_image_hash ON task_submissions(screenshot_perceptual_hash) WHERE screenshot_perceptual_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_submissions_telegram_msg ON task_submissions(telegram_chat_id, telegram_message_id) WHERE telegram_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_submissions_proof_hash ON task_submissions(proof_file_hash) WHERE proof_file_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_user_id, funnel_status);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status_time ON withdrawal_requests(status, requested_at ASC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawal_requests(user_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC);

-- ============================================================================
-- STEP 5: PRODUCTION BOOTSTRAP DATA (NO DEMO USERS, NO FAKE SUBMISSIONS)
-- ============================================================================

INSERT OR IGNORE INTO system_settings (
  setting_key, setting_value_json, description, updated_by_admin_id, updated_at
) VALUES (
  'platform_config',
  '{"appName":"CashVibe","botUsername":"CashVibeofficialbot","botUrl":"https://t.me/CashVibeofficialbot","mandatoryUpdatesChannel":"@cashvibeUpdates","mandatoryDiscussionGroup":"@Cashvibehelp","updatesChannelUrl":"https://t.me/cashvibeUpdates","supportGroupUrl":"https://t.me/Cashvibehelp","discussionGroupUrl":"https://t.me/Cashvibehelp","maintenanceMode":false,"maintenanceMessage":"CashVibe is upgrading reward servers. Back in a few minutes!","minWithdrawalPaise":5000,"maxDailyWithdrawalPaise":500000,"withdrawalFeePaise":0,"referralRewardPaise":500,"referredWelcomeBonusPaise":250,"maxReferralsPerUser":50,"minReferralsForWithdrawal":2,"requireChannelVerifyForReferral":true,"requireDeviceVerifyForReferral":true,"requireFirstTaskForReferral":true,"blockSameDeviceReferrals":true,"strictOneAccountPerDevice":true,"checkinEnabled":true,"defaultDailyCheckinPaise":100,"spinEnabled":true,"dailySpinLimit":2,"weeklySpinLimit":10,"scratchEnabled":true,"dailyScratchLimit":2,"weeklyScratchLimit":10,"weeklyLimitsEnabled":true}',
  'Core platform operational and reward parameters',
  'admin_super_owner',
  1765000000000
);

INSERT OR IGNORE INTO admin_users (
  id, email, username, telegram_id, password_hash, totp_secret, totp_enabled,
  role_name, is_super_owner, permissions_json, status, last_login_at, created_at, updated_at
) VALUES (
  'admin_super_owner',
  'cashbibe@334356',
  'cashbibe@334356',
  '8670903515',
  'SETUP_REQUIRED',
  'PENDING_RANDOM_GENERATION_ON_FIRST_SETUP',
  1,
  'SUPER_OWNER',
  1,
  '{"analytics.view":true,"users.view":true,"users.manage":true,"users.wallet_adjust":true,"tasks.manage":true,"advertisers.manage":true,"submissions.review":true,"withdrawals.view":true,"withdrawals.process":true,"rewards.configure":true,"giftcodes.manage":true,"broadcast.send":true,"support.manage":true,"system.monitor":true,"system.configure":true,"admins.manage":true}',
  'ACTIVE',
  NULL,
  1765000000000,
  1765000000000
);

INSERT OR IGNORE INTO ledger_accounts (
  id, account_code, user_id, account_category, normal_balance_side,
  total_debits_paise, total_credits_paise, current_balance_paise, version, created_at, updated_at
) VALUES
  ('sys_acct_treasury', 'SYS:TREASURY_ASSET', NULL, 'PLATFORM_TREASURY_ASSET', 'DEBIT', 50000000, 0, 50000000, 1, 1765000000000, 1765000000000),
  ('sys_acct_reward_expense', 'SYS:REWARD_EXPENSE_POOL', NULL, 'PLATFORM_REWARD_EXPENSE', 'CREDIT', 0, 25000000, 25000000, 1, 1765000000000, 1765000000000),
  ('sys_acct_fee_revenue', 'SYS:FEE_REVENUE', NULL, 'PLATFORM_FEE_REVENUE', 'CREDIT', 0, 0, 0, 1, 1765000000000, 1765000000000);

INSERT OR IGNORE INTO reward_rules (
  rule_key, config_json, is_enabled, updated_at
) VALUES (
  'daily_checkin_ladder',
  '{"days":[{"day":1,"rewardPaise":100,"label":"₹1.00"},{"day":2,"rewardPaise":150,"label":"₹1.50"},{"day":3,"rewardPaise":200,"label":"₹2.00"},{"day":4,"rewardPaise":250,"label":"₹2.50"},{"day":5,"rewardPaise":300,"label":"₹3.00"},{"day":6,"rewardPaise":400,"label":"₹4.00"},{"day":7,"rewardPaise":1000,"label":"₹10.00 Mega Chest"}]}',
  1,
  1765000000000
);

INSERT OR IGNORE INTO spin_wheel_slices (
  id, label, reward_paise, probability_weight, color_hex, daily_global_limit, sort_order, is_active
) VALUES
  ('slice_1', '₹0.50 Spark', 50, 35, '#10B981', NULL, 1, 1),
  ('slice_2', '₹1.00 Boost', 100, 30, '#3B82F6', NULL, 2, 1),
  ('slice_3', '₹2.50 Gem', 250, 20, '#8B5CF6', NULL, 3, 1),
  ('slice_4', '₹5.00 Star', 500, 10, '#F59E0B', NULL, 4, 1),
  ('slice_5', '₹10.00 Crown', 1000, 4, '#EC4899', NULL, 5, 1),
  ('slice_6', '₹25.00 Jackpot', 2500, 1, '#D97706', NULL, 6, 1);

INSERT OR IGNORE INTO scratch_card_pools (
  id, tier_name, min_reward_paise, max_reward_paise, probability_weight, accent_color, is_active
) VALUES
  ('scratch_emerald', 'Emerald Scratch', 100, 300, 65, '#10B981', 1),
  ('scratch_royal', 'Royal Purple Scratch', 300, 750, 28, '#8B5CF6', 1),
  ('scratch_gold', 'Radiant Gold Jackpot', 800, 2000, 7, '#F59E0B', 1);

INSERT OR IGNORE INTO achievements (
  id, code, title, description, icon_name, milestone_type, target_value, reward_paise, is_active
) VALUES
  ('ach_01', 'FIRST_EARN', 'First Vibe Earner', 'Earn at least ₹10.00 in lifetime verified rewards', 'Sparkles', 'EARNINGS_PAISE', 1000, 200, 1),
  ('ach_02', 'STREAK_3', '3-Day Streak Champion', 'Maintain a 3-day daily check-in streak', 'Flame', 'CHECKIN_STREAK', 3, 300, 1),
  ('ach_03', 'SQUAD_LEADER', 'First Verified Referral', 'Refer 1 friend who completes their first task', 'Users', 'REFERRALS_QUALIFIED', 1, 500, 1),
  ('ach_04', 'PRO_EARNER', '₹100 Club Milestone', 'Cross ₹100.00 in lifetime earnings', 'Trophy', 'EARNINGS_PAISE', 10000, 1000, 1);

PRAGMA foreign_keys = ON;
