-- ============================================================================
-- CASHVIBE — CANONICAL PRODUCTION DATABASE INITIALIZATION SCRIPT
-- Target Platform : Cloudflare D1 (SQLite)
-- Database Name   : cashvibe-db
-- Database ID     : 0692fa7a-b07a-427f-abee-8e4425e559ed
-- Binding Name    : D1_DB
-- ============================================================================
-- PURPOSE:
--   Self-contained, idempotent production database completion & initialization
--   script for CashVibe prior to live public launch.
--
-- SAFETY GUARANTEES:
--   1. NEVER touches Cloudflare internal tables such as `_cf_KV`.
--   2. NEVER drops `admin_users`, `admin_sessions`, `admin_audit_logs`, or
--      `system_settings`. Preserves the existing Super Owner account
--      (`cashbibe@334356` / Telegram ID `8670903515`), its existing working
--      `password_hash`, its existing `totp_secret`, and `totp_enabled = 1`.
--   3. Uses Cloudflare D1-compatible foreign key deferral
--      (`PRAGMA defer_foreign_keys = ON;`) and strict topological ordering
--      instead of `PRAGMA foreign_keys = OFF/ON`.
--   4. Safely replaces incomplete development/test application tables (Tables
--      5 to 31) with the complete canonical 31-table, 28-index, 8-trigger
--      production schema.
--   5. Initializes double-entry system ledger accounts at legitimate ZERO
--      balances (0 paise) with ZERO fictitious money, ZERO demo users, ZERO
--      demo tasks, ZERO demo submissions, and ZERO demo referrals.
-- ============================================================================

PRAGMA defer_foreign_keys = ON;

-- ============================================================================
-- PHASE 1: CLEANUP OF LEGACY INDEXES, TRIGGERS & INCOMPLETE TEST TABLES
-- Note:
--   - `_cf_KV` is strictly preserved and NEVER referenced or modified.
--   - `system_settings`, `admin_users`, `admin_sessions`, and
--     `admin_audit_logs` are strictly preserved so the configured Super Owner
--     password hash, TOTP secret, TOTP enabled state, and audit logs remain
--     100% intact.
-- ============================================================================

-- 1A. Drop existing triggers so all 8 canonical triggers can be recreated cleanly
DROP TRIGGER IF EXISTS trg_immutable_admin_audit_delete;
DROP TRIGGER IF EXISTS trg_immutable_admin_audit_update;
DROP TRIGGER IF EXISTS trg_protect_super_owner_delete;
DROP TRIGGER IF EXISTS trg_protect_super_owner_update;
DROP TRIGGER IF EXISTS trg_immutable_ledger_tx_update;
DROP TRIGGER IF EXISTS trg_immutable_ledger_tx_delete;
DROP TRIGGER IF EXISTS trg_immutable_ledger_entries_update;
DROP TRIGGER IF EXISTS trg_immutable_ledger_entries_delete;

-- 1B. Drop existing indexes (including legacy `idx_admin_users_single_super_owner`)
DROP INDEX IF EXISTS idx_admin_users_single_super_owner;
DROP INDEX IF EXISTS idx_admin_singleton_super_owner;
DROP INDEX IF EXISTS idx_admin_users_email;
DROP INDEX IF EXISTS idx_admin_users_telegram_id;
DROP INDEX IF EXISTS idx_admin_sessions_token;
DROP INDEX IF EXISTS idx_admin_sessions_admin_id;
DROP INDEX IF EXISTS idx_admin_audit_logs_admin_id;
DROP INDEX IF EXISTS idx_users_telegram_id;
DROP INDEX IF EXISTS idx_users_referral_code;
DROP INDEX IF EXISTS idx_users_referred_by;
DROP INDEX IF EXISTS idx_users_primary_device;
DROP INDEX IF EXISTS idx_device_profiles_fingerprint;
DROP INDEX IF EXISTS idx_device_profiles_owner;
DROP INDEX IF EXISTS idx_user_device_sessions_user;
DROP INDEX IF EXISTS idx_device_security_logs_device;
DROP INDEX IF EXISTS idx_device_security_logs_user;
DROP INDEX IF EXISTS idx_device_change_requests_user;
DROP INDEX IF EXISTS idx_ledger_accounts_owner;
DROP INDEX IF EXISTS idx_ledger_tx_idempotency;
DROP INDEX IF EXISTS idx_ledger_tx_reference;
DROP INDEX IF EXISTS idx_ledger_entries_tx_id;
DROP INDEX IF EXISTS idx_ledger_entries_account_id;
DROP INDEX IF EXISTS idx_tasks_status_category;
DROP INDEX IF EXISTS idx_task_submissions_user_status;
DROP INDEX IF EXISTS idx_task_submissions_task_status;
DROP INDEX IF EXISTS idx_task_submissions_proof_hash;
DROP INDEX IF EXISTS idx_referrals_referrer_status;
DROP INDEX IF EXISTS idx_user_reward_claims_user_type;
DROP INDEX IF EXISTS idx_withdrawals_user_status;

-- 1C. Drop any temporary legacy backup tables from prior repair attempts
DROP TABLE IF EXISTS _legacy_backup_admin_audit_logs;
DROP TABLE IF EXISTS _legacy_backup_admin_sessions;
DROP TABLE IF EXISTS _legacy_backup_admin_users;
DROP TABLE IF EXISTS _legacy_backup_device_profiles;
DROP TABLE IF EXISTS _legacy_backup_device_security_logs;
DROP TABLE IF EXISTS _legacy_backup_system_settings;
DROP TABLE IF EXISTS _legacy_backup_user_device_sessions;
DROP TABLE IF EXISTS _legacy_backup_users;

