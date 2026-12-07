import crypto from 'node:crypto';

export const SUPER_OWNER_TELEGRAM_ID = '8670903515';
export const SUPER_OWNER_LOGIN_ID = 'cashbibe@334356';

export const OFFICIAL_TELEGRAM_LINKS = {
  botUsername: '@CashVibeofficialbot',
  botLink: 'https://t.me/CashVibeofficialbot',
  channelUsername: '@cashvibeUpdates',
  channelLink: 'https://t.me/cashvibeUpdates',
  supportUsername: '@Cashvibehelp',
  supportLink: 'https://t.me/Cashvibehelp',
  privateProofChannelInviteLink: 'https://t.me/+X8UMeAAey_xjOTll'
};

export const REQUIRED_SCHEMA_SPEC = {
  system_settings: ['setting_key', 'setting_value_json', 'description', 'updated_by_admin_id', 'updated_at'],
  admin_users: [
    'id', 'email', 'username', 'telegram_id', 'password_hash', 'totp_secret', 'totp_enabled',
    'role_name', 'is_super_owner', 'permissions_json', 'status', 'created_by_admin_id',
    'removed_by_admin_id', 'removed_at', 'last_login_at', 'last_login_ip', 'created_at', 'updated_at'
  ],
  admin_sessions: [
    'session_id', 'admin_id', 'token_hash', 'totp_verified', 'ip_address', 'user_agent',
    'expires_at', 'revoked_at', 'created_at'
  ],
  admin_audit_logs: [
    'id', 'admin_id', 'admin_username', 'action_type', 'target_entity_type', 'target_entity_id',
    'before_state_json', 'after_state_json', 'reason', 'ip_address', 'created_at'
  ],
  users: [
    'id', 'telegram_id', 'username', 'first_name', 'last_name', 'language_code',
    'is_telegram_premium', 'is_premium', 'referral_code', 'referred_by_user_id',
    'funnel_stage', 'discussion_group_verified', 'updates_channel_verified', 'device_verified',
    'account_status', 'restriction_reason', 'restricted_duplicate_of_user_id',
    'primary_device_id', 'device_binding_status', 'risk_score', 'risk_tier',
    'checkin_streak_days', 'streak_count', 'last_checkin_date',
    'channel_verified', 'channel_verified_at', 'onboarding_completed',
    'created_at', 'last_active_at', 'updated_at'
  ],
  device_profiles: [
    'device_id', 'device_token_hash', 'hardware_signature_hash', 'fingerprint_hash',
    'platform_os', 'platform', 'os_version', 'screen_geometry', 'screen_signature',
    'webgl_renderer_hash', 'canvas_hash', 'audio_hash', 'timezone', 'locale',
    'primary_owner_user_id', 'first_registered_user_id', 'active_owner_user_id',
    'linked_account_count', 'associated_account_count', 'family_sharing_mode',
    'is_emulator_suspected', 'device_risk_score', 'risk_score', 'restriction_status',
    'registration_history_json', 'first_seen_at', 'last_seen_at'
  ],
  user_device_sessions: [
    'id', 'user_id', 'device_id', 'ip_address', 'ip_subnet_prefix', 'asn_number',
    'ip_asn', 'ip_country', 'is_datacenter_ip', 'is_shared_household_ip',
    'relationship_classification', 'session_risk_score', 'risk_signals_json',
    'created_at', 'last_seen_at', 'last_active_at'
  ],
  device_security_logs: [
    'id', 'device_id', 'user_id', 'original_owner_user_id', 'primary_user_id',
    'attempted_user_id', 'event_type', 'details_json', 'ip_address',
    'performed_by_admin_id', 'created_at'
  ],
  device_change_requests: [
    'id', 'user_id', 'old_device_id', 'new_device_id', 'new_hardware_signature',
    'new_fingerprint_hash', 'new_platform_os', 'reason', 'status',
    'reviewed_by_admin_id', 'admin_note', 'review_note', 'reviewed_at', 'created_at'
  ],
  ledger_accounts: [
    'id', 'account_code', 'user_id', 'account_category', 'account_type',
    'owner_type', 'owner_id', 'currency', 'normal_balance_side',
    'total_debits_paise', 'total_credits_paise', 'current_balance_paise',
    'version', 'status', 'created_at', 'updated_at'
  ],
  user_wallet_summaries: [
    'user_id', 'available_account_id', 'pending_account_id', 'clearing_account_id',
    'available_paise', 'pending_paise', 'withdrawal_locked_paise', 'withdrawal_hold_paise',
    'lifetime_earned_paise', 'withdrawn_paise', 'lifetime_withdrawn_paise',
    'version', 'updated_at'
  ],
  ledger_transactions: [
    'id', 'idempotency_key', 'transaction_type', 'tx_type', 'user_id',
    'reference_type', 'reference_id', 'total_amount_paise', 'currency',
    'description', 'metadata_json', 'created_by', 'created_at'
  ],
  ledger_entries: [
    'id', 'transaction_id', 'account_id', 'user_id', 'entry_side',
    'debit_paise', 'credit_paise', 'running_account_balance_paise', 'created_at'
  ],
  advertisers: [
    'id', 'company_name', 'contact_email', 'telegram_handle', 'escrow_account_id', 'status', 'created_at'
  ],
  tasks: [
    'id', 'advertiser_id', 'title', 'subtitle', 'detailed_description', 'thumbnail_url',
    'category', 'verification_type', 'verification_mode', 'proof_requirement', 'proof_instructions',
    'target_url', 'target_channel_username', 'reward_paise', 'total_budget_paise',
    'reserved_budget_paise', 'spent_budget_paise', 'max_user_completions', 'current_completions',
    'total_slots', 'completed_slots', 'pending_slots', 'per_user_completion_limit',
    'per_device_completion_cap', 'per_user_cap', 'cooldown_hours', 'estimated_completion_minutes',
    'pending_hold_hours', 'telegram_target_chat_id', 'telegram_invite_link', 'bot_admin_verified',
    'required_watch_seconds', 'instructions_steps_json', 'description_steps_json',
    'instruction_images_json', 'tutorial_video_url', 'external_links_json',
    'accent_color', 'icon_name', 'is_featured', 'sort_priority', 'priority_order',
    'scheduled_start_at', 'starts_at', 'expires_at', 'status', 'deleted_at',
    'deleted_by_admin_id', 'created_at', 'updated_at'
  ],
  task_submissions: [
    'id', 'task_id', 'user_id', 'device_id', 'attempt_number', 'status',
    'reward_paise_locked', 'reward_paise', 'user_notes', 'proof_text_note',
    'screenshot_proof_urls_json', 'screenshot_perceptual_hash', 'video_proof_url',
    'proof_r2_key', 'proof_image_phash', 'telegram_chat_id', 'telegram_message_id',
    'telegram_file_id', 'telegram_message_link', 'proof_storage_status',
    'proof_file_hash', 'proof_stored_at', 'pending_ledger_tx_id',
    'settlement_ledger_tx_id', 'reviewed_by_admin_id', 'rejection_reason',
    'started_at', 'submitted_at', 'reviewed_at'
  ],
  referrals: [
    'id', 'referrer_user_id', 'referred_user_id', 'funnel_status', 'status',
    'referred_device_id', 'referrer_reward_paise', 'referred_welcome_paise',
    'is_eligible_for_withdrawal_unlock', 'ineligibility_reason',
    'qualifying_task_submission_id', 'settlement_ledger_tx_id', 'ledger_tx_id',
    'fraud_flag_reason', 'created_at', 'qualified_at'
  ],
  reward_rules: [
    'rule_key', 'rule_type', 'config_json', 'is_active', 'updated_by_admin_id', 'updated_at'
  ],
  spin_wheel_slices: [
    'id', 'label', 'reward_paise', 'probability_weight', 'color_hex', 'is_jackpot', 'is_active', 'sort_order'
  ],
  scratch_card_pools: [
    'id', 'tier_name', 'min_reward_paise', 'max_reward_paise', 'probability_weight', 'daily_limit_per_user', 'is_active'
  ],
  user_reward_claims: [
    'id', 'user_id', 'reward_type', 'claim_type', 'claim_day_key', 'claim_date_ist',
    'streak_day', 'amount_paise', 'reward_paise', 'ledger_tx_id', 'metadata_json', 'created_at'
  ],
  achievements: [
    'id', 'code', 'title', 'description', 'badge_icon', 'milestone_type',
    'target_value', 'reward_paise', 'is_active'
  ],
  user_achievements: [
    'id', 'user_id', 'achievement_id', 'ledger_tx_id', 'claimed_at', 'unlocked_at'
  ],
  gift_codes: [
    'id', 'code', 'title', 'campaign_title', 'reward_paise', 'total_budget_paise',
    'max_redemptions', 'current_redemptions', 'redeemed_count',
    'min_completed_tasks_required', 'min_tasks_required', 'require_device_verified',
    'status', 'expires_at', 'created_by_admin_id', 'created_at'
  ],
  gift_code_redemptions: [
    'id', 'gift_code_id', 'user_id', 'device_id', 'reward_paise', 'ledger_tx_id', 'redeemed_at'
  ],
  withdrawal_requests: [
    'id', 'user_id', 'device_id', 'idempotency_key', 'requested_amount_paise',
    'amount_paise', 'platform_fee_paise', 'fee_paise', 'net_payout_paise',
    'payout_method', 'upi_vpa', 'bank_account_holder', 'bank_account_name',
    'bank_account_number_masked', 'bank_account_number', 'bank_ifsc', 'status',
    'risk_score_at_request', 'risk_flags_json', 'lock_ledger_tx_id', 'hold_ledger_tx_id',
    'settlement_ledger_tx_id', 'refund_ledger_tx_id', 'utr_reference_number', 'utr_number',
    'gateway_reference_id', 'processed_by_admin_id', 'reviewed_by_admin_id',
    'rejection_reason', 'requested_at', 'processed_at'
  ],
  broadcast_campaigns: [
    'id', 'title', 'message_markdown', 'cta_button_text', 'cta_button_url', 'target_segment',
    'total_recipients', 'delivered_count', 'failed_count', 'status', 'created_by_admin_id',
    'scheduled_at', 'completed_at', 'created_at'
  ],
  support_tickets: [
    'id', 'user_id', 'category', 'subject', 'status', 'priority', 'assigned_admin_id',
    'created_at', 'updated_at'
  ],
  support_messages: [
    'id', 'ticket_id', 'sender_type', 'sender_id', 'message_text', 'attachment_r2_key', 'created_at'
  ],
  error_logs: [
    'id', 'service_surface', 'service_name', 'severity', 'error_code', 'message',
    'stack_trace', 'correlation_id', 'user_id', 'context_json', 'created_at'
  ],
  database_backups: [
    'id', 'r2_object_key', 'size_bytes', 'file_size_bytes', 'row_count_summary_json',
    'sha256_checksum', 'ledger_invariant_verified', 'triggered_by_admin_id',
    'triggered_by', 'status', 'created_at'
  ]
};

