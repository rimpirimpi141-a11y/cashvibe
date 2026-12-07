-- ============================================================================
-- CASHVIBE — PRODUCTION DATABASE VERIFICATION SCRIPT (18 DIAGNOSTIC CHECKS)
-- Target Platform : Cloudflare D1 (SQLite)
-- Database Name   : cashvibe-db
-- Database ID     : 0692fa7a-b07a-427f-abee-8e4425e559ed
-- ============================================================================
-- PURPOSE:
--   Run this verification script AFTER executing `CASHVIBE_FINAL_PRODUCTION_DATABASE.sql`
--   to confirm that all 31 required tables, all backend-required columns, 28 indexes,
--   8 triggers, canonical column defaults, preserved Super Owner password hash &
--   TOTP configuration (`totp_enabled = 1`), system settings, zero-balance double-entry
--   ledger accounts, per-transaction ledger balance, separate spin/scratch probability
--   totals (100% each), and Telegram proof metadata columns are 100% ready for launch.
--
-- EXPECTED OUTPUT:
--   Every row (Checks 1 through 18) returned by this query MUST show `status = 'PASS'`.
--
-- FOREIGN KEY INTEGRITY CHECK (Run as a separate D1 command if desired):
--   npx wrangler d1 execute cashvibe-db --remote --command="PRAGMA foreign_key_check;"
--   (Expected output: 0 rows returned = 0 foreign key violations)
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

    -- 4. Verify Super Owner exists with canonical identity (cashbibe@334356 / Telegram ID 8670903515)
    SELECT
        4 AS check_order,
        '04_SUPER_OWNER_IDENTITY' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM admin_users
    WHERE email = 'cashbibe@334356'
      AND telegram_id = '8670903515'
      AND role_name = 'SUPER_OWNER'
      AND is_super_owner = 1
      AND status = 'ACTIVE'

    UNION ALL

    -- 5. Verify Super Owner password_hash is preserved and NOT 'SETUP_REQUIRED'
    SELECT
        5 AS check_order,
        '05_SUPER_OWNER_PASSWORD_HASH_PRESERVED' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM admin_users
    WHERE is_super_owner = 1
      AND email = 'cashbibe@334356'
      AND password_hash IS NOT NULL
      AND TRIM(password_hash) != ''
      AND password_hash != 'SETUP_REQUIRED'
      AND password_hash NOT LIKE 'SETUP_REQUIRED%'
      AND password_hash NOT LIKE 'PENDING_TOTP_CONFIRM:%'

    UNION ALL

    -- 6. Verify Super Owner totp_secret is preserved and NOT 'SETUP_REQUIRED'
    SELECT
        6 AS check_order,
        '06_SUPER_OWNER_TOTP_SECRET_PRESERVED' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM admin_users
    WHERE is_super_owner = 1
      AND email = 'cashbibe@334356'
      AND totp_secret IS NOT NULL
      AND TRIM(totp_secret) != ''
      AND totp_secret != 'SETUP_REQUIRED'
      AND LENGTH(TRIM(totp_secret)) >= 16

    UNION ALL

    -- 7. Verify Super Owner totp_enabled remains 1
    SELECT
        7 AS check_order,
        '07_SUPER_OWNER_TOTP_ENABLED_PRESERVED' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM admin_users
    WHERE is_super_owner = 1
      AND email = 'cashbibe@334356'
      AND totp_enabled = 1

    UNION ALL

    -- 8. Verify system_settings contains platform_config
    SELECT
        8 AS check_order,
        '08_SYSTEM_SETTINGS_CONFIGURED' AS check_name,
        '1' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM system_settings
    WHERE setting_key = 'platform_config'

    UNION ALL

    -- 9. Verify all 3 core system ledger accounts exist with non-negative balances
    SELECT
        9 AS check_order,
        '09_SYSTEM_LEDGER_ACCOUNTS_READY' AS check_name,
        '3' AS expected_result,
        CAST(COUNT(*) AS TEXT) AS actual_result
    FROM ledger_accounts
    WHERE id IN ('sys_acct_treasury', 'sys_acct_reward_expense', 'sys_acct_fee_revenue')
      AND status = 'ACTIVE'
      AND total_debits_paise >= 0
      AND total_credits_paise >= 0
      AND current_balance_paise >= 0

    UNION ALL

    -- 10. Verify zero fictitious opening balances in ledger_accounts when ledger_transactions is empty
    SELECT
        10 AS check_order,
        '10_NO_FICTITIOUS_OPENING_BALANCES' AS check_name,
        '0' AS expected_result,
        CAST(
            CASE
                WHEN (SELECT COUNT(*) FROM ledger_transactions) = 0
                THEN (SELECT COALESCE(SUM(total_debits_paise + total_credits_paise + current_balance_paise), 0) FROM ledger_accounts)
                ELSE 0
            END AS TEXT
        ) AS actual_result

    UNION ALL

    -- 11. Verify double-entry ledger is balanced PER TRANSACTION (0 unbalanced transactions and 0 orphan entries)
    SELECT
        11 AS check_order,
        '11_LEDGER_BALANCED_PER_TRANSACTION' AS check_name,
        '0' AS expected_result,
        CAST(
            (
                SELECT COUNT(*)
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
            )
            +
            (
                SELECT COUNT(*)
                FROM ledger_entries le
                LEFT JOIN ledger_transactions lt ON lt.id = le.transaction_id
                WHERE lt.id IS NULL
            )
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 12. Verify all 7 private Telegram channel proof storage columns exist on task_submissions
    SELECT
        12 AS check_order,
        '12_TELEGRAM_PROOF_COLUMNS_PRESENT' AS check_name,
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

    -- 13. Verify required financial columns across ledger_accounts, ledger_transactions, ledger_entries, and user_wallet_summaries
    SELECT
        13 AS check_order,
        '13_REQUIRED_FINANCIAL_COLUMNS_PRESENT' AS check_name,
        '12' AS expected_result,
        CAST(
            (SELECT COUNT(*) FROM pragma_table_info('ledger_entries') WHERE name IN ('entry_side', 'debit_paise', 'credit_paise', 'running_account_balance_paise'))
            +
            (SELECT COUNT(*) FROM pragma_table_info('ledger_accounts') WHERE name IN ('normal_balance_side', 'total_debits_paise', 'total_credits_paise', 'current_balance_paise'))
            +
            (SELECT COUNT(*) FROM pragma_table_info('ledger_transactions') WHERE name IN ('idempotency_key', 'total_amount_paise'))
            +
            (SELECT COUNT(*) FROM pragma_table_info('user_wallet_summaries') WHERE name IN ('available_paise', 'pending_paise'))
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 14. Verify spin wheel slices probability weights sum to 100%
    SELECT
        14 AS check_order,
        '14_SPIN_PROBABILITY_TOTAL_100' AS check_name,
        '100' AS expected_result,
        CAST(
            (SELECT COALESCE(SUM(probability_weight), 0) FROM spin_wheel_slices WHERE is_active = 1)
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 15. Verify scratch card pools probability weights sum to 100%
    SELECT
        15 AS check_order,
        '15_SCRATCH_PROBABILITY_TOTAL_100' AS check_name,
        '100' AS expected_result,
        CAST(
            (SELECT COALESCE(SUM(probability_weight), 0) FROM scratch_card_pools WHERE is_active = 1)
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 16. Verify no demo users, demo advertisers, demo tasks, or demo submissions exist
    SELECT
        16 AS check_order,
        '16_NO_DEMO_DATA_SEEDED' AS check_name,
        '0' AS expected_result,
        CAST(
            (SELECT COUNT(*) FROM users WHERE id IN ('usr_arjun_01', 'usr_sneha_family_02', 'usr_neha_03', 'usr_kabir_04'))
            +
            (SELECT COUNT(*) FROM advertisers WHERE id = 'adv_01')
            +
            (SELECT COUNT(*) FROM tasks WHERE id LIKE 'tsk_demo_%')
            +
            (SELECT COUNT(*) FROM task_submissions WHERE id LIKE 'sub_demo_%')
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 17. Verify canonical column defaults (tasks.status='DRAFT', task_submissions.proof_storage_status='PENDING_UPLOAD', broadcast_campaigns.status='DRAFT')
    SELECT
        17 AS check_order,
        '17_CANONICAL_COLUMN_DEFAULTS' AS check_name,
        '3' AS expected_result,
        CAST(
            (SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'status' AND dflt_value = '''DRAFT''')
            +
            (SELECT COUNT(*) FROM pragma_table_info('task_submissions') WHERE name = 'proof_storage_status' AND dflt_value = '''PENDING_UPLOAD''')
            +
            (SELECT COUNT(*) FROM pragma_table_info('broadcast_campaigns') WHERE name = 'status' AND dflt_value = '''DRAFT''')
            AS TEXT
        ) AS actual_result

    UNION ALL

    -- 18. Verify all 31 tables have their backend-required primary key / core columns
    SELECT
        18 AS check_order,
        '18_ALL_31_TABLES_SCHEMA_VALID' AS check_name,
        '31' AS expected_result,
        CAST(
            (SELECT CASE WHEN COUNT(*) >= 5 THEN 1 ELSE 0 END FROM pragma_table_info('system_settings')) +
            (SELECT CASE WHEN COUNT(*) >= 18 THEN 1 ELSE 0 END FROM pragma_table_info('admin_users')) +
            (SELECT CASE WHEN COUNT(*) >= 9 THEN 1 ELSE 0 END FROM pragma_table_info('admin_sessions')) +
            (SELECT CASE WHEN COUNT(*) >= 11 THEN 1 ELSE 0 END FROM pragma_table_info('admin_audit_logs')) +
            (SELECT CASE WHEN COUNT(*) >= 30 THEN 1 ELSE 0 END FROM pragma_table_info('users')) +
            (SELECT CASE WHEN COUNT(*) >= 27 THEN 1 ELSE 0 END FROM pragma_table_info('device_profiles')) +
            (SELECT CASE WHEN COUNT(*) >= 16 THEN 1 ELSE 0 END FROM pragma_table_info('user_device_sessions')) +
            (SELECT CASE WHEN COUNT(*) >= 11 THEN 1 ELSE 0 END FROM pragma_table_info('device_security_logs')) +
            (SELECT CASE WHEN COUNT(*) >= 14 THEN 1 ELSE 0 END FROM pragma_table_info('device_change_requests')) +
            (SELECT CASE WHEN COUNT(*) >= 16 THEN 1 ELSE 0 END FROM pragma_table_info('ledger_accounts')) +
            (SELECT CASE WHEN COUNT(*) >= 13 THEN 1 ELSE 0 END FROM pragma_table_info('user_wallet_summaries')) +
            (SELECT CASE WHEN COUNT(*) >= 13 THEN 1 ELSE 0 END FROM pragma_table_info('ledger_transactions')) +
            (SELECT CASE WHEN COUNT(*) >= 9 THEN 1 ELSE 0 END FROM pragma_table_info('ledger_entries')) +
            (SELECT CASE WHEN COUNT(*) >= 7 THEN 1 ELSE 0 END FROM pragma_table_info('advertisers')) +
            (SELECT CASE WHEN COUNT(*) >= 50 THEN 1 ELSE 0 END FROM pragma_table_info('tasks')) +
            (SELECT CASE WHEN COUNT(*) >= 29 THEN 1 ELSE 0 END FROM pragma_table_info('task_submissions')) +
            (SELECT CASE WHEN COUNT(*) >= 16 THEN 1 ELSE 0 END FROM pragma_table_info('referrals')) +
            (SELECT CASE WHEN COUNT(*) >= 6 THEN 1 ELSE 0 END FROM pragma_table_info('reward_rules')) +
            (SELECT CASE WHEN COUNT(*) >= 8 THEN 1 ELSE 0 END FROM pragma_table_info('spin_wheel_slices')) +
            (SELECT CASE WHEN COUNT(*) >= 7 THEN 1 ELSE 0 END FROM pragma_table_info('scratch_card_pools')) +
            (SELECT CASE WHEN COUNT(*) >= 12 THEN 1 ELSE 0 END FROM pragma_table_info('user_reward_claims')) +
            (SELECT CASE WHEN COUNT(*) >= 9 THEN 1 ELSE 0 END FROM pragma_table_info('achievements')) +
            (SELECT CASE WHEN COUNT(*) >= 6 THEN 1 ELSE 0 END FROM pragma_table_info('user_achievements')) +
            (SELECT CASE WHEN COUNT(*) >= 16 THEN 1 ELSE 0 END FROM pragma_table_info('gift_codes')) +
            (SELECT CASE WHEN COUNT(*) >= 7 THEN 1 ELSE 0 END FROM pragma_table_info('gift_code_redemptions')) +
            (SELECT CASE WHEN COUNT(*) >= 31 THEN 1 ELSE 0 END FROM pragma_table_info('withdrawal_requests')) +
            (SELECT CASE WHEN COUNT(*) >= 14 THEN 1 ELSE 0 END FROM pragma_table_info('broadcast_campaigns')) +
            (SELECT CASE WHEN COUNT(*) >= 9 THEN 1 ELSE 0 END FROM pragma_table_info('support_tickets')) +
            (SELECT CASE WHEN COUNT(*) >= 7 THEN 1 ELSE 0 END FROM pragma_table_info('support_messages')) +
            (SELECT CASE WHEN COUNT(*) >= 11 THEN 1 ELSE 0 END FROM pragma_table_info('error_logs')) +
            (SELECT CASE WHEN COUNT(*) >= 11 THEN 1 ELSE 0 END FROM pragma_table_info('database_backups'))
            AS TEXT
        ) AS actual_result
)
ORDER BY check_order ASC;
