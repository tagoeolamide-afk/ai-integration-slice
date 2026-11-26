-- Which model actually produced each result (the backup model may have stepped in).
-- Internal record only; never shown to users.
ALTER TABLE receipt_attempts ADD COLUMN ocr_model text;
ALTER TABLE receipt_attempts ADD COLUMN structure_model text;
ALTER TABLE summaries ADD COLUMN model text;