-- 1D. Drop non-admin application tables (Tables 31 down to 5) in strict child-before-parent order
DROP TABLE IF EXISTS database_backups;
DROP TABLE IF EXISTS error_logs;
DROP TABLE IF EXISTS support_messages;
DROP TABLE IF EXISTS support_tickets;
DROP TABLE IF EXISTS broadcast_campaigns;
DROP TABLE IF EXISTS withdrawal_requests;
DROP TABLE IF EXISTS gift_code_redemptions;
DROP TABLE IF EXISTS gift_codes;
DROP TABLE IF EXISTS user_achievements;
DROP TABLE IF EXISTS achievements;
DROP TABLE IF EXISTS user_reward_claims;
DROP TABLE IF EXISTS scratch_card_pools;
DROP TABLE IF EXISTS spin_wheel_slices;
DROP TABLE IF EXISTS reward_rules;
DROP TABLE IF EXISTS referrals;
DROP TABLE IF EXISTS task_submissions;
DROP TABLE IF EXISTS tasks;
DROP TABLE IF EXISTS advertisers;
DROP TABLE IF EXISTS ledger_entries;
DROP TABLE IF EXISTS ledger_transactions;
DROP TABLE IF EXISTS user_wallet_summaries;
DROP TABLE IF EXISTS ledger_accounts;
DROP TABLE IF EXISTS device_change_requests;
DROP TABLE IF EXISTS device_security_logs;
DROP TABLE IF EXISTS user_device_sessions;

-- Safely clear any circular foreign-key test rows between `device_profiles` and `users` before dropping them
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS device_profiles (device_id TEXT PRIMARY KEY);
DELETE FROM device_profiles;
DELETE FROM users;
DROP TABLE IF EXISTS device_profiles;
DROP TABLE IF EXISTS users;

-- ============================================================================
-- PHASE 2: CREATE CANONICAL CASHVIBE PRODUCTION TABLES (31 TABLES)
-- ============================================================================

-- 1. System Settings (Preserved if already present)
CREATE TABLE IF NOT EXISTS system_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value_json TEXT NOT NULL,
    description TEXT,
    updated_by_admin_id TEXT,
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 2. Admin Users & RBAC (Strictly Preserved — Never Dropped)
CREATE TABLE IF NOT EXISTS admin_users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    username TEXT UNIQUE NOT NULL,
    telegram_id TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    totp_secret TEXT NOT NULL,
    totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (totp_enabled IN (0, 1)),
    role_name TEXT NOT NULL CHECK (role_name IN (
        'SUPER_OWNER',
        'ADMIN',
        'SUPER_ADMIN',
        'FINANCE_ADMIN',
        'TASK_MODERATOR',
        'FRAUD_ANALYST',
        'SUPPORT_AGENT'
    )),
    is_super_owner INTEGER NOT NULL DEFAULT 0 CHECK (
        (is_super_owner = 1 AND role_name = 'SUPER_OWNER') OR
        (is_super_owner = 0 AND role_name != 'SUPER_OWNER')
    ),
    permissions_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED', 'DELETED')),
    created_by_admin_id TEXT,
    removed_by_admin_id TEXT,
    removed_at INTEGER,
    last_login_at INTEGER,
    last_login_ip TEXT,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 3. Admin Sessions (TOTP-Verified Session Tokens — Preserved)
CREATE TABLE IF NOT EXISTS admin_sessions (
    session_id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    totp_verified INTEGER NOT NULL DEFAULT 0 CHECK (totp_verified IN (0, 1)),
    ip_address TEXT NOT NULL,
    user_agent TEXT,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 4. Immutable Admin Audit Logs (Preserved)
CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL REFERENCES admin_users(id),
    admin_username TEXT,
    action_type TEXT NOT NULL,
    target_entity_type TEXT NOT NULL,
    target_entity_id TEXT,
    before_state_json TEXT,
    after_state_json TEXT,
    reason TEXT,
    ip_address TEXT NOT NULL DEFAULT '127.0.0.1',
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 5. Users (Telegram Mini App & Bot Users)
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    telegram_id TEXT UNIQUE NOT NULL,
    username TEXT,
    first_name TEXT NOT NULL,
    last_name TEXT,
    language_code TEXT DEFAULT 'en',
    is_telegram_premium INTEGER NOT NULL DEFAULT 0,
    is_premium INTEGER NOT NULL DEFAULT 0,
    referral_code TEXT UNIQUE NOT NULL,
    referred_by_user_id TEXT REFERENCES users(id),
    funnel_stage TEXT NOT NULL DEFAULT 'BOT_STARTED',
    discussion_group_verified INTEGER NOT NULL DEFAULT 0,
    updates_channel_verified INTEGER NOT NULL DEFAULT 0,
    device_verified INTEGER NOT NULL DEFAULT 0,
    account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN (
        'ACTIVE',
        'REVIEW_HOLD',
        'SUSPENDED',
        'EARNING_RESTRICTED',
        'FROZEN',
        'UNDER_REVIEW',
        'BANNED',
        'DUPLICATE_BLOCKED'
    )),
    restriction_reason TEXT,
    restricted_duplicate_of_user_id TEXT,
    primary_device_id TEXT,
    device_binding_status TEXT NOT NULL DEFAULT 'UNBOUND',
    risk_score INTEGER NOT NULL DEFAULT 10 CHECK (risk_score >= 0 AND risk_score <= 100),
    risk_tier TEXT NOT NULL DEFAULT 'LOW' CHECK (risk_tier IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'RESTRICTED')),
    checkin_streak_days INTEGER NOT NULL DEFAULT 0,
    streak_count INTEGER NOT NULL DEFAULT 0,
    last_checkin_date TEXT,
    channel_verified INTEGER NOT NULL DEFAULT 0,
    channel_verified_at TEXT,
    onboarding_completed INTEGER NOT NULL DEFAULT 0,
    terms_accepted INTEGER NOT NULL DEFAULT 0,
    terms_version TEXT,
    terms_accepted_at TEXT,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    last_active_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 6. Device Profiles (Strict One-Account-Per-Device Registry)
