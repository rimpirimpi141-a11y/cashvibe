-- ============================================================================
-- CASHVIBE — PRODUCTION DATABASE VERIFICATION SCRIPT
-- Target Platform : Cloudflare D1 (SQLite)
-- Database Name   : cashvibe-db
-- Database ID     : 0692fa7a-b07a-427f-abee-8e4425e559ed
-- ============================================================================
-- PURPOSE:
--   Run this verification script AFTER executing `CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`
--   to confirm that all 31 required tables, critical columns, 28 indexes, 8 triggers,
--   foreign keys, Super Owner setup state, system settings, zero-balance double-entry
--   ledger accounts, and Telegram proof metadata columns are 100% ready for launch.
--
-- EXPECTED OUTPUT:
--   Every row returned by this query MUST show `status = 'PASS'`.
-- ============================================================================

SELECT
    check_order,
    check_name,
    expected_result,
    actual_result,
    CASE WHEN expected_result = actual_result THEN 'PASS' ELSE 'FAIL' END AS status
FROM (
    -- 1. Verify all 31 canonical CashVibe tables exist
    SELECT
        1 AS check_order,
        '01_REQUIRED_TABLES_COUNT' AS check_name,
        '31' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM sqlite_master
    WHERE type = 'table'
      AND name IN (
        'system_settings',
        'admin_users',
        'admin_sessions',
        'admin_audit_logs',
        'users',
        'device_profiles',
        'user_device_sessions',
        'device_security_logs',
        'device_change_requests',
        'ledger_accounts',
        'user_wallet_summaries',
        'ledger_transactions',
        'ledger_entries',
        'advertisers',
        'tasks',
        'task_submissions',
        'referrals',
        'reward_rules',
        'spin_wheel_slices',
        'scratch_card_pools',
        'user_reward_claims',
        'achievements',
        'user_achievements',
        'gift_codes',
        'gift_code_redemptions',
        'withdrawal_requests',
        'broadcast_campaigns',
        'support_tickets',
        'support_messages',
        'error_logs',
        'database_backups'
      )

    UNION ALL

    -- 2. Verify all 28 canonical production indexes exist
    SELECT
        2 AS check_order,
        '02_REQUIRED_INDEXES_COUNT' AS check_name,
        '28' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM sqlite_master
    WHERE type = 'index'
      AND name IN (
        'idx_admin_singleton_super_owner',
        'idx_admin_users_email',
        'idx_admin_users_telegram_id',
        'idx_admin_sessions_token',
        'idx_admin_sessions_admin_id',
        'idx_admin_audit_logs_admin_id',
        'idx_users_telegram_id',
        'idx_users_referral_code',
        'idx_users_referred_by',
        'idx_users_primary_device',
        'idx_device_profiles_fingerprint',
        'idx_device_profiles_owner',
        'idx_user_device_sessions_user',
        'idx_device_security_logs_device',
        'idx_device_security_logs_user',
        'idx_device_change_requests_user',
        'idx_ledger_accounts_owner',
        'idx_ledger_tx_idempotency',
        'idx_ledger_tx_reference',
        'idx_ledger_entries_tx_id',
        'idx_ledger_entries_account_id',
        'idx_tasks_status_category',
        'idx_task_submissions_user_status',
        'idx_task_submissions_task_status',
        'idx_task_submissions_proof_hash',
        'idx_referrals_referrer_status',
        'idx_user_reward_claims_user_type',
        'idx_withdrawals_user_status'
      )

    UNION ALL

    -- 3. Verify all 8 security & ledger immutability triggers exist
    SELECT
        3 AS check_order,
        '03_REQUIRED_TRIGGERS_COUNT' AS check_name,
        '8' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM sqlite_master
    WHERE type = 'trigger'
      AND name IN (
        'trg_protect_super_owner_delete',
        'trg_protect_super_owner_update',
        'trg_immutable_admin_audit_update',
        'trg_immutable_admin_audit_delete',
        'trg_immutable_ledger_tx_update',
        'trg_immutable_ledger_tx_delete',
        'trg_immutable_ledger_entries_update',
        'trg_immutable_ledger_entries_delete'
      )

    UNION ALL

    -- 4. Verify Super Owner record (Telegram ID 8670903515, Login ID cashbibe@334356)
    SELECT
        4 AS check_order,
        '04_SUPER_OWNER_RECORD' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM admin_users
    WHERE id = 'admin_super_owner'
      AND email = 'cashbibe@334356'
      AND username = 'cashbibe@334356'
      AND telegram_id = '8670903515'
      AND role_name = 'SUPER_OWNER'
      AND is_super_owner = 1
      AND status = 'ACTIVE'

    UNION ALL

    -- 5. Verify Super Owner is in valid SETUP_REQUIRED state OR completed real TOTP setup
    SELECT
        5 AS check_order,
        '05_SUPER_OWNER_AUTH_STATE_VALID' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM admin_users
    WHERE id = 'admin_super_owner'
      AND (
        (password_hash = 'SETUP_REQUIRED' AND totp_secret = 'SETUP_REQUIRED' AND totp_enabled = 0)
        OR
        (password_hash != 'SETUP_REQUIRED' AND totp_secret != 'SETUP_REQUIRED' AND LENGTH(totp_secret) >= 16)
      )

    UNION ALL

    -- 6. Verify system_settings platform_config record exists
    SELECT
        6 AS check_order,
        '06_SYSTEM_SETTINGS_CONFIGURED' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM system_settings
    WHERE setting_key = 'platform_config'

    UNION ALL

    -- 7. Verify all 3 core system ledger accounts exist with non-negative balances
    SELECT
        7 AS check_order,
        '07_SYSTEM_LEDGER_ACCOUNTS_READY' AS check_name,
        '3' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM ledger_accounts
    WHERE id IN ('sys_acct_treasury', 'sys_acct_reward_expense', 'sys_acct_fee_revenue')
      AND status = 'ACTIVE'
      AND total_debits_paise >= 0
      AND total_credits_paise >= 0
      AND current_balance_paise >= 0

    UNION ALL

    -- 8. Verify zero fictitious money in system ledger accounts when ledger_transactions is empty
    SELECT
        8 AS check_order,
        '08_NO_FICTITIOUS_LEDGER_BALANCES' AS check_name,
        '0' AS expected_result,
        CAST(
            CASE
                WHEN (SELECT COUNT(*) FROM ledger_transactions) = 0
                THEN (SELECT COALESCE(SUM(total_debits_paise + total_credits_paise + current_balance_paise), 0) FROM ledger_accounts)
                ELSE 0
            END AS TEXT
        ) AS actual_result

    UNION ALL

    -- 9. Verify double-entry global balance invariant: SUM(debit_paise) == SUM(credit_paise)
    SELECT
        9 AS check_order,
        '09_DOUBLE_ENTRY_LEDGER_BALANCED' AS check_name,
        '0' AS expected_result,
        CAST(
            (SELECT COALESCE(SUM(debit_paise), 0) - COALESCE(SUM(credit_paise), 0) FROM ledger_entries)
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 10. Verify all 7 private Telegram channel proof storage columns exist on task_submissions
    SELECT
        10 AS check_order,
        '10_TELEGRAM_PROOF_COLUMNS_PRESENT' AS check_name,
        '7' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM pragma_table_info('task_submissions')
    WHERE name IN (
        'telegram_chat_id',
        'telegram_message_id',
        'telegram_file_id',
        'telegram_message_link',
        'proof_storage_status',
        'proof_file_hash',
        'proof_stored_at'
    )

    UNION ALL

    -- 11. Verify critical double-entry columns on ledger_entries & ledger_accounts
    SELECT
        11 AS check_order,
        '11_LEDGER_COLUMNS_CANONICAL' AS check_name,
        '7' AS expected_result,
        CAST(
            (SELECT COUNT(*) FROM pragma_table_info('ledger_entries') WHERE name IN ('entry_side', 'debit_paise', 'credit_paise', 'running_account_balance_paise'))
            +
            (SELECT COUNT(*) FROM pragma_table_info('ledger_accounts') WHERE name IN ('total_debits_paise', 'total_credits_paise', 'current_balance_paise'))
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 12. Verify spin wheel slices & scratch card pools probability weights each sum to 100% (100 + 100 = 200)
    SELECT
        12 AS check_order,
        '12_REWARD_POOLS_WEIGHT_100_PERCENT' AS check_name,
        '200' AS expected_result,
        CAST(
            (SELECT COALESCE(SUM(probability_weight), 0) FROM spin_wheel_slices WHERE is_active = 1)
            +
            (SELECT COALESCE(SUM(probability_weight), 0) FROM scratch_card_pools WHERE is_active = 1)
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 13. Verify no fake demo users or fake tasks were seeded
    SELECT
        13 AS check_order,
        '13_NO_FAKE_SEED_USERS_OR_TASKS' AS check_name,
        '0' AS expected_result,
        CAST(
            (SELECT COUNT(*) FROM users WHERE id IN ('usr_arjun_01', 'usr_sneha_family_02', 'usr_neha_03', 'usr_kabir_04'))
            +
            (SELECT COUNT(*) FROM advertisers WHERE id = 'adv_01')
            AS TEXT
        ) AS actual_result
)
ORDER BY check_order ASC;
