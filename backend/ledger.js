/**
 * CashVibe — Genuine Double-Entry Accounting Ledger Engine (JavaScript ES Module)
 * All amounts are strictly integer paise (100 paise = ₹1.00).
 * Every transaction enforces SUM(debit_paise) === SUM(credit_paise) and immutability.
 */

import crypto from 'node:crypto';
import { normalizeForceJoinChannels } from './edge-core.js';

export function assertPositiveIntegerPaise(amountPaise, label = 'amount_paise') {
  if (typeof amountPaise !== 'number' || !Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new Error(`LEDGER_VALIDATION_ERROR: ${label} must be a positive integer in paise (received: ${amountPaise})`);
  }
}

/**
 * Ensures the 3 dedicated double-entry liability accounts and summary projection exist for a user.
 */
export function ensureUserLedgerAccounts(db, userId, now = Date.now()) {
  const existingSummary = db.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').get(userId);
  if (existingSummary) {
    return existingSummary;
  }

  const createTx = db.transaction(() => {
    const availId = `acct_avail_${userId}`;
    const pendId = `acct_pend_${userId}`;
    const clearId = `acct_clear_${userId}`;

    const insertAccount = db.prepare(`
      INSERT OR IGNORE INTO ledger_accounts (
        id, account_code, user_id, account_category, normal_balance_side,
        total_debits_paise, total_credits_paise, current_balance_paise, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'CREDIT', 0, 0, 0, 1, ?, ?)
    `);

    insertAccount.run(availId, `USER:${userId}:AVAILABLE`, userId, 'USER_AVAILABLE_LIABILITY', now, now);
    insertAccount.run(pendId, `USER:${userId}:PENDING`, userId, 'USER_PENDING_LIABILITY', now, now);
    insertAccount.run(clearId, `USER:${userId}:CLEARING`, userId, 'USER_WITHDRAWAL_CLEARING', now, now);

    db.prepare(`
      INSERT OR IGNORE INTO user_wallet_summaries (
        user_id, available_account_id, pending_account_id, clearing_account_id,
        available_paise, pending_paise, withdrawal_locked_paise, lifetime_earned_paise, withdrawn_paise, version, updated_at
      ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 1, ?)
    `).run(userId, availId, pendId, clearId, now);

    return db.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').get(userId);
  });

  return createTx();
}

/**
 * Posts a genuine double-entry accounting transaction.
 * @param {object} db - SQLite / D1 database handle
 * @param {object} params
 * @param {string} params.idempotencyKey - Unique key to prevent duplicate execution
 * @param {string} params.transactionType - Enum matching ledger_transactions.transaction_type
 * @param {string|null} params.userId - Associated user ID (if user-facing)
 * @param {string} params.referenceType - e.g. 'TASK_SUBMISSION', 'CHECKIN', 'SPIN', 'WITHDRAWAL'
 * @param {string} params.referenceId - Reference entity ID
 * @param {string} params.description - Human-readable audit description
 * @param {string} params.createdBy - 'SYSTEM', userId, or adminId
 * @param {object} [params.metadata] - Optional structured metadata
 * @param {Array<{accountId: string, entrySide: 'DEBIT'|'CREDIT', amountPaise: number, userId?: string|null}>} params.entries
 * @param {object} [params.summaryDelta] - Optional lifetime/withdrawn projection counters
 */