CREATE TABLE device_profiles (
    device_id TEXT PRIMARY KEY,
    device_token_hash TEXT,
    hardware_signature_hash TEXT,
    fingerprint_hash TEXT,
    platform_os TEXT NOT NULL DEFAULT 'Android 15 (Telegram WebView)',
    platform TEXT NOT NULL DEFAULT 'Android',
    os_version TEXT,
    screen_geometry TEXT,
    screen_signature TEXT,
    webgl_renderer_hash TEXT,
    canvas_hash TEXT,
    audio_hash TEXT,
    timezone TEXT,
    locale TEXT,
    primary_owner_user_id TEXT REFERENCES users(id),
    first_registered_user_id TEXT REFERENCES users(id),
    active_owner_user_id TEXT REFERENCES users(id),
    linked_account_count INTEGER NOT NULL DEFAULT 1,
    associated_account_count INTEGER NOT NULL DEFAULT 1,
    family_sharing_mode INTEGER NOT NULL DEFAULT 0,
    is_emulator_suspected INTEGER NOT NULL DEFAULT 0,
    device_risk_score INTEGER NOT NULL DEFAULT 10,
    risk_score INTEGER NOT NULL DEFAULT 10,
    restriction_status TEXT NOT NULL DEFAULT 'ALLOWED' CHECK (restriction_status IN (
        'ALLOWED',
        'FLAGGED',
        'BLOCKED_DUPLICATE',
        'PERMANENTLY_RESTRICTED'
    )),
    registration_history_json TEXT NOT NULL DEFAULT '[]',
    first_seen_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    last_seen_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 7. User-Device Sessions & Risk Telemetry
CREATE TABLE user_device_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL REFERENCES device_profiles(device_id) ON DELETE CASCADE,
    ip_address TEXT NOT NULL,
    ip_subnet_prefix TEXT,
    asn_number TEXT,
    ip_asn TEXT,
    ip_country TEXT,
    is_datacenter_ip INTEGER NOT NULL DEFAULT 0,
    is_shared_household_ip INTEGER NOT NULL DEFAULT 1,
    relationship_classification TEXT DEFAULT 'PRIMARY_OWNER',
    session_risk_score INTEGER NOT NULL DEFAULT 0,
    risk_signals_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    last_seen_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    last_active_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 8. Device Security & Enforcement Audit Logs
CREATE TABLE device_security_logs (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    user_id TEXT,
    original_owner_user_id TEXT,
    primary_user_id TEXT,
    attempted_user_id TEXT,
    event_type TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    ip_address TEXT DEFAULT '127.0.0.1',
    performed_by_admin_id TEXT REFERENCES admin_users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 9. Device Change Requests
CREATE TABLE device_change_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    old_device_id TEXT,
    new_device_id TEXT NOT NULL,
    new_hardware_signature TEXT,
    new_fingerprint_hash TEXT,
    new_platform_os TEXT DEFAULT 'Android 15',
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by_admin_id TEXT REFERENCES admin_users(id),
    admin_note TEXT,
    review_note TEXT,
    reviewed_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 10. Double-Entry Ledger Chart of Accounts (Integer Paise)
CREATE TABLE ledger_accounts (
    id TEXT PRIMARY KEY,
    account_code TEXT UNIQUE NOT NULL,
    user_id TEXT,
    account_category TEXT NOT NULL DEFAULT 'USER_AVAILABLE_LIABILITY',
    account_type TEXT NOT NULL DEFAULT 'USER_AVAILABLE',
    owner_type TEXT NOT NULL DEFAULT 'USER',
    owner_id TEXT NOT NULL DEFAULT 'CASHVIBE_CORE',
    currency TEXT NOT NULL DEFAULT 'INR',
    normal_balance_side TEXT NOT NULL CHECK (normal_balance_side IN ('DEBIT', 'CREDIT')),
    total_debits_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_debits_paise >= 0),
    total_credits_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_credits_paise >= 0),
    current_balance_paise INTEGER NOT NULL DEFAULT 0 CHECK (current_balance_paise >= 0),
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED')),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 11. Materialized User Wallet Summaries (Synchronized Atomically with Ledger)
CREATE TABLE user_wallet_summaries (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    available_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
    pending_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
    clearing_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
    available_paise INTEGER NOT NULL DEFAULT 0 CHECK (available_paise >= 0),
    pending_paise INTEGER NOT NULL DEFAULT 0 CHECK (pending_paise >= 0),
    withdrawal_locked_paise INTEGER NOT NULL DEFAULT 0 CHECK (withdrawal_locked_paise >= 0),
    withdrawal_hold_paise INTEGER NOT NULL DEFAULT 0 CHECK (withdrawal_hold_paise >= 0),
    lifetime_earned_paise INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_earned_paise >= 0),
    withdrawn_paise INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn_paise >= 0),
    lifetime_withdrawn_paise INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_withdrawn_paise >= 0),
    version INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 12. Immutable Double-Entry Ledger Transactions (Journal Headers)
