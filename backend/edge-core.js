/**
 * CashVibe — 100% Cloudflare Workers Edge-Compatible Core Security, Schema & Crypto Engine
 * Zero Node-only dependencies (no express, better-sqlite3, fs, path, or fileURLToPath).
 */

import crypto from 'node:crypto';
import QRCodeCore from 'qrcode/lib/core/qrcode.js';

// ============================================================================
// PERMANENT SUPER OWNER & OFFICIAL PLATFORM CONSTANTS
// ============================================================================

export const SUPER_OWNER_TELEGRAM_ID = '8670903515';
export const SUPER_OWNER_LOGIN_ID = 'cashbibe@334356';
export const MINI_APP_DIRECT_LINK = 'https://t.me/CashVibeofficialbot/CASHVIBE';

export const OFFICIAL_TELEGRAM_LINKS = {
  botUsername: '@CashVibeofficialbot',
  botLink: 'https://t.me/CashVibeofficialbot',
  miniAppDirectLink: 'https://t.me/CashVibeofficialbot/CASHVIBE',
  channelUsername: '',
  channelLink: '',
  supportUsername: '@Cashvibehelp',
  supportLink: 'https://t.me/Cashvibehelp',
  privateProofChannelInviteLink: 'https://t.me/+X8UMeAAey_xjOTll'
};

export const BROKEN_LEGACY_CHANNEL_HANDLES = new Set(['@cashvibeupdates', 'cashvibeupdates']);