export const REQUIRED_TRIGGERS = [
  'trg_protect_super_owner_delete',
  'trg_protect_super_owner_update',
  'trg_immutable_admin_audit_update',
  'trg_immutable_admin_audit_delete',
  'trg_immutable_ledger_tx_update',
  'trg_immutable_ledger_tx_delete',
  'trg_immutable_ledger_entries_update',
  'trg_immutable_ledger_entries_delete'
];

export const REQUIRED_INDEXES = [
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
];

export function hashPassword(password, saltHex = null) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$100000$${salt}$${derivedKey}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || storedHash === 'SETUP_REQUIRED' || storedHash.startsWith('SETUP_REQUIRED')) {
    return false;
  }
  if (storedHash.startsWith('pbkdf2_sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = parseInt(parts[1], 10);
    const salt = parts[2];
    const expectedHex = parts[3];
    const derivedHex = crypto.pbkdf2Sync(String(password), salt, iterations, 32, 'sha256').toString('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(derivedHex, 'hex'), Buffer.from(expectedHex, 'hex'));
    } catch {
      return false;
    }
  }
  return false;
}

export function isSetupRequiredHash(storedHash) {
  return (
    !storedHash ||
    storedHash === 'SETUP_REQUIRED' ||
    storedHash.startsWith('SETUP_REQUIRED') ||
    storedHash.startsWith('PENDING_TOTP_CONFIRM:') ||
    storedHash.startsWith('$2b$12$CashVibe')
  );
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateRandomBase32Secret(byteLength = 20) {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32ToBuffer(base32) {
  const cleaned = String(base32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function buildTotpOtpAuthUri({ secret, accountName, loginId, issuer = 'CashVibe' }) {
  const encodedIssuer = encodeURIComponent(issuer);
  const encodedAccount = encodeURIComponent(accountName || loginId || SUPER_OWNER_LOGIN_ID);
  return `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${secret}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;
}

export const buildOtpAuthUri = buildTotpOtpAuthUri;

export function generateTotpCode(secretBase32, timestampMs = Date.now()) {
  const key = base32ToBuffer(secretBase32);
  if (key.length === 0) return '000000';
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 1000000;
  return String(otp).padStart(6, '0');
}

export function verifyTotpWindow(secretBase32, code, timestampMs = Date.now()) {
  if (!secretBase32 || secretBase32 === 'SETUP_REQUIRED' || !code || !/^\d{6}$/.test(String(code))) {
    return false;
  }
  const cleanCode = String(code);
  for (const stepOffset of [-1, 0, 1]) {
    const candidate = generateTotpCode(secretBase32, timestampMs + stepOffset * 30000);
    if (candidate === cleanCode) return true;
  }
  return false;
}

export const verifyTotpCode = verifyTotpWindow;

export async function getDatabaseHealthReport(db) {
  if (!db || typeof db.prepare !== 'function') {
    return {
      healthy: false,
      expectedTableCount: Object.keys(REQUIRED_SCHEMA_SPEC).length,
      triggers: { expectedCount: REQUIRED_TRIGGERS.length, presentCount: 0, missingTriggers: REQUIRED_TRIGGERS },
      indexes: { expectedCount: REQUIRED_INDEXES.length, presentCount: 0, missingIndexes: REQUIRED_INDEXES }
    };
  }

  try {
    const tablesRes = await db.prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`
    ).all();
    const tableNames = new Set((tablesRes?.results || []).map((r) => r.name));

    const triggersRes = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger'`).all();
    const triggerNames = new Set((triggersRes?.results || []).map((r) => r.name));
    const missingTriggers = REQUIRED_TRIGGERS.filter((t) => !triggerNames.has(t));

    const indexesRes = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'`).all();
    const indexNames = new Set((indexesRes?.results || []).map((r) => r.name));
    const missingIndexes = REQUIRED_INDEXES.filter((i) => !indexNames.has(i));

    const so = await db.prepare(
      `SELECT id, email, telegram_id, role_name, is_super_owner, status, password_hash, totp_secret, totp_enabled
       FROM admin_users WHERE is_super_owner = 1 AND status = 'ACTIVE' LIMIT 1`
    ).first();

    const ss = await db.prepare(
      `SELECT setting_key FROM system_settings WHERE setting_key = 'platform_config' LIMIT 1`
    ).first();

    const expectedTables = Object.keys(REQUIRED_SCHEMA_SPEC);
    const presentTablesCount = expectedTables.filter((t) => tableNames.has(t)).length;

    return {
      healthy:
        presentTablesCount === expectedTables.length &&
        missingTriggers.length === 0 &&
        missingIndexes.length === 0 &&
        Boolean(so && so.telegram_id === SUPER_OWNER_TELEGRAM_ID && so.email === SUPER_OWNER_LOGIN_ID) &&
        Boolean(ss),
      tableCount: presentTablesCount,
      expectedTableCount: expectedTables.length,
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
      superOwnerConfigured: Boolean(so),
      systemSettingsConfigured: Boolean(ss)
    };
  } catch (err) {
    return {
      healthy: false,
      error: String(err?.message || err)
    };
  }
}

export function getDb(env) {
  const d1 = env?.D1_DB || env?.DB || globalThis.__CASHVIBE_D1_DB__;
  if (!d1) {
    throw new Error('Cloudflare D1 binding (D1_DB) is not available in Worker environment.');
  }
  return d1;
}