CREATE TABLE ledger_transactions (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT UNIQUE NOT NULL,
    transaction_type TEXT NOT NULL,
    tx_type TEXT,
    user_id TEXT,
    reference_type TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    description TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 13. Immutable Double-Entry Ledger Entries (Balanced Debit & Credit Lines)
CREATE TABLE ledger_entries (
    id TEXT PRIMARY KEY,
    transaction_id TEXT NOT NULL REFERENCES ledger_transactions(id),
    account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
    user_id TEXT,
    entry_side TEXT NOT NULL CHECK (entry_side IN ('DEBIT', 'CREDIT')),
    debit_paise INTEGER NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
    credit_paise INTEGER NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
    running_account_balance_paise INTEGER NOT NULL CHECK (running_account_balance_paise >= 0),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    CHECK (
        (entry_side = 'DEBIT' AND debit_paise > 0 AND credit_paise = 0) OR
        (entry_side = 'CREDIT' AND credit_paise > 0 AND debit_paise = 0)
    )
);

-- 14. Advertisers & Campaign Sponsors
CREATE TABLE advertisers (
    id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    contact_email TEXT NOT NULL,
    telegram_handle TEXT,
    escrow_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 15. Tasks & Campaigns (Canonical Default Status: DRAFT)
CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    advertiser_id TEXT REFERENCES advertisers(id),
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    detailed_description TEXT,
    thumbnail_url TEXT,
    category TEXT NOT NULL,
    verification_type TEXT NOT NULL DEFAULT 'MANUAL_SCREENSHOT',
    verification_mode TEXT NOT NULL DEFAULT 'MANUAL_SCREENSHOT',
    proof_requirement TEXT NOT NULL DEFAULT 'PHOTO',
    proof_instructions TEXT,
    target_url TEXT NOT NULL DEFAULT '',
    target_channel_username TEXT,
    reward_paise INTEGER NOT NULL CHECK (reward_paise > 0),
    total_budget_paise INTEGER NOT NULL DEFAULT 100000 CHECK (total_budget_paise >= reward_paise),
    reserved_budget_paise INTEGER NOT NULL DEFAULT 0 CHECK (reserved_budget_paise >= 0),
    spent_budget_paise INTEGER NOT NULL DEFAULT 0 CHECK (spent_budget_paise >= 0),
    max_user_completions INTEGER NOT NULL DEFAULT 100 CHECK (max_user_completions > 0),
    current_completions INTEGER NOT NULL DEFAULT 0 CHECK (current_completions >= 0),
    total_slots INTEGER NOT NULL DEFAULT 100,
    completed_slots INTEGER NOT NULL DEFAULT 0,
    pending_slots INTEGER NOT NULL DEFAULT 0,
    per_user_completion_limit INTEGER NOT NULL DEFAULT 1,
    per_device_completion_cap INTEGER NOT NULL DEFAULT 1,
    per_user_cap INTEGER NOT NULL DEFAULT 1,
    cooldown_hours INTEGER NOT NULL DEFAULT 0,
    estimated_completion_minutes INTEGER NOT NULL DEFAULT 3,
    pending_hold_hours INTEGER NOT NULL DEFAULT 0,
    telegram_target_chat_id TEXT,
    telegram_invite_link TEXT,
    bot_admin_verified INTEGER NOT NULL DEFAULT 0,
    required_watch_seconds INTEGER NOT NULL DEFAULT 15,
    instructions_steps_json TEXT NOT NULL DEFAULT '[]',
    description_steps_json TEXT NOT NULL DEFAULT '[]',
    instruction_images_json TEXT NOT NULL DEFAULT '[]',
    tutorial_video_url TEXT,
    external_links_json TEXT NOT NULL DEFAULT '[]',
    accent_color TEXT NOT NULL DEFAULT '#7C3AED',
    icon_name TEXT NOT NULL DEFAULT 'Sparkles',
    is_featured INTEGER NOT NULL DEFAULT 0,
    sort_priority INTEGER NOT NULL DEFAULT 15,
    priority_order INTEGER NOT NULL DEFAULT 100,
    scheduled_start_at INTEGER,
    starts_at TEXT,
    expires_at INTEGER,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
        'DRAFT',
        'SCHEDULED',
        'ACTIVE',
        'PAUSED',
        'BUDGET_EXHAUSTED',
        'EXHAUSTED',
        'EXPIRED',
        'COMPLETED',
        'REJECTED',
        'ARCHIVED',
        'DELETED'
    )),
    deleted_at INTEGER,
    deleted_by_admin_id TEXT REFERENCES admin_users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 16. Task Submissions & Private Telegram Channel Proof Metadata
-- Canonical Default proof_storage_status: PENDING_UPLOAD
CREATE TABLE task_submissions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    device_id TEXT NOT NULL REFERENCES device_profiles(device_id),
    attempt_number INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN (
        'STARTED',
        'PENDING_APPROVAL',
        'PENDING_REVIEW',
        'APPROVED',
        'REJECTED',
        'FRAUD_FLAGGED'
    )),
    reward_paise_locked INTEGER NOT NULL DEFAULT 0 CHECK (reward_paise_locked >= 0),
    reward_paise INTEGER NOT NULL DEFAULT 0 CHECK (reward_paise >= 0),
    user_notes TEXT,
    proof_text_note TEXT,
    screenshot_proof_urls_json TEXT NOT NULL DEFAULT '[]',
    screenshot_perceptual_hash TEXT,
    video_proof_url TEXT,
    proof_r2_key TEXT,
    proof_image_phash TEXT,
    telegram_chat_id TEXT,
    telegram_message_id INTEGER,
    telegram_file_id TEXT,
    telegram_message_link TEXT,
    proof_storage_status TEXT NOT NULL DEFAULT 'PENDING_UPLOAD' CHECK (proof_storage_status IN (
        'PENDING_UPLOAD',
        'STORED',
        'FAILED_TELEGRAM_UPLOAD',
        'FAILED',
        'AUTO_VERIFIED'
    )),
    proof_file_hash TEXT,
    proof_stored_at INTEGER,
    pending_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
    settlement_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
    reviewed_by_admin_id TEXT REFERENCES admin_users(id),
    rejection_reason TEXT,
    started_at INTEGER,
    submitted_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    reviewed_at INTEGER
);

