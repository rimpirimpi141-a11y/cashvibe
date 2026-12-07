/**
 * CashVibe — Cloudflare Workers Production Entry Point (JavaScript ES Module)
 * Binds existing Cloudflare D1 database `cashvibe-db` (0692fa7a-b07a-427f-abee-8e4425e559ed) via `env.D1_DB`,
 * optional Cloudflare R2 (`env.R2_PROOFS_BUCKET`), optional Cloudflare Queues (`env.BROADCAST_QUEUE`),
 * and the grammY Telegram Bot webhook (`POST /api/v1/bot/webhook`).
 */

import { Bot, InlineKeyboard } from 'grammy';
import { formatPaiseToRupees } from './bot.js';

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowedAppUrl = String(env?.APP_URL || '').replace(/\/+$/, '');
  const allowOrigin = allowedAppUrl && origin === allowedAppUrl ? origin : allowedAppUrl || origin || '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-telegram-init-data, x-admin-session-token, x-cashvibe-dev-user-id',
    'Vary': 'Origin',
  };
}

async function handleCloudflareD1BotCommand(d1, env, { telegramId, username, firstName, text }) {
  const now = Date.now();
  const superAdminId = String(env.SUPER_ADMIN_ID || '8670903515').trim();
  const cfgRow = await d1.prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'").first();
  const config = cfgRow ? JSON.parse(cfgRow.setting_value_json) : {};

  const botUsername = config.botUsername || env.TELEGRAM_BOT_USERNAME || 'CashVibeofficialbot';
  const updatesUrl = config.updateChannelUrl || config.updatesChannelUrl || 'https://t.me/cashvibeUpdates';
  const supportUrl = config.supportGroupUrl || 'https://t.me/Cashvibehelp';
  const minReferralsRequired = Math.max(2, Number(config.minReferralsForWithdrawal ?? 2));

  let user = await d1.prepare('SELECT * FROM users WHERE telegram_id = ?').bind(String(telegramId)).first();
  if (!user) {
    const newUserId = `usr_${Math.random().toString(36).slice(2, 12)}`;
    const refCode = `CV-${(firstName || 'VIBE').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5)}${Math.floor(10 + Math.random() * 89)}`;
    await d1
      .prepare(`
        INSERT INTO users (
          id, telegram_id, username, first_name, last_name, language_code, is_telegram_premium,
          referral_code, funnel_stage, discussion_group_verified, updates_channel_verified, device_verified,
          risk_score, risk_tier, account_status, checkin_streak_days, created_at, last_active_at
        ) VALUES (?, ?, ?, ?, '', 'en', 0, ?, 'BOT_STARTED', 0, 0, 0, 10, 'LOW', 'ACTIVE', 0, ?, ?)
      `)
      .bind(newUserId, String(telegramId), username || 'cashvibe_user', firstName || 'Earner', refCode, now, now)
      .run();
    user = await d1.prepare('SELECT * FROM users WHERE id = ?').bind(newUserId).first();
  }

  const wallet = (await d1.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').bind(user.id).first()) || {
    available_paise: 0,
    pending_paise: 0,
    withdrawal_locked_paise: 0,
    lifetime_earned_paise: 0,
    withdrawn_paise: 0,
  };

  const refCountRow = await d1
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM referrals r
      JOIN users u ON u.id = r.referred_user_id
      WHERE r.referrer_user_id = ?
        AND r.funnel_status = 'REWARD_SETTLED'
        AND r.referrer_user_id != r.referred_user_id
        AND u.account_status = 'ACTIVE'
        AND u.risk_tier != 'RESTRICTED'
    `)
    .bind(user.id)
    .first();
  const qualifiedReferrals = Number(refCountRow?.cnt || 0);
  const cmd = String(text || '/start').trim().split(/\s+/)[0].toLowerCase();

  if (cmd === '/admin') {
    if (String(telegramId) !== superAdminId) {
      return {
        text: `⛔ *Unauthorized Access*\n\nThis command is restricted to the permanent CashVibe Super Owner (\`${superAdminId}\`).`,
        buttons: [[{ text: '🚀 Launch CashVibe Mini App', webAppUrl: env.APP_URL || 'https://t.me/CashVibeofficialbot/app' }]],
      };
    }
    const totalUsersRow = await d1.prepare('SELECT COUNT(*) AS cnt FROM users').first();
    return {
      text:
        `🛡️ *CashVibe Admin Bot Gateway (Cloudflare D1)*\n\n` +
        `• *Super Owner Telegram ID*: \`${superAdminId}\`\n` +
        `• *Admin Login Identifier*: \`${env.ADMIN_LOGIN_ID || 'cashbibe@334356'}\`\n` +
        `• *Total Registered Users*: *${totalUsersRow?.cnt || 0}*`,
      buttons: [[{ text: '🔐 Open Admin Control Panel (/admin)', url: `${(env.APP_URL || '').replace(/\/+$/, '')}/admin` }]],
    };
  }

  return {
    text:
      `✨ *CashVibe — Complete Tasks, Spin & Earn Instant UPI Cash!*\n\n` +
      `Hello *${user.first_name}*!\n` +
      `• 💰 *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
      `• 👥 *Successful Referrals*: *${qualifiedReferrals} / ${minReferralsRequired} required for withdrawal*\n` +
      `• 🔗 *Referral Link*: \`https://t.me/${botUsername}?start=${user.referral_code}\``,
    buttons: [
      [{ text: '🚀 Launch CashVibe Mini App', webAppUrl: env.APP_URL || 'https://t.me/CashVibeofficialbot/app' }],
      [{ text: '📢 Update Channel', url: updatesUrl }, { text: '💬 Support Group', url: supportUrl }],
    ],
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 1. Telegram Bot Webhook Handler on Cloudflare Workers (POST /api/v1/bot/webhook)
    if (url.pathname === '/api/v1/bot/webhook' && request.method === 'POST') {
      const secretHeader = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
      if (env.TELEGRAM_WEBHOOK_SECRET && secretHeader !== env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid webhook secret' }), {
          status: 403,
          headers: { 'content-type': 'application/json', ...corsHeaders },
        });
      }

      const update = await request.json();

      // Automatically record private proof channel numeric chat_id (-100...) when bot is added as admin or receives a channel_post
      const channelChat =
        update.channel_post?.chat ||
        (update.my_chat_member?.chat?.type === 'channel' ? update.my_chat_member.chat : null);
      if (channelChat && String(channelChat.id).startsWith('-100') && env.D1_DB) {
        const cfgRow = await env.D1_DB.prepare(
          "SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'"
        ).first();
        const currentCfg = cfgRow ? JSON.parse(cfgRow.setting_value_json) : {};
        const nextCfg = {
          ...currentCfg,
          discoveredProofChannelId: String(channelChat.id),
          discoveredProofChannelTitle: channelChat.title || 'Private Proof Storage Channel',
          telegramProofChannelId: currentCfg.telegramProofChannelId || String(channelChat.id),
        };
        await env.D1_DB.prepare(
          "UPDATE system_settings SET setting_value_json = ?, updated_at = ? WHERE setting_key = 'platform_config'"
        )
          .bind(JSON.stringify(nextCfg), Date.now())
          .run();

        return new Response(
          JSON.stringify({
            ok: true,
            channelDiscovered: true,
            telegramProofChannelId: String(channelChat.id),
          }),
          { headers: { 'content-type': 'application/json', ...corsHeaders } }
        );
      }

      const from = update.message?.from || update.callback_query?.from;
      const chatId = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
      const text = update.message?.text || update.callback_query?.data || '/start';

      if (from && chatId && env.D1_DB) {
        const replyPayload = await handleCloudflareD1BotCommand(env.D1_DB, env, {
          telegramId: from.id,
          username: from.username,
          firstName: from.first_name,
          text,
        });

        if (env.TELEGRAM_BOT_TOKEN) {
          const bot = new Bot(env.TELEGRAM_BOT_TOKEN);
          const kb = new InlineKeyboard();
          for (const row of replyPayload.buttons || []) {
            for (const btn of row) {
              if (btn.webAppUrl && btn.webAppUrl.startsWith('https://') && !btn.webAppUrl.includes('t.me/')) {
                kb.webApp(btn.text, btn.webAppUrl);
              } else if (btn.url || btn.webAppUrl) {
                kb.url(btn.text, btn.url || btn.webAppUrl);
              }
            }
            kb.row();
          }
          await bot.api.sendMessage(chatId, replyPayload.text, {
            parse_mode: 'Markdown',
            reply_markup: kb,
          });
        }

        return new Response(JSON.stringify({ ok: true, handledBy: 'CashVibe_Cloudflare_Worker_D1' }), {
          headers: { 'content-type': 'application/json', ...corsHeaders },
        });
      }

      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'content-type': 'application/json', ...corsHeaders },
      });
    }

    // 2. Worker Health & D1 Binding Status Endpoint (including GET /api/v1/health)
    let d1TableNames = [];
    if (env?.D1_DB) {
      try {
        const tablesRes = await env.D1_DB.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE '_legacy_backup_%'"
        ).all();
        d1TableNames = (tablesRes?.results || []).map((r) => r.name);
      } catch {
        d1TableNames = [];
      }
    }

    const required27Tables = [
      'system_settings', 'admin_users', 'admin_sessions', 'admin_audit_logs', 'users',
      'device_profiles', 'user_device_sessions', 'device_security_logs', 'device_change_requests',
      'ledger_accounts', 'user_wallet_summaries', 'ledger_transactions', 'ledger_entries',
      'advertisers', 'tasks', 'task_submissions', 'referrals', 'reward_rules',
      'spin_wheel_slices', 'scratch_card_pools', 'user_reward_claims', 'achievements',
      'user_achievements', 'gift_codes', 'gift_code_redemptions', 'withdrawal_requests',
      'broadcast_campaigns', 'support_tickets', 'support_messages', 'error_logs', 'database_backups',
    ];
    const tableSet = new Set(d1TableNames);
    const missingTables = required27Tables.filter((t) => !tableSet.has(t));

    return new Response(
      JSON.stringify({
        ok: Boolean(env?.D1_DB) && missingTables.length === 0,
        service: 'CashVibe Shared Backend Worker (JavaScript + grammY + Cloudflare D1)',
        superOwner: {
          telegramId: String(env?.SUPER_ADMIN_ID || '8670903515'),
          adminLoginIdentifier: String(env?.ADMIN_LOGIN_ID || 'cashbibe@334356'),
        },
        database: {
          bindingName: 'D1_DB',
          databaseName: 'cashvibe-db',
          databaseId: '0692fa7a-b07a-427f-abee-8e4425e559ed',
          connected: Boolean(env?.D1_DB),
          verifiedTableCount: required27Tables.length - missingTables.length,
          totalRequiredTables: required27Tables.length,
          missingTables,
        },
        proofStorageArchitecture: {
          provider: 'TELEGRAM_PRIVATE_CHANNEL',
          channelConfigured: Boolean(env?.TELEGRAM_PROOF_CHANNEL_ID),
          botTokenConfigured: Boolean(env?.TELEGRAM_BOT_TOKEN),
        },
        officialLinks: {
          botUsername: env?.TELEGRAM_BOT_USERNAME || 'CashVibeofficialbot',
          officialBotUrl: 'https://t.me/CashVibeofficialbot',
          supportGroupUrl: 'https://t.me/Cashvibehelp',
          updateChannelUrl: 'https://t.me/cashvibeUpdates',
        },
        bindingsConfigured: {
          d1Database: Boolean(env?.D1_DB),
          telegramProofChannel: Boolean(env?.TELEGRAM_PROOF_CHANNEL_ID),
          telegramWebhookSecret: Boolean(env?.TELEGRAM_WEBHOOK_SECRET),
          deviceFingerprintSecret: Boolean(env?.DEVICE_FINGERPRINT_SECRET),
          queues: Boolean(env?.BROADCAST_QUEUE),
        },
      }),
      { headers: { 'content-type': 'application/json', ...corsHeaders } }
    );
  },

  async queue(batch, env) {
    for (const message of batch.messages) {
      message.ack();
    }
  },
};
