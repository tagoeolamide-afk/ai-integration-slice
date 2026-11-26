-- Constraints that make invalid states impossible, as a last line of defence against application bugs.
-- Each is named for the rule it enforces, so a violation reads as a sentence in the logs.

-- ---------- receipts ----------
ALTER TABLE receipts
  ADD CONSTRAINT receipts_position_positive         CHECK (position >= 1),
  ADD CONSTRAINT receipts_mime_type_allowed         CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf')),
  ADD CONSTRAINT receipts_storage_key_unique        UNIQUE (storage_key),
  ADD CONSTRAINT receipts_attempt_in_range          CHECK (attempt >= 0 AND max_attempts >= 1 AND attempt <= max_attempts),
  -- A result exists exactly when the receipt is done.
  ADD CONSTRAINT receipts_extraction_iff_done       CHECK ((status = 'done') = (extraction IS NOT NULL)),
  ADD CONSTRAINT receipts_extraction_is_object      CHECK (extraction IS NULL OR jsonb_typeof(extraction) = 'object'),
  -- A failed receipt always says why (to the user and to us by code); anything else carries no failure.
  ADD CONSTRAINT receipts_failed_has_reason         CHECK (status <> 'failed' OR (failure_code IS NOT NULL AND failure_message IS NOT NULL)),
  ADD CONSTRAINT receipts_failure_only_when_failed  CHECK (status = 'failed' OR (failure_code IS NULL AND failure_message IS NULL)),
  ADD CONSTRAINT receipts_failure_code_known        CHECK (failure_code IN ('unreadable', 'not_a_receipt', 'model_unavailable', 'invalid_output'));

-- ---------- receipt_attempts ----------
ALTER TABLE receipt_attempts
  ADD CONSTRAINT receipt_attempts_n_positive        CHECK (n >= 1),
  ADD CONSTRAINT receipt_attempts_outcome_known     CHECK (outcome IN ('success', 'timeout', 'no_response', 'error', 'unreadable', 'not_a_receipt', 'invalid_output')),
  ADD CONSTRAINT receipt_attempts_stage_known       CHECK (stage IN ('ocr', 'structure')),
  ADD CONSTRAINT receipt_attempts_duration_valid    CHECK (duration_ms >= 0);

-- ---------- summaries ----------
ALTER TABLE summaries
  ADD CONSTRAINT summaries_run_positive             CHECK (run >= 1),
  ADD CONSTRAINT summaries_attempt_in_range         CHECK (attempt >= 0 AND max_attempts >= 1 AND attempt <= max_attempts),
  ADD CONSTRAINT summaries_analysis_iff_done        CHECK ((status = 'done') = (analysis IS NOT NULL)),
  ADD CONSTRAINT summaries_analysis_is_object       CHECK (analysis IS NULL OR jsonb_typeof(analysis) = 'object'),
  ADD CONSTRAINT summaries_failed_has_reason        CHECK (status <> 'failed' OR (failure_code IS NOT NULL AND failure_message IS NOT NULL)),
  ADD CONSTRAINT summaries_failure_only_when_failed CHECK (status = 'failed' OR (failure_code IS NULL AND failure_message IS NULL)),
  ADD CONSTRAINT summaries_failure_code_known       CHECK (failure_code IN ('model_unavailable', 'invalid_output'));

-- ---------- summary_attempts ----------
ALTER TABLE summary_attempts
  ADD CONSTRAINT summary_attempts_run_n_positive    CHECK (run >= 1 AND n >= 1),
  ADD CONSTRAINT summary_attempts_outcome_known     CHECK (outcome IN ('success', 'timeout', 'no_response', 'error', 'invalid_output')),
  ADD CONSTRAINT summary_attempts_stage_known       CHECK (stage = 'summary'),
  ADD CONSTRAINT summary_attempts_duration_valid    CHECK (duration_ms >= 0);

-- ---------- sessions, rate limits ----------
ALTER TABLE sessions
  ADD CONSTRAINT sessions_expire_after_creation     CHECK (expires_at > created_at);
ALTER TABLE rate_limit_hits
  ADD CONSTRAINT rate_limit_hits_action_known       CHECK (action IN ('upload', 'summary'));

-- Correct the original comment: the token is stored as an HMAC-SHA256 keyed with SESSION_SECRET, not a plain SHA-256.
COMMENT ON COLUMN sessions.token_hash IS 'HMAC-SHA256 (keyed with SESSION_SECRET) of the random token in the cookie. The raw token is never stored.';