-- 17. Referrals (Anti-Abuse & Withdrawal Eligibility Tracking)
CREATE TABLE referrals (
    id TEXT PRIMARY KEY,
    referrer_user_id TEXT NOT NULL REFERENCES users(id),
    referred_user_id TEXT UNIQUE NOT NULL REFERENCES users(id),
    funnel_status TEXT NOT NULL DEFAULT 'BOT_STARTED',
    status TEXT NOT NULL DEFAULT 'PENDING_SIGNUP',
    referred_device_id TEXT,
    referrer_reward_paise INTEGER NOT NULL DEFAULT 500,
    referred_welcome_paise INTEGER NOT NULL DEFAULT 250,
    is_eligible_for_withdrawal_unlock INTEGER NOT NULL DEFAULT 0 CHECK (is_eligible_for_withdrawal_unlock IN (0, 1)),
    ineligibility_reason TEXT,
    qualifying_task_submission_id TEXT REFERENCES task_submissions(id),
    settlement_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
    ledger_tx_id TEXT REFERENCES ledger_transactions(id),
    fraud_flag_reason TEXT,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    qualified_at INTEGER,
    CHECK (referrer_user_id != referred_user_id)
);

-- 18. Reward Rules (Daily Check-In Ladder & Dynamic Engagement Config)
CREATE TABLE reward_rules (
    rule_key TEXT PRIMARY KEY,
    rule_type TEXT NOT NULL CHECK (rule_type IN ('DAILY_CHECKIN_LADDER', 'SPIN_WHEEL_CONFIG', 'SCRATCH_CARD_CONFIG')),
    config_json TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_by_admin_id TEXT REFERENCES admin_users(id),
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 19. Spin Wheel Slices (Probability Weights Sum to 100%)
CREATE TABLE spin_wheel_slices (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    reward_paise INTEGER NOT NULL CHECK (reward_paise >= 0),
    probability_weight INTEGER NOT NULL CHECK (probability_weight > 0),
    color_hex TEXT NOT NULL,
    is_jackpot INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
);

-- 20. Scratch Card Pools (Probability Weights Sum to 100%)
CREATE TABLE scratch_card_pools (
    id TEXT PRIMARY KEY,
    tier_name TEXT NOT NULL,
    min_reward_paise INTEGER NOT NULL CHECK (min_reward_paise >= 0),
    max_reward_paise INTEGER NOT NULL CHECK (max_reward_paise >= min_reward_paise),
    probability_weight INTEGER NOT NULL CHECK (probability_weight > 0),
    daily_limit_per_user INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1
);

-- 21. User Reward Claims (Daily Check-In, Spin Wheel, Scratch Card History)
CREATE TABLE user_reward_claims (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    reward_type TEXT NOT NULL CHECK (reward_type IN ('DAILY_CHECKIN', 'DAILY_SPIN', 'SPIN_WHEEL', 'SCRATCH_CARD')),
    claim_type TEXT NOT NULL DEFAULT 'DAILY_CHECKIN',
    claim_day_key TEXT NOT NULL,
    claim_date_ist TEXT,
    streak_day INTEGER,
    amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (amount_paise >= 0),
    reward_paise INTEGER NOT NULL DEFAULT 0 CHECK (reward_paise >= 0),
    ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    UNIQUE(user_id, reward_type, claim_day_key)
);

-- 22. Achievements Catalog
CREATE TABLE achievements (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    badge_icon TEXT NOT NULL,
    milestone_type TEXT NOT NULL CHECK (milestone_type IN ('TASKS_COMPLETED', 'CHECKIN_STREAK', 'STREAK_DAYS', 'REFERRALS_QUALIFIED', 'EARNINGS_PAISE')),
    target_value INTEGER NOT NULL CHECK (target_value > 0),
    reward_paise INTEGER NOT NULL CHECK (reward_paise > 0),
    is_active INTEGER NOT NULL DEFAULT 1
);

-- 23. User Achievements Progress & Claims
CREATE TABLE user_achievements (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    achievement_id TEXT NOT NULL REFERENCES achievements(id),
    ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
    claimed_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    unlocked_at TEXT,
    UNIQUE(user_id, achievement_id)
);

-- 24. Promotional Gift Codes
CREATE TABLE gift_codes (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    campaign_title TEXT,
    reward_paise INTEGER NOT NULL CHECK (reward_paise > 0),
    total_budget_paise INTEGER NOT NULL DEFAULT 0,
    max_redemptions INTEGER NOT NULL CHECK (max_redemptions > 0),
    current_redemptions INTEGER NOT NULL DEFAULT 0 CHECK (current_redemptions >= 0),
    redeemed_count INTEGER NOT NULL DEFAULT 0,
    min_completed_tasks_required INTEGER NOT NULL DEFAULT 0,
    min_tasks_required INTEGER NOT NULL DEFAULT 0,
    require_device_verified INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'EXPIRED', 'EXHAUSTED')),
    expires_at INTEGER NOT NULL,
    created_by_admin_id TEXT NOT NULL REFERENCES admin_users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 25. Gift Code Redemptions
CREATE TABLE gift_code_redemptions (
    id TEXT PRIMARY KEY,
    gift_code_id TEXT NOT NULL REFERENCES gift_codes(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    device_id TEXT NOT NULL REFERENCES device_profiles(device_id),
    reward_paise INTEGER NOT NULL,
    ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
    redeemed_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    UNIQUE(gift_code_id, user_id)
);

-- 26. Withdrawal Requests & Payout Lifecycle
CREATE TABLE withdrawal_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    device_id TEXT NOT NULL REFERENCES device_profiles(device_id),
    idempotency_key TEXT,
    requested_amount_paise INTEGER NOT NULL CHECK (requested_amount_paise >= 100),
    amount_paise INTEGER NOT NULL DEFAULT 0,
    platform_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_paise >= 0),
    fee_paise INTEGER NOT NULL DEFAULT 0,
    net_payout_paise INTEGER NOT NULL CHECK (net_payout_paise > 0),
    payout_method TEXT NOT NULL CHECK (payout_method IN ('UPI_ID', 'UPI', 'BANK_IMPS', 'PAYTM_WALLET', 'AMAZON_PAY')),
    upi_vpa TEXT,
    bank_account_holder TEXT,
    bank_account_name TEXT,
    bank_account_number_masked TEXT,
    bank_account_number TEXT,
    bank_ifsc TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN (
        'PENDING',
        'REQUESTED',
        'UNDER_REVIEW',
        'PROCESSING',
        'PAID',
        'REJECTED',
        'RETURNED'
    )),
    risk_score_at_request INTEGER NOT NULL DEFAULT 0,
    risk_flags_json TEXT NOT NULL DEFAULT '[]',
    lock_ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
    hold_ledger_tx_id TEXT,
    settlement_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
    refund_ledger_tx_id TEXT REFERENCES ledger_transactions(id),
    utr_reference_number TEXT,
    utr_number TEXT,
    gateway_reference_id TEXT,
    processed_by_admin_id TEXT REFERENCES admin_users(id),
    reviewed_by_admin_id TEXT REFERENCES admin_users(id),
    rejection_reason TEXT,
    requested_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    processed_at INTEGER
);

