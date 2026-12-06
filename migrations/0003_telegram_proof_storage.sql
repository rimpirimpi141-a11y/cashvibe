-- ============================================================================
-- CashVibe — Production Migration 0003: Private Telegram Proof Storage
-- Target Database: cashvibe-db (0692fa7a-b07a-427f-abee-8e4425e559ed)
-- Private Proof Storage Channel Invite Reference: https://t.me/+X8UMeAAey_xjOTll
-- ============================================================================
-- IMPORTANT:
-- - Non-destructive migration: preserves all existing users, balances, ledger entries,
--   tasks, referrals, and task submissions.
-- - Never stores binary image blobs in Cloudflare D1.
-- - Stores Telegram proof metadata (chat_id, message_id, file_id, t.me/c/... message link,
--   storage status, SHA-256 file hash, and stored timestamp) on task_submissions.
-- ============================================================================

ALTER TABLE task_submissions ADD COLUMN telegram_chat_id TEXT;
ALTER TABLE task_submissions ADD COLUMN telegram_message_id INTEGER;
ALTER TABLE task_submissions ADD COLUMN telegram_file_id TEXT;
ALTER TABLE task_submissions ADD COLUMN telegram_message_link TEXT;
ALTER TABLE task_submissions ADD COLUMN proof_storage_status TEXT NOT NULL DEFAULT 'STORED';
ALTER TABLE task_submissions ADD COLUMN proof_file_hash TEXT;
ALTER TABLE task_submissions ADD COLUMN proof_stored_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_submissions_telegram_msg
  ON task_submissions(telegram_chat_id, telegram_message_id)
  WHERE telegram_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_submissions_proof_hash
  ON task_submissions(proof_file_hash)
  WHERE proof_file_hash IS NOT NULL;
