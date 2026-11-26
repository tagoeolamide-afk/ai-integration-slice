-- When work on a receipt/summary first began, kept across retries.
-- The UI uses it to decide when a delay is long enough to tell the user (2 minutes),
-- without ever exposing attempt counts.
ALTER TABLE receipts  ADD COLUMN first_started_at timestamptz;
ALTER TABLE summaries ADD COLUMN first_started_at timestamptz;
