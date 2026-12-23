-- Telegram confirmation for gift reservations.
-- Existing reservations stay valid; new reservations use the extra fields below.
ALTER TABLE reservations ADD COLUMN guest_telegram_username TEXT NOT NULL DEFAULT '';
ALTER TABLE reservations ADD COLUMN telegram_confirmed_at TEXT;
ALTER TABLE reservations ADD COLUMN telegram_message_sent_at TEXT;
ALTER TABLE reservations ADD COLUMN telegram_delivery_error TEXT NOT NULL DEFAULT '';
ALTER TABLE reservations ADD COLUMN expires_at TEXT;

CREATE INDEX IF NOT EXISTS idx_reservations_expiry ON reservations(expires_at);
CREATE INDEX IF NOT EXISTS idx_reservations_telegram_username ON reservations(guest_telegram_username);