-- 27. Broadcast Campaigns (Canonical Default Status: DRAFT)
CREATE TABLE broadcast_campaigns (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    message_markdown TEXT NOT NULL,
    cta_button_text TEXT,
    cta_button_url TEXT,
    target_segment TEXT NOT NULL CHECK (target_segment IN ('ALL_USERS', 'ACTIVE_7D', 'PENDING_CHECKIN', 'HIGH_EARNERS')),
    total_recipients INTEGER NOT NULL DEFAULT 0,
    delivered_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'QUEUED', 'SENDING', 'COMPLETED', 'CANCELLED')),
    created_by_admin_id TEXT NOT NULL REFERENCES admin_users(id),
    scheduled_at INTEGER,
    completed_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 28. Support Tickets
CREATE TABLE support_tickets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    category TEXT NOT NULL CHECK (category IN ('WITHDRAWAL_DELAY', 'TASK_PROOF_DISPUTE', 'REFERRAL_MISSING', 'ACCOUNT_APPEAL', 'OTHER')),
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
    priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
    assigned_admin_id TEXT REFERENCES admin_users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 29. Support Ticket Messages
CREATE TABLE support_messages (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    sender_type TEXT NOT NULL CHECK (sender_type IN ('USER', 'ADMIN')),
    sender_id TEXT NOT NULL,
    message_text TEXT NOT NULL,
    attachment_r2_key TEXT,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 30. System Error Logs
CREATE TABLE error_logs (
    id TEXT PRIMARY KEY,
    service_surface TEXT NOT NULL DEFAULT 'API_WORKER',
    service_name TEXT NOT NULL DEFAULT 'WORKER_API',
    severity TEXT NOT NULL CHECK (severity IN ('WARN', 'ERROR', 'CRITICAL')),
    error_code TEXT NOT NULL,
    message TEXT NOT NULL,
    stack_trace TEXT,
    correlation_id TEXT,
    user_id TEXT,
    context_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- 31. Database Backups Metadata
CREATE TABLE database_backups (
    id TEXT PRIMARY KEY,
    r2_object_key TEXT UNIQUE NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    file_size_bytes INTEGER NOT NULL DEFAULT 0,
    row_count_summary_json TEXT NOT NULL DEFAULT '{}',
    sha256_checksum TEXT NOT NULL DEFAULT '',
    ledger_invariant_verified INTEGER NOT NULL DEFAULT 1,
    triggered_by_admin_id TEXT,
    triggered_by TEXT NOT NULL DEFAULT 'SYSTEM',
    status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER) * 1000)
);