export function postDoubleEntryTransaction(db, params) {
  const {
    idempotencyKey,
    transactionType,
    userId = null,
    referenceType,
    referenceId,
    description,
    createdBy = 'SYSTEM',
    metadata = {},
    entries = [],
    summaryDelta = { lifetimeEarnedDeltaPaise: 0, withdrawnDeltaPaise: 0 },
  } = params;

  if (!idempotencyKey || typeof idempotencyKey !== 'string') {
    throw new Error('LEDGER_ERROR: idempotencyKey is required.');
  }

  // 1. Idempotency Guard: return existing transaction if already committed
  const existingTx = db.prepare('SELECT * FROM ledger_transactions WHERE idempotency_key = ?').get(idempotencyKey);
  if (existingTx) {
    const existingEntries = db.prepare('SELECT * FROM ledger_entries WHERE transaction_id = ?').all(existingTx.id);
    return { transaction: existingTx, entries: existingEntries, idempotentReplay: true };
  }

  if (!Array.isArray(entries) || entries.length < 2) {
    throw new Error('DOUBLE_ENTRY_VIOLATION: A journal transaction requires at least 2 entries (DEBIT and CREDIT).');
  }

  // 2. Verify Integer Paise & Balanced Debits === Credits
  let sumDebitsPaise = 0;
  let sumCreditsPaise = 0;

  for (const line of entries) {
    assertPositiveIntegerPaise(line.amountPaise, `Entry amount for account ${line.accountId}`);
    if (line.entrySide === 'DEBIT') {
      sumDebitsPaise += line.amountPaise;
    } else if (line.entrySide === 'CREDIT') {
      sumCreditsPaise += line.amountPaise;
    } else {
      throw new Error(`DOUBLE_ENTRY_VIOLATION: Invalid entrySide "${line.entrySide}"`);
    }
  }

  if (sumDebitsPaise !== sumCreditsPaise || sumDebitsPaise <= 0) {
    throw new Error(
      `DOUBLE_ENTRY_IMBALANCE: Total debits (${sumDebitsPaise} paise) must equal total credits (${sumCreditsPaise} paise).`
    );
  }

  const executeAtomicPosting = db.transaction(() => {
    const now = Date.now();
    const txId = `ltx_${crypto.randomBytes(8).toString('hex')}`;

    db.prepare(`
      INSERT INTO ledger_transactions (
        id, idempotency_key, transaction_type, user_id, reference_type, reference_id,
        total_amount_paise, description, metadata_json, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txId,
      idempotencyKey,
      transactionType,
      userId,
      referenceType,
      referenceId,
      sumDebitsPaise,
      description,
      JSON.stringify(metadata),
      createdBy,
      now
    );

    const insertedEntries = [];
    const affectedUsers = new Set();
    if (userId) affectedUsers.add(userId);

    for (const line of entries) {
      const account = db.prepare('SELECT * FROM ledger_accounts WHERE id = ?').get(line.accountId);
      if (!account) {
        throw new Error(`LEDGER_ACCOUNT_NOT_FOUND: Account "${line.accountId}" does not exist.`);
      }

      const debitPaise = line.entrySide === 'DEBIT' ? line.amountPaise : 0;
      const creditPaise = line.entrySide === 'CREDIT' ? line.amountPaise : 0;

      const newTotalDebits = account.total_debits_paise + debitPaise;
      const newTotalCredits = account.total_credits_paise + creditPaise;

      // Normal balance calculation:
      // DEBIT-normal accounts (Assets, Expenses): balance = total_debits - total_credits
      // CREDIT-normal accounts (User Liabilities, Escrow, Revenue): balance = total_credits - total_debits
      const newRunningBalance =
        account.normal_balance_side === 'DEBIT'
          ? newTotalDebits - newTotalCredits
          : newTotalCredits - newTotalDebits;

      if (newRunningBalance < 0) {
        throw new Error(
          `INSUFFICIENT_FUNDS: Account "${account.account_code}" cannot become negative (attempted balance: ${newRunningBalance} paise).`
        );
      }

      const updateRes = db.prepare(`
        UPDATE ledger_accounts
        SET total_debits_paise = ?,
            total_credits_paise = ?,
            current_balance_paise = ?,
            version = version + 1,
            updated_at = ?
        WHERE id = ? AND version = ?
      `).run(newTotalDebits, newTotalCredits, newRunningBalance, now, account.id, account.version);

      if (updateRes.changes !== 1) {
        throw new Error(`CONCURRENCY_CONFLICT: Optimistic lock failed on account "${account.account_code}".`);
      }

      const entryId = `len_${crypto.randomBytes(8).toString('hex')}`;
      const lineUserId = line.userId || account.user_id || userId || null;
      if (lineUserId) affectedUsers.add(lineUserId);

      db.prepare(`
        INSERT INTO ledger_entries (
          id, transaction_id, account_id, user_id, entry_side,
          debit_paise, credit_paise, running_account_balance_paise, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        entryId,
        txId,
        account.id,
        lineUserId,
        line.entrySide,
        debitPaise,
        creditPaise,
        newRunningBalance,
        now
      );

      insertedEntries.push({
        id: entryId,
        transaction_id: txId,
        account_id: account.id,
        account_code: account.account_code,
        entry_side: line.entrySide,
        debit_paise: debitPaise,
        credit_paise: creditPaise,
        running_account_balance_paise: newRunningBalance,
      });
    }

    // Synchronize user_wallet_summaries directly from the authoritative ledger_accounts balances
    for (const targetUserId of affectedUsers) {
      const summary = db.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').get(targetUserId);
      if (summary) {
        const availAcct = db.prepare('SELECT current_balance_paise FROM ledger_accounts WHERE id = ?').get(summary.available_account_id);
        const pendAcct = db.prepare('SELECT current_balance_paise FROM ledger_accounts WHERE id = ?').get(summary.pending_account_id);
        const clearAcct = db.prepare('SELECT current_balance_paise FROM ledger_accounts WHERE id = ?').get(summary.clearing_account_id);

        const lifetimeDelta = targetUserId === userId ? (summaryDelta.lifetimeEarnedDeltaPaise || 0) : 0;
        const withdrawnDelta = targetUserId === userId ? (summaryDelta.withdrawnDeltaPaise || 0) : 0;

        db.prepare(`
          UPDATE user_wallet_summaries
          SET available_paise = ?,
              pending_paise = ?,
              withdrawal_locked_paise = ?,
              lifetime_earned_paise = lifetime_earned_paise + ?,
              withdrawn_paise = withdrawn_paise + ?,
              version = version + 1,
              updated_at = ?
          WHERE user_id = ?
        `).run(
          availAcct.current_balance_paise,
          pendAcct.current_balance_paise,
          clearAcct.current_balance_paise,
          lifetimeDelta,
          withdrawnDelta,
          now,
          targetUserId
        );
      }
    }

    const txRecord = db.prepare('SELECT * FROM ledger_transactions WHERE id = ?').get(txId);
    return { transaction: txRecord, entries: insertedEntries, idempotentReplay: false };
  });

  return executeAtomicPosting();
}

