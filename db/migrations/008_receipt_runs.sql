-- "Try again" can re-run a receipt that failed on our side, so each run is numbered and its
-- attempts kept, the same way summaries are (004_job_records.sql).
ALTER TABLE receipts ADD COLUMN run int NOT NULL DEFAULT 1;
ALTER TABLE receipt_attempts ADD COLUMN run int NOT NULL DEFAULT 1;

ALTER TABLE receipts ADD CONSTRAINT receipts_run_positive CHECK (run >= 1);
ALTER TABLE receipt_attempts ADD CONSTRAINT receipt_attempts_run_positive CHECK (run >= 1);

DROP INDEX IF EXISTS receipt_attempts_receipt_idx;
CREATE INDEX receipt_attempts_receipt_idx ON receipt_attempts(receipt_id, run, n);

COMMENT ON COLUMN receipts.run IS 'How many times this receipt has been run: 1 at upload, +1 for each "Try again" after a failure on our side.';
COMMENT ON COLUMN receipts.attempt IS 'Current or last job attempt in this run. Internal; never shown to users.';
COMMENT ON COLUMN receipt_attempts.run IS 'Which run of the receipt this attempt belongs to (see receipts.run).';
COMMENT ON COLUMN receipt_attempts.n IS 'Attempt number within the run, 1-based.';
