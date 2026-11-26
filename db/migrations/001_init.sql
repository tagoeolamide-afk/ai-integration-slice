-- Tally: receipts → expense summaries
-- Money is stored in kobo (integer). Every status the UI shows is a column here,
-- and every failure keeps its code + human message so the UI can tell the truth.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  -- sha256 of the random token stored in the cookie (the raw token is never stored)
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE batches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX batches_user_idx ON batches(user_id, created_at DESC);

CREATE TYPE receipt_status AS ENUM ('pending', 'processing', 'done', 'failed');

CREATE TABLE receipts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id         uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  position         int  NOT NULL,
  file_name        text NOT NULL,
  mime_type        text NOT NULL,
  size_bytes       int  NOT NULL CHECK (size_bytes > 0),
  storage_key      text NOT NULL,

  status           receipt_status NOT NULL DEFAULT 'pending',
  attempt          int  NOT NULL DEFAULT 0,          -- current/last attempt number (1-based once started)
  max_attempts     int  NOT NULL DEFAULT 3,
  retry_reason     text,                              -- why the previous attempt failed (shown while retrying)
  started_at       timestamptz,                       -- start of the current attempt
  finished_at      timestamptz,

  ocr_text         text,                              -- Role A output (Gemini)
  extraction       jsonb,                             -- Role B output (DeepSeek), schema-validated
  failure_code     text,                              -- unreadable | not_a_receipt | model_unavailable | invalid_output
  failure_message  text,

  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, position)
);
CREATE INDEX receipts_batch_idx ON receipts(batch_id, position);

-- One row per attempt per receipt: drives the "How this receipt was processed" timeline
CREATE TABLE receipt_attempts (
  id           bigserial PRIMARY KEY,
  receipt_id   uuid NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  n            int  NOT NULL,
  outcome      text NOT NULL,   -- success | timeout | no_response | unreadable | not_a_receipt | invalid_output | error
  stage        text,            -- ocr | structure (where it ended)
  note         text NOT NULL,
  duration_ms  int,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX receipt_attempts_receipt_idx ON receipt_attempts(receipt_id, n);

CREATE TYPE summary_status AS ENUM ('pending', 'processing', 'done', 'failed');

-- Latest summary per batch (re-running "Summarise" replaces it)
CREATE TABLE summaries (
  batch_id         uuid PRIMARY KEY REFERENCES batches(id) ON DELETE CASCADE,
  status           summary_status NOT NULL DEFAULT 'pending',
  attempt          int  NOT NULL DEFAULT 0,
  analysis         jsonb,          -- Role B output, schema-validated: overview + flags
  failure_code     text,
  failure_message  text,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