export function formatPaiseToRupees(paise) {
  const num = Number(paise || 0);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  return rem === 0 ? `${sign}₹${rupees.toLocaleString('en-IN')}` : `${sign}₹${(abs / 100).toFixed(2)}`;
}

export function getPlatformConfig(db) {
  const row = db.prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'").get();
  let parsed = {};
  try {
    parsed = row ? JSON.parse(row.setting_value_json) : {};
  } catch {
    parsed = {};
  }
  const botUrl = parsed.officialBotUrl || parsed.botUrl || 'https://t.me/CashVibeofficialbot';
  const forceJoinChannels = normalizeForceJoinChannels(parsed);
  const activeForceJoinChannels = forceJoinChannels.filter((c) => c.enabled !== false);
  const primarySupport =
    activeForceJoinChannels.find((c) => /help|support|group|chat|discuss/i.test(`${c.label} ${c.chatId}`)) ||
    activeForceJoinChannels[0] ||
    null;
  const secondaryUpdates =
    activeForceJoinChannels.find((c) => primarySupport && c.id !== primarySupport.id) || null;
  const supportUrl =
    primarySupport?.inviteUrl || parsed.supportGroupUrl || parsed.discussionGroupUrl || 'https://t.me/Cashvibehelp';
  const updatesUrl = secondaryUpdates?.inviteUrl || '';
  return {
    ...parsed,
    botUsername: parsed.botUsername || 'CashVibeofficialbot',
    botUrl,
    officialBotUrl: botUrl,
    forceJoinChannels,
    activeForceJoinChannels,
    mandatoryUpdatesChannel: secondaryUpdates?.chatId || '',
    updatesChannelUrl: updatesUrl,
    updateChannelUrl: updatesUrl,
    mandatoryDiscussionGroup: primarySupport?.chatId || parsed.mandatoryDiscussionGroup || '@Cashvibehelp',
    supportGroupUrl: supportUrl,
    discussionGroupUrl: supportUrl,
    minReferralsForWithdrawal: Math.max(2, Math.trunc(Number(parsed.minReferralsForWithdrawal ?? 2))),
  };
}

