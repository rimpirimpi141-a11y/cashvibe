-- ============================================================================
-- CashVibe D1 Migration 0002: Non-Destructive Production Bootstrap & Super Owner Configuration
-- Database: cashvibe-db (0692fa7a-b07a-427f-abee-8e4425e559ed)
-- Super Owner Login Identifier: cashbibe@334356 | Telegram Super Owner ID: 8670903515
-- ============================================================================

-- 1. Ensure Global Platform Configuration exists with Official Telegram Links & Min 2 Referrals Rule
INSERT OR IGNORE INTO system_settings (setting_key, setting_value_json, description, updated_by_admin_id, updated_at)
VALUES (
  'platform_config',
  '{"appName":"CashVibe","botUsername":"CashVibeofficialbot","botUrl":"https://t.me/CashVibeofficialbot","officialBotUrl":"https://t.me/CashVibeofficialbot","mandatoryUpdatesChannel":"@cashvibeUpdates","updatesChannelUrl":"https://t.me/cashvibeUpdates","updateChannelUrl":"https://t.me/cashvibeUpdates","mandatoryDiscussionGroup":"@Cashvibehelp","supportGroupUrl":"https://t.me/Cashvibehelp","discussionGroupUrl":"https://t.me/Cashvibehelp","maintenanceMode":false,"minWithdrawalPaise":5000,"maxDailyWithdrawalPaise":500000,"withdrawalFeePaise":0,"referralRewardPaise":500,"referredWelcomeBonusPaise":250,"maxReferralsPerUser":50,"minReferralsForWithdrawal":2,"requireChannelVerifyForReferral":true,"requireDeviceVerifyForReferral":true,"requireFirstTaskForReferral":true,"blockSameDeviceReferrals":true,"strictOneAccountPerDevice":true,"checkinEnabled":true,"defaultDailyCheckinPaise":100,"spinEnabled":true,"dailySpinLimit":2,"weeklySpinLimit":10,"scratchEnabled":true,"dailyScratchLimit":2,"weeklyScratchLimit":10,"weeklyLimitsEnabled":true}',
  'Core platform operational and reward parameters',
  'admin_super_owner',
  1764960000000
);

-- 2. Ensure Permanent Super Owner (cashbibe@334356 / Telegram ID 8670903515) exists without hardcoded password
INSERT OR IGNORE INTO admin_users (
  id, email, username, telegram_id, password_hash, totp_secret, totp_enabled,
  role_name, is_super_owner, permissions_json, status, last_login_at, created_at, updated_at
) VALUES (
  'admin_super_owner',
  'cashbibe@334356',
  'cashbibe@334356',
  '8670903515',
  'SETUP_REQUIRED',
  'SETUP_REQUIRED_RANDOM_ON_INIT',
  1,
  'SUPER_OWNER',
  1,
  '{"analytics.view":true,"users.view":true,"users.manage":true,"users.wallet_adjust":true,"tasks.manage":true,"advertisers.manage":true,"submissions.review":true,"withdrawals.view":true,"withdrawals.process":true,"rewards.configure":true,"giftcodes.manage":true,"broadcast.send":true,"support.manage":true,"system.monitor":true,"system.configure":true,"admins.manage":true}',
  'ACTIVE',
  NULL,
  1764960000000,
  1764960000000
);

-- Non-destructively ensure existing Super Owner row uses cashbibe@334356 and Telegram ID 8670903515
UPDATE admin_users
SET email = 'cashbibe@334356',
    username = 'cashbibe@334356',
    telegram_id = '8670903515',
    updated_at = 1764960000000
WHERE is_super_owner = 1;

-- 3. Ensure Core System Chart of Accounts (Double-Entry Core) exists
INSERT OR IGNORE INTO ledger_accounts (
  id, account_code, user_id, account_category, normal_balance_side,
  total_debits_paise, total_credits_paise, current_balance_paise, version, created_at, updated_at
) VALUES
  ('sys_acct_treasury', 'SYS:TREASURY_ASSET', NULL, 'PLATFORM_TREASURY_ASSET', 'DEBIT', 50000000, 0, 50000000, 1, 1764960000000, 1764960000000),
  ('sys_acct_reward_expense', 'SYS:REWARD_EXPENSE_POOL', NULL, 'PLATFORM_REWARD_EXPENSE', 'CREDIT', 0, 25000000, 25000000, 1, 1764960000000, 1764960000000),
  ('sys_acct_fee_revenue', 'SYS:FEE_REVENUE', NULL, 'PLATFORM_FEE_REVENUE', 'CREDIT', 0, 0, 0, 1, 1764960000000, 1764960000000);

-- 4. Ensure Daily Check-in Ladder, Spin Wheel Slices (100% total), and Scratch Card Pools (100% total) exist
INSERT OR IGNORE INTO reward_rules (rule_key, config_json, is_enabled, updated_at)
VALUES (
  'daily_checkin_ladder',
  '{"days":[{"day":1,"rewardPaise":100,"label":"₹1.00"},{"day":2,"rewardPaise":150,"label":"₹1.50"},{"day":3,"rewardPaise":200,"label":"₹2.00"},{"day":4,"rewardPaise":250,"label":"₹2.50"},{"day":5,"rewardPaise":300,"label":"₹3.00"},{"day":6,"rewardPaise":400,"label":"₹4.00"},{"day":7,"rewardPaise":1000,"label":"₹10.00 Mega Chest"}]}',
  1,
  1764960000000
);

INSERT OR IGNORE INTO spin_wheel_slices (id, label, reward_paise, probability_weight, color_hex, daily_global_limit, sort_order, is_active)
VALUES
  ('slice_1', '₹0.50 Spark', 50, 35, '#10B981', NULL, 1, 1),
  ('slice_2', '₹1.00 Boost', 100, 30, '#3B82F6', NULL, 2, 1),
  ('slice_3', '₹2.50 Gem', 250, 20, '#8B5CF6', NULL, 3, 1),
  ('slice_4', '₹5.00 Star', 500, 10, '#F59E0B', NULL, 4, 1),
  ('slice_5', '₹10.00 Crown', 1000, 4, '#EC4899', NULL, 5, 1),
  ('slice_6', '₹25.00 Jackpot', 2500, 1, '#D97706', NULL, 6, 1);

INSERT OR IGNORE INTO scratch_card_pools (id, tier_name, min_reward_paise, max_reward_paise, probability_weight, accent_color, is_active)
VALUES
  ('scratch_emerald', 'Emerald Scratch', 100, 300, 65, '#10B981', 1),
  ('scratch_royal', 'Royal Purple Scratch', 300, 750, 28, '#8B5CF6', 1),
  ('scratch_gold', 'Radiant Gold Jackpot', 800, 2000, 7, '#F59E0B', 1);