-- ============================================================================
-- PHASE 3: CREATE PRODUCTION INDEXES (28 INDEXES)
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_singleton_super_owner ON admin_users(is_super_owner) WHERE is_super_owner = 1;
CREATE INDEX IF NOT EXISTS idx_admin_users_email ON admin_users(email);
CREATE INDEX IF NOT EXISTS idx_admin_users_telegram_id ON admin_users(telegram_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_token ON admin_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_id ON admin_sessions(admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_id ON admin_audit_logs(admin_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id);
CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users(referred_by_user_id);
CREATE INDEX IF NOT EXISTS idx_users_primary_device ON users(primary_device_id);

CREATE INDEX IF NOT EXISTS idx_device_profiles_fingerprint ON device_profiles(hardware_signature_hash);
CREATE INDEX IF NOT EXISTS idx_device_profiles_owner ON device_profiles(primary_owner_user_id);
CREATE INDEX IF NOT EXISTS idx_user_device_sessions_user ON user_device_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_device_security_logs_device ON device_security_logs(device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_device_security_logs_user ON device_security_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_device_change_requests_user ON device_change_requests(user_id, status);

CREATE INDEX IF NOT EXISTS idx_ledger_accounts_owner ON ledger_accounts(user_id, account_category);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_idempotency ON ledger_transactions(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_reference ON ledger_transactions(reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx_id ON ledger_entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_account_id ON ledger_entries(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_status_category ON tasks(status, category, sort_priority);
CREATE INDEX IF NOT EXISTS idx_task_submissions_user_status ON task_submissions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_task_submissions_task_status ON task_submissions(task_id, status);
CREATE INDEX IF NOT EXISTS idx_task_submissions_proof_hash ON task_submissions(proof_file_hash);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer_status ON referrals(referrer_user_id, funnel_status);
CREATE INDEX IF NOT EXISTS idx_user_reward_claims_user_type ON user_reward_claims(user_id, reward_type, claim_day_key);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user_status ON withdrawal_requests(user_id, status);

-- ============================================================================
-- PHASE 4: CREATE SECURITY & IMMUTABILITY TRIGGERS (8 TRIGGERS)
-- ============================================================================

-- 1. Prevent deletion of the permanent Super Owner
CREATE TRIGGER IF NOT EXISTS trg_protect_super_owner_delete
BEFORE DELETE ON admin_users
WHEN OLD.is_super_owner = 1
BEGIN
    SELECT RAISE(ABORT, 'SECURITY_VIOLATION: The Super Owner account cannot be deleted.');
END;

-- 2. Prevent demotion, suspension, or role alteration of the permanent Super Owner
CREATE TRIGGER IF NOT EXISTS trg_protect_super_owner_update
BEFORE UPDATE ON admin_users
WHEN OLD.is_super_owner = 1 AND (
    NEW.is_super_owner != 1 OR
    NEW.role_name != 'SUPER_OWNER' OR
    NEW.status != 'ACTIVE'
)
BEGIN
    SELECT RAISE(ABORT, 'SECURITY_VIOLATION: The Super Owner role and active status are permanent and cannot be downgraded.');
END;

-- 3. Immutable Admin Audit Logs (No UPDATE)
CREATE TRIGGER IF NOT EXISTS trg_immutable_admin_audit_update
BEFORE UPDATE ON admin_audit_logs
BEGIN
    SELECT RAISE(ABORT, 'COMPLIANCE_VIOLATION: Admin audit logs are append-only and cannot be modified.');
END;

-- 4. Immutable Admin Audit Logs (No DELETE)
CREATE TRIGGER IF NOT EXISTS trg_immutable_admin_audit_delete
BEFORE DELETE ON admin_audit_logs
BEGIN
    SELECT RAISE(ABORT, 'COMPLIANCE_VIOLATION: Admin audit logs are append-only and cannot be deleted.');
END;

-- 5. Immutable Double-Entry Ledger Transactions (No UPDATE)
CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_tx_update
BEFORE UPDATE ON ledger_transactions
BEGIN
    SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Ledger transactions cannot be modified. Post a reversing journal entry instead.');
END;

-- 6. Immutable Double-Entry Ledger Transactions (No DELETE)
CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_tx_delete
BEFORE DELETE ON ledger_transactions
BEGIN
    SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Ledger transactions cannot be deleted.');
END;

-- 7. Immutable Double-Entry Ledger Entries (No UPDATE)
CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_entries_update
BEFORE UPDATE ON ledger_entries
BEGIN
    SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Ledger entries cannot be modified.');
END;

-- 8. Immutable Double-Entry Ledger Entries (No DELETE)
CREATE TRIGGER IF NOT EXISTS trg_immutable_ledger_entries_delete
BEFORE DELETE ON ledger_entries
BEGIN
    SELECT RAISE(ABORT, 'LEDGER_IMMUTABILITY_VIOLATION: Ledger entries cannot be deleted.');
END;

-- ============================================================================
-- PHASE 5: PRODUCTION BOOTSTRAP DATA (ZERO FICTITIOUS BALANCES, ZERO FAKE USERS)
-- ============================================================================

-- 5.1 Official Platform Configuration & Withdrawal Rules (Idempotent Upsert)
INSERT OR REPLACE INTO system_settings (setting_key, setting_value_json, description, updated_by_admin_id)
VALUES (
    'platform_config',
    '{"minWithdrawalPaise":5000,"withdrawalFeePaise":0,"referralRewardPaise":500,"referredWelcomeBonusPaise":250,"maxReferralsPerUser":50,"minReferralsForWithdrawal":2,"requireChannelVerifyForReferral":true,"requireDeviceVerifyForReferral":true,"requireFirstTaskForReferral":true,"checkinEnabled":true,"defaultDailyCheckinPaise":100,"spinEnabled":true,"spinWheelEnabled":true,"dailySpinLimit":2,"weeklySpinLimit":10,"scratchEnabled":true,"scratchCardEnabled":true,"dailyScratchLimit":2,"weeklyScratchLimit":10,"weeklyLimitsEnabled":true,"botUsername":"CashVibeofficialbot","botUrl":"https://t.me/CashVibeofficialbot","officialBotUsername":"@CashVibeofficialbot","officialBotLink":"https://t.me/CashVibeofficialbot","mandatoryUpdatesChannel":"@cashvibeUpdates","updatesChannelUrl":"https://t.me/cashvibeUpdates","officialChannelUsername":"@cashvibeUpdates","officialChannelLink":"https://t.me/cashvibeUpdates","mandatoryDiscussionGroup":"@Cashvibehelp","supportGroupUrl":"https://t.me/Cashvibehelp","discussionGroupUrl":"https://t.me/Cashvibehelp","officialSupportUsername":"@Cashvibehelp","officialSupportLink":"https://t.me/Cashvibehelp","privateProofChannelInviteLink":"https://t.me/+X8UMeAAey_xjOTll"}',
    'Core CashVibe production reward, referral, withdrawal, and official Telegram links configuration',
    'admin_super_owner'
);

-- 5.2 Permanent Super Owner Non-Credential Metadata Synchronization
-- STRICT AUTHENTICATION SAFETY:
--   - NEVER touches `password_hash`, `totp_secret`, or `totp_enabled`.
--   - NEVER overwrites an existing Super Owner account with SETUP_REQUIRED.
--   - Only ensures canonical identity metadata (`cashbibe@334356`, Telegram ID `8670903515`,
--     `SUPER_OWNER`, `is_super_owner = 1`, `ACTIVE`, and full RBAC permissions).
UPDATE admin_users
SET email = 'cashbibe@334356',
    username = 'cashbibe@334356',
    telegram_id = '8670903515',
    role_name = 'SUPER_OWNER',
    is_super_owner = 1,
    status = 'ACTIVE',
    permissions_json = '{"users.view":true,"users.manage":true,"users.wallet_adjust":true,"tasks.manage":true,"submissions.review":true,"withdrawals.process":true,"rewards.configure":true,"giftcodes.manage":true,"broadcast.send":true,"system.configure":true,"admins.manage":true}'
WHERE is_super_owner = 1
   OR id = 'admin_super_owner'
   OR email = 'cashbibe@334356'
   OR telegram_id = '8670903515';

-- Remove any legacy demo non-Super-Owner admin records if present
DELETE FROM admin_users
WHERE is_super_owner = 0
  AND email IN ('ops_admin@cashvibe.in', 'finance@cashvibe.in', 'moderator@cashvibe.in');

-- 5.3 Double-Entry System Chart of Accounts (Initialized at Legitimate ZERO Balance — 0 Paise)
INSERT OR IGNORE INTO ledger_accounts (
    id,
    account_code,
    user_id,
    account_category,
    account_type,
    owner_type,
    owner_id,
    currency,
    normal_balance_side,
    total_debits_paise,
    total_credits_paise,
    current_balance_paise,
    version,
    status
) VALUES
    ('sys_acct_treasury', 'SYS:TREASURY:INR', NULL, 'SYSTEM_TREASURY_ASSET', 'PLATFORM_TREASURY', 'SYSTEM', 'CASHVIBE_CORE', 'INR', 'CREDIT', 0, 0, 0, 1, 'ACTIVE'),
    ('sys_acct_reward_expense', 'SYS:REWARD_EXPENSE:INR', NULL, 'SYSTEM_REWARD_EXPENSE', 'PLATFORM_REWARD_EXPENSE', 'SYSTEM', 'CASHVIBE_CORE', 'INR', 'DEBIT', 0, 0, 0, 1, 'ACTIVE'),
    ('sys_acct_fee_revenue', 'SYS:FEE_REVENUE:INR', NULL, 'SYSTEM_FEE_REVENUE', 'PLATFORM_FEE_REVENUE', 'SYSTEM', 'CASHVIBE_CORE', 'INR', 'CREDIT', 0, 0, 0, 1, 'ACTIVE');

-- 5.3b Canonical Internal Advertiser (Prevents FOREIGN KEY constraint failure on tasks.advertiser_id)
INSERT OR IGNORE INTO advertisers (
    id,
    company_name,
    contact_email,
    telegram_handle,
    escrow_account_id,
    status
) VALUES (
    'adv_cashvibe_internal',
    'CashVibe Official Internal Campaigns',
    'cashbibe@334356',
    '@CashVibeofficialbot',
    'sys_acct_treasury',
    'ACTIVE'
);

-- 5.4 Daily Check-In 7-Day Reward Ladder
INSERT OR IGNORE INTO reward_rules (rule_key, rule_type, config_json, is_active, updated_by_admin_id)
VALUES (
    'daily_checkin_ladder',
    'DAILY_CHECKIN_LADDER',
    '{"days":[{"day":1,"rewardPaise":100,"paise":100,"label":"₹1.00"},{"day":2,"rewardPaise":150,"paise":150,"label":"₹1.50"},{"day":3,"rewardPaise":200,"paise":200,"label":"₹2.00"},{"day":4,"rewardPaise":250,"paise":250,"label":"₹2.50"},{"day":5,"rewardPaise":300,"paise":300,"label":"₹3.00"},{"day":6,"rewardPaise":400,"paise":400,"label":"₹4.00"},{"day":7,"rewardPaise":1000,"paise":1000,"label":"₹10.00"}]}',
    1,
    (SELECT id FROM admin_users WHERE is_super_owner = 1 LIMIT 1)
);

-- 5.5 Spin Wheel Slices (Probability Weights Sum to 100%)
INSERT OR IGNORE INTO spin_wheel_slices (id, label, reward_paise, probability_weight, color_hex, is_jackpot, is_active, sort_order)
VALUES
    ('spin_01', '₹0.50', 50, 40, '#8B5CF6', 0, 1, 1),
    ('spin_02', '₹1.00', 100, 30, '#EC4899', 0, 1, 2),
    ('spin_03', '₹2.00', 200, 15, '#10B981', 0, 1, 3),
    ('spin_04', '₹5.00', 500, 10, '#F59E0B', 0, 1, 4),
    ('spin_05', '₹10.00', 1000, 4, '#3B82F6', 0, 1, 5),
    ('spin_06', '₹25 Jackpot', 2500, 1, '#EF4444', 1, 1, 6);

-- 5.6 Scratch Card Pools (Probability Weights Sum to 100%)
INSERT OR IGNORE INTO scratch_card_pools (id, tier_name, min_reward_paise, max_reward_paise, probability_weight, daily_limit_per_user, is_active)
VALUES
    ('scratch_bronze', 'Spark Scratch', 50, 200, 75, 1, 1),
    ('scratch_silver', 'Vibe Gold Scratch', 200, 600, 20, 1, 1),
    ('scratch_gold', 'Royal Diamond Scratch', 600, 1500, 5, 1, 1);

-- 5.7 Achievements & Milestone Catalog (Referral ₹25 milestone removed for safe referral economics)
INSERT OR IGNORE INTO achievements (id, code, title, description, badge_icon, milestone_type, target_value, reward_paise, is_active)
VALUES
    ('ach_first_task', 'FIRST_VIBE', 'First Vibe Earner', 'Complete your first verified task', 'Zap', 'TASKS_COMPLETED', 1, 200, 1),
    ('ach_streak_7', 'STREAK_MASTER', '7-Day Streak Master', 'Check in for 7 consecutive days', 'Flame', 'CHECKIN_STREAK', 7, 500, 1),
    ('ach_earn_500', 'PRO_EARNER', '₹500 Club', 'Reach ₹500 in lifetime verified earnings', 'Trophy', 'EARNINGS_PAISE', 50000, 1500, 1);

UPDATE achievements SET is_active = 0 WHERE id = 'ach_refer_5' OR code = 'SQUAD_LEADER' OR milestone_type = 'REFERRALS_QUALIFIED';