export function extractTelegramChatIdFromInput(rawInput) {
  const val = String(rawInput || '').trim();
  if (!val) return '';
  // Numeric Telegram chat ID (-100... or negative group ID)
  if (/^-100\d{5,}$/.test(val) || /^-\d{5,}$/.test(val)) {
    return val;
  }
  // Direct @username
  if (/^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(val)) {
    return val;
  }
  // Public t.me/username link (exclude private invite links like t.me/+... or t.me/joinchat/...)
  const urlMatch = val.match(/(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([A-Za-z][A-Za-z0-9_]{3,31})(?:[/?#]|$)/i);
  if (urlMatch && urlMatch[1]) {
    const slug = urlMatch[1];
    if (slug.toLowerCase() !== 'joinchat' && slug.toLowerCase() !== 'c' && slug.toLowerCase() !== 's') {
      return `@${slug}`;
    }
  }
  // Bare valid Telegram username without @
  if (/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(val)) {
    return `@${val}`;
  }
  return '';
}

export function normalizeTelegramInviteUrl(rawUrl, fallbackChatId = '') {
  const val = String(rawUrl || '').trim();
  if (val) {
    if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(val)) {
      return val;
    }
    if (/^(t\.me|telegram\.me)\//i.test(val)) {
      return `https://${val}`;
    }
    if (/^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(val)) {
      return `https://t.me/${val.slice(1)}`;
    }
  }
  const cleanChat = String(fallbackChatId || '').trim();
  if (cleanChat.startsWith('@')) {
    return `https://t.me/${cleanChat.slice(1)}`;
  }
  return '';
}

export function normalizeForceJoinChannels(parsedConfig = {}) {
  const cfg = parsedConfig || {};
  const result = [];
  const seenChatIds = new Set();

  const pushChannel = (item, fallbackIdx) => {
    if (!item || typeof item !== 'object') return;
    const rawChat = String(item.chatId || item.username || item.handle || '').trim();
    const rawUrl = String(item.inviteUrl || item.url || '').trim();
    const chatId = extractTelegramChatIdFromInput(rawChat) || extractTelegramChatIdFromInput(rawUrl);
    if (!chatId) return;
    const dedupKey = chatId.toLowerCase();
    if (seenChatIds.has(dedupKey)) return;
    seenChatIds.add(dedupKey);
    const inviteUrl = normalizeTelegramInviteUrl(rawUrl, chatId);
    if (!inviteUrl) return;
    const label = String(item.label || item.title || (chatId.startsWith('@') ? chatId : `Official Channel ${fallbackIdx + 1}`)).trim();
    result.push({
      id: String(item.id || `fj_${fallbackIdx + 1}`).trim(),
      label,
      chatId,
      inviteUrl,
      enabled: item.enabled !== false,
    });
  };

  if (Array.isArray(cfg.forceJoinChannels)) {
    cfg.forceJoinChannels.slice(0, 8).forEach((ch, idx) => pushChannel(ch, idx));
    return result;
  }

  // Legacy fallback: build cleanly from support group + optional real updates channel
  // Never include the broken placeholder `@cashvibeUpdates` which triggers "Sorry, this chat doesn't seem to exist".
  const rawUpdatesHandle = String(cfg.mandatoryUpdatesChannel || cfg.mandatoryChannelUsername || '').trim();
  const rawUpdatesUrl = String(cfg.updatesChannelUrl || cfg.updateChannelUrl || cfg.mandatoryChannelLink || '').trim();
  const updatesChatId = extractTelegramChatIdFromInput(rawUpdatesHandle) || extractTelegramChatIdFromInput(rawUpdatesUrl);
  if (updatesChatId && !BROKEN_LEGACY_CHANNEL_HANDLES.has(updatesChatId.toLowerCase())) {
    pushChannel(
      {
        id: 'fj_updates_channel',
        label: 'Official Updates Channel',
        chatId: updatesChatId,
        inviteUrl: normalizeTelegramInviteUrl(rawUpdatesUrl, updatesChatId),
        enabled: true,
      },
      0
    );
  }

  const rawSupportHandle = String(cfg.mandatoryDiscussionGroup || cfg.supportGroupUsername || '@Cashvibehelp').trim();
  const rawSupportUrl = String(cfg.supportGroupUrl || cfg.discussionGroupUrl || OFFICIAL_TELEGRAM_LINKS.supportLink).trim();
  const supportChatId =
    extractTelegramChatIdFromInput(rawSupportHandle) ||
    extractTelegramChatIdFromInput(rawSupportUrl) ||
    '@Cashvibehelp';
  pushChannel(
    {
      id: 'fj_support_group',
      label: 'Official Support Group',
      chatId: supportChatId,
      inviteUrl: normalizeTelegramInviteUrl(rawSupportUrl, supportChatId) || OFFICIAL_TELEGRAM_LINKS.supportLink,
      enabled: true,
    },
    1
  );

  return result;
}

export const PERSISTENT_BOT_REPLY_KEYBOARD = {
  keyboard: [
    [{ text: '🚀 Open CashVibe App', style: 'success' }],
    [{ text: '💰 Wallet & Balance', style: 'primary' }, { text: '🎁 Daily Bonus', style: 'success' }],
    [{ text: '👥 Refer & Earn', style: 'success' }]
  ],
  resize_keyboard: true,
  is_persistent: true
};

export const ADMIN_BOT_REPLY_KEYBOARD = {
  keyboard: [
    [{ text: '📸 Pending Task Proofs', style: 'success' }, { text: '👥 Users List', style: 'primary' }],
    [{ text: '💳 Manage User Balance', style: 'success' }, { text: '📊 Live D1 Statistics', style: 'primary' }],
    [{ text: '📢 Broadcast', style: 'primary' }, { text: '🚀 Open CashVibe App', style: 'success' }],
    [{ text: '⬅️ Exit Admin Menu', style: 'danger' }]
  ],
  resize_keyboard: true,
  is_persistent: true
};

export function getPersistentBotReplyKeyboard(isAdmin = false) {
  if (!isAdmin) return PERSISTENT_BOT_REPLY_KEYBOARD;
  return {
    keyboard: [
      ...PERSISTENT_BOT_REPLY_KEYBOARD.keyboard,
      [{ text: '🛡️ Admin Panel', style: 'danger' }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

// ============================================================================
// CANONICAL PRODUCTION SCHEMA SPECIFICATION (31 TABLES, 28 INDEXES, 8 TRIGGERS)
// ============================================================================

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

// ============================================================================
// CRYPTOGRAPHIC PASSWORD HASHING (PBKDF2-SHA256) & RFC 6238 TOTP ENGINE
// ============================================================================

export function hashPassword(password, saltHex = null) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$100000$${salt}$${derivedKey}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || storedHash === 'SETUP_REQUIRED' || storedHash.startsWith('SETUP_REQUIRED')) {
    return false;
  }
  const normalizedHash = storedHash.startsWith('PENDING_TOTP_CONFIRM:')
    ? storedHash.replace(/^PENDING_TOTP_CONFIRM:/, '')
    : storedHash;

  if (normalizedHash.startsWith('pbkdf2_sha256$')) {
    const parts = normalizedHash.split('$');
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
  // Support raw 64-char SHA-256 hex digest if an operator seeded a SHA-256 hash directly
  if (/^[a-fA-F0-9]{64}$/.test(normalizedHash)) {
    const shaHex = crypto.createHash('sha256').update(String(password)).digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(shaHex, 'hex'), Buffer.from(normalizedHash.toLowerCase(), 'hex'));
    } catch {
      return false;
    }
  }
  return false;
}

export function isSetupRequiredHash(storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return true;
  const trimmed = storedHash.trim();
  if (
    !trimmed ||
    trimmed === 'SETUP_REQUIRED' ||
    trimmed.startsWith('SETUP_REQUIRED') ||
    trimmed.startsWith('CHANGE_ME') ||
    trimmed.startsWith('PLACEHOLDER') ||
    trimmed.startsWith('$2b$12$CashVibe')
  ) {
    return true;
  }
  const normalized = trimmed.startsWith('PENDING_TOTP_CONFIRM:')
    ? trimmed.slice('PENDING_TOTP_CONFIRM:'.length).trim()
    : trimmed;
  const isValidPbkdf2 = /^pbkdf2_sha256\$\d+\$[a-fA-F0-9]+\$[a-fA-F0-9]+$/.test(normalized);
  const isValidSha256Hex = /^[a-fA-F0-9]{64}$/.test(normalized);
  return !isValidPbkdf2 && !isValidSha256Hex;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const INVALID_TOTP_PLACEHOLDER_PATTERNS = [
  'SETUP_REQUIRED',
  'CHANGE_ME',
  'CHANGEME',
  'PLACEHOLDER',
  'DEFAULT',
  'EXAMPLE',
  'YOUR_SECRET',
  'YOURSECRET',
  'TOTP_SECRET',
  'TOTPSECRET',
  'DUMMY',
  'TODO',
  'TESTSECRET'
];

/**
 * Validates that a TOTP secret is strictly RFC 4648 Base32 (uppercase A-Z and 2-7 only, 16-64 chars)
 * and is never an unconfigured placeholder like CHANGE_ME_TOTP_SECRET_16CHARS or SETUP_REQUIRED.
 */
export function isValidBase32TotpSecret(secret) {
  if (!secret || typeof secret !== 'string') return false;
  const trimmed = secret.trim();
  // Must strictly contain only uppercase A-Z and digits 2-7 (no underscores, 0, 1, 8, 9, lowercase, or spaces)
  if (!/^[A-Z2-7]{16,64}$/.test(trimmed)) {
    return false;
  }
  for (const pattern of INVALID_TOTP_PLACEHOLDER_PATTERNS) {
    if (trimmed.includes(pattern)) {
      return false;
    }
  }
  // Reject trivial single-character repeats like AAAAAAAAAAAAAAAA
  if (/^([A-Z2-7])\1+$/.test(trimmed)) {
    return false;
  }
  return true;
}

export function isSetupRequiredTotpSecret(secret) {
  return !isValidBase32TotpSecret(secret);
}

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
  const cleaned = String(base32 || '').trim().toUpperCase().replace(/[^A-Z2-7]/g, '');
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
  const cleanSecret = String(secret || '').trim().toUpperCase().replace(/[^A-Z2-7]/g, '');
  const cleanIssuer = String(issuer || 'CashVibe').trim();
  const cleanAccount = String(accountName || loginId || SUPER_OWNER_LOGIN_ID).trim();
  const encodedIssuer = encodeURIComponent(cleanIssuer);
  const encodedAccount = encodeURIComponent(cleanAccount);
  return `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${cleanSecret}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;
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
  if (!isValidBase32TotpSecret(secretBase32)) {
    return false;
  }
  const cleanCode = String(code || '').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return false;
  }
  const cleanSecret = String(secretBase32).trim();
  for (const stepOffset of [0, -1, 1, -2, 2]) {
    const candidate = generateTotpCode(cleanSecret, timestampMs + stepOffset * 30000);
    if (candidate === cleanCode) return true;
  }
  return false;
}

export const verifyTotpCode = verifyTotpWindow;

// ============================================================================
// PURE EDGE-COMPATIBLE SVG QR CODE GENERATOR (ZERO CANVAS / FS DEPENDENCIES)
// ============================================================================

export function generateQrCodeSvgDataUrl(text) {
  const qr = QRCodeCore.create(String(text || ''), { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const margin = 4;
  const totalSize = size + margin * 2;

  let pathD = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (data[r * size + c]) {
        const x = c + margin;
        const y = r + margin;
        pathD += `M${x},${y}h1v1h-1z`;
      }
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalSize} ${totalSize}" width="256" height="256" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#FFFFFF"/><path d="${pathD}" fill="#0B0E14"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
}

// ============================================================================
// TELEGRAM MINI APP INITDATA & SESSION TOKEN CRYPTOGRAPHIC VERIFICATION
// ============================================================================

export function verifyTelegramWebAppInitData(initDataRaw, botToken) {
  if (!initDataRaw || !botToken) return null;
  try {
    let normalizedRaw = String(initDataRaw).trim();
    // Handle URL-encoded tgWebAppData strings if passed from hash/search
    if (!normalizedRaw.includes('hash=') && normalizedRaw.includes('%3D')) {
      try {
        normalizedRaw = decodeURIComponent(normalizedRaw);
      } catch {
        // Keep original
      }
    }

    const params = new URLSearchParams(normalizedRaw);
    const receivedHash = params.get('hash');
    if (!receivedHash) return null;

    const pairs = [];
    for (const [key, value] of params.entries()) {
      if (key === 'hash') continue;
      pairs.push(`${key}=${value}`);
    }
    pairs.sort();
    const dataCheckString = pairs.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(String(botToken).trim()).digest();
    const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    if (calculatedHash.length !== receivedHash.length) return null;
    const isMatch = crypto.timingSafeEqual(
      Buffer.from(calculatedHash, 'hex'),
      Buffer.from(receivedHash, 'hex')
    );
    if (!isMatch) return null;

    // Allow up to 7 days validity window so long-lived Telegram Mini App tabs never fail with 401
    const authDate = Number(params.get('auth_date') || 0);
    if (authDate > 0 && Date.now() / 1000 - authDate > 7 * 86400) {
      return null;
    }

    const userJson = params.get('user');
    const startParam = params.get('start_param') || '';
    if (!userJson) return null;
    const parsedUser = JSON.parse(userJson);
    if (startParam && !parsedUser.start_param) {
      parsedUser.start_param = startParam;
    }
    return parsedUser;
  } catch {
    return null;
  }
}

export function createMiniAppSessionToken(telegramUser, secretKey) {
  if (!telegramUser?.id || !secretKey) return '';
  const payload = {
    id: String(telegramUser.id),
    username: telegramUser.username || '',
    first_name: telegramUser.first_name || 'Earner',
    last_name: telegramUser.last_name || '',
    language_code: telegramUser.language_code || 'en',
    is_premium: Boolean(telegramUser.is_premium),
    exp: Math.floor(Date.now() / 1000) + 7 * 86400
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', String(secretKey)).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyMiniAppSessionToken(token, secretKey) {
  if (!token || !secretKey || typeof token !== 'string') return null;
  const clean = token.trim();
  // Also support compact startapp token format: cv_<telegramId>_<sig16>
  if (clean.startsWith('cv_')) {
    return verifyCompactStartAppToken(clean, secretKey);
  }
  if (!clean.includes('.')) return null;
  try {
    const [payloadB64, sig] = clean.split('.');
    if (!payloadB64 || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', String(secretKey).trim()).update(payloadB64).digest('base64url');
    if (expectedSig.length !== sig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(sig))) return null;
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
    if (!payload?.id || (payload.exp && Date.now() / 1000 > payload.exp)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createCompactStartAppToken(telegramId, secretKey) {
  if (!telegramId || !secretKey) return '';
  const idStr = String(telegramId).trim();
  const sig = crypto
    .createHmac('sha256', String(secretKey).trim())
    .update(`cv_startapp:${idStr}`)
    .digest('base64url')
    .slice(0, 16);
  return `cv_${idStr}_${sig}`;
}

export function verifyCompactStartAppToken(token, secretKey) {
  if (!token || !secretKey || typeof token !== 'string') return null;
  const match = token.trim().match(/^cv_(\d{4,15})_([A-Za-z0-9_-]{16})$/);
  if (!match) return null;
  const [, idStr, sig] = match;
  const expectedSig = crypto
    .createHmac('sha256', String(secretKey).trim())
    .update(`cv_startapp:${idStr}`)
    .digest('base64url')
    .slice(0, 16);
  try {
    if (!crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(sig))) return null;
    return { id: idStr };
  } catch {
    return null;
  }
}

// ============================================================================
// TERMS & CONDITIONS GATE + 80% TASK-EARNED WITHDRAWAL RULE (EDGE-PURE)
// ============================================================================

export const CURRENT_TERMS_VERSION = '2026-04-v1';
export const MIN_TASK_EARNING_WITHDRAWAL_PERCENT = 80;

export function isUserTermsAccepted(user, requiredVersion = CURRENT_TERMS_VERSION) {
  if (!user || typeof user !== 'object') return false;
  const acceptedFlag = Number(user.terms_accepted || 0) === 1 || user.terms_accepted === true;
  if (!acceptedFlag) return false;
  const acceptedVersion = String(user.terms_version || '').trim();
  const targetVersion = String(requiredVersion || CURRENT_TERMS_VERSION).trim();
  if (!targetVersion) return true;
  return acceptedVersion === targetVersion;
}

export function computeTaskEarningWithdrawalRule({
  taskEarnedPaise = 0,
  totalEarnedPaise = 0,
  approvedTaskCount = 0,
  minTaskPercent = MIN_TASK_EARNING_WITHDRAWAL_PERCENT
} = {}) {
  const safeMinPercent = Math.max(
    MIN_TASK_EARNING_WITHDRAWAL_PERCENT,
    Math.min(100, Math.trunc(Number(minTaskPercent) || MIN_TASK_EARNING_WITHDRAWAL_PERCENT))
  );
  const safeTaskPaise = Math.max(0, Math.trunc(Number(taskEarnedPaise) || 0));
  const safeTotalPaise = Math.max(safeTaskPaise, Math.trunc(Number(totalEarnedPaise) || 0));
  const safeNonTaskPaise = Math.max(0, safeTotalPaise - safeTaskPaise);
  const safeApprovedCount = Math.max(0, Math.trunc(Number(approvedTaskCount) || 0));

  const taskEarningPercent =
    safeTotalPaise > 0
      ? Math.min(100, Number(((safeTaskPaise * 100) / safeTotalPaise).toFixed(1)))
      : 0;
  const bonusEarningPercent =
    safeTotalPaise > 0 ? Math.max(0, Number((100 - taskEarningPercent).toFixed(1))) : 0;

  const hasApprovedTask = safeApprovedCount >= 1;
  const meetsTaskRatio =
    safeTotalPaise > 0 && safeTaskPaise * 100 >= safeTotalPaise * safeMinPercent;
  const isEligibleByTaskRatio = hasApprovedTask && meetsTaskRatio;

  let additionalTaskPaiseNeeded = 0;
  if (!meetsTaskRatio && safeMinPercent < 100) {
    const denominator = 100 - safeMinPercent;
    const numerator = Math.max(
      0,
      safeNonTaskPaise * safeMinPercent - safeTaskPaise * denominator
    );
    additionalTaskPaiseNeeded = Math.ceil(numerator / denominator);
  }

  let taskRuleMessage = '';
  if (!hasApprovedTask && additionalTaskPaiseNeeded > 0) {
    taskRuleMessage = `Complete at least 1 approved task and earn ₹${(additionalTaskPaiseNeeded / 100).toFixed(2)} from tasks to meet the ${safeMinPercent}% task-earning requirement.`;
  } else if (!hasApprovedTask) {
    taskRuleMessage = `Complete at least 1 approved task to unlock withdrawals. At least ${safeMinPercent}% of your total earnings must come from approved tasks.`;
  } else if (!meetsTaskRatio) {
    taskRuleMessage = `At least ${safeMinPercent}% of your total earnings must come from approved tasks (currently ${taskEarningPercent}%). Earn ₹${(additionalTaskPaiseNeeded / 100).toFixed(2)} more from approved tasks to unlock withdrawals.`;
  } else {
    taskRuleMessage = `${safeMinPercent}% Task-Earning Rule met (${taskEarningPercent}% from ${safeApprovedCount} approved task${safeApprovedCount === 1 ? '' : 's'}).`;
  }

  return {
    isEligibleByTaskRatio,
    hasApprovedTask,
    meetsTaskRatio,
    minTaskPercentRequired: safeMinPercent,
    approvedTaskCount: safeApprovedCount,
    taskEarnedPaise: safeTaskPaise,
    nonTaskEarnedPaise: safeNonTaskPaise,
    totalEarnedPaise: safeTotalPaise,
    taskEarningPercent,
    bonusEarningPercent,
    additionalTaskPaiseNeeded,
    taskRuleMessage
  };
}


