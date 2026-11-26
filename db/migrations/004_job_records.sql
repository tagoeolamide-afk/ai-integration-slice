-- Job records: one row per unit of work (a receipt to read, a batch to summarise) holding its status,
-- its attempts, and on failure both the message the user sees and the real error for us.

-- The real technical error, kept apart from the friendly failure_message. Never sent to the browser.
ALTER TABLE receipts         ADD COLUMN error_detail text;
ALTER TABLE receipt_attempts ADD COLUMN error_detail text;
ALTER TABLE summaries        ADD COLUMN error_detail text;

-- Summaries get the same record as receipts: an attempt limit and one row per attempt.
-- "Summarise" can be re-run on a batch, so each run is numbered and its attempts kept.
ALTER TABLE summaries ADD COLUMN max_attempts int NOT NULL DEFAULT 3;
ALTER TABLE summaries ADD COLUMN run int NOT NULL DEFAULT 1;

CREATE TABLE summary_attempts (
  id            bigserial PRIMARY KEY,
  batch_id      uuid NOT NULL REFERENCES summaries(batch_id) ON DELETE CASCADE,
  run           int  NOT NULL,
  n             int  NOT NULL,
  outcome       text NOT NULL,
  stage         text,
  note          text NOT NULL,
  error_detail  text,
  duration_ms   int,
  model         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX summary_attempts_batch_idx ON summary_attempts(batch_id, run, n);

-- Describe every job column inside the database, so Prisma Studio and psql show what it means.
COMMENT ON TABLE  receipts IS 'Job record for reading one receipt (one uploaded file).';
COMMENT ON COLUMN receipts.status           IS 'pending → processing → done | failed. The only status the UI shows.';
COMMENT ON COLUMN receipts.attempt          IS 'Current or last job attempt, 1-based once started. Internal; never shown to users.';
COMMENT ON COLUMN receipts.max_attempts     IS 'Job attempts allowed (retries.attempts in tally.config.ts).';
COMMENT ON COLUMN receipts.retry_reason     IS 'Internal: why the previous attempt failed. Not shown to users.';
COMMENT ON COLUMN receipts.started_at       IS 'Start of the current attempt.';
COMMENT ON COLUMN receipts.first_started_at IS 'Start of the first attempt; drives the 2-minute "issue on our end" notice.';
COMMENT ON COLUMN receipts.finished_at      IS 'When the job settled as done or failed.';
COMMENT ON COLUMN receipts.failure_code     IS 'unreadable | not_a_receipt | model_unavailable | invalid_output';
COMMENT ON COLUMN receipts.failure_message  IS 'What the USER sees on failure (plain language, no model names).';
COMMENT ON COLUMN receipts.error_detail     IS 'For US: the real technical error behind the failure. Never sent to the browser.';

COMMENT ON TABLE  receipt_attempts IS 'One row per job attempt at a receipt. Internal record; never shown to users.';
COMMENT ON COLUMN receipt_attempts.n            IS 'Attempt number, 1-based.';
COMMENT ON COLUMN receipt_attempts.outcome      IS 'success | timeout | no_response | unreadable | not_a_receipt | invalid_output | error';
COMMENT ON COLUMN receipt_attempts.stage        IS 'Where the attempt ended: ocr | structure';
COMMENT ON COLUMN receipt_attempts.note         IS 'Plain-English summary of the attempt.';
COMMENT ON COLUMN receipt_attempts.error_detail IS 'The real technical error, when the attempt failed.';
COMMENT ON COLUMN receipt_attempts.ocr_model       IS 'The Gemini model that answered (the backup may have stepped in).';
COMMENT ON COLUMN receipt_attempts.structure_model IS 'The DeepSeek model that answered.';

COMMENT ON TABLE  summaries IS 'Job record for summarising one batch (the latest run).';
COMMENT ON COLUMN summaries.status           IS 'pending → processing → done | failed. The only status the UI shows.';
COMMENT ON COLUMN summaries.run              IS 'How many times "Summarise" has been run on this batch; attempts are kept per run.';
COMMENT ON COLUMN summaries.attempt          IS 'Current or last job attempt in this run. Internal; never shown to users.';
COMMENT ON COLUMN summaries.max_attempts     IS 'Job attempts allowed (retries.attempts in tally.config.ts).';
COMMENT ON COLUMN summaries.first_started_at IS 'Start of the first attempt; drives the 2-minute "issue on our end" notice.';
COMMENT ON COLUMN summaries.failure_code     IS 'invalid_output | model_unavailable';
COMMENT ON COLUMN summaries.failure_message  IS 'What the USER sees on failure.';
COMMENT ON COLUMN summaries.error_detail     IS 'For US: the real technical error behind the failure. Never sent to the browser.';
COMMENT ON COLUMN summaries.model            IS 'The DeepSeek model that wrote the summary.';

COMMENT ON TABLE  summary_attempts IS 'One row per job attempt at a summary, per run. Internal record; never shown to users.';
COMMENT ON COLUMN summary_attempts.outcome      IS 'success | timeout | no_response | invalid_output | error';
COMMENT ON COLUMN summary_attempts.error_detail IS 'The real technical error, when the attempt failed.';
