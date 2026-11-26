-- receipts_batch_idx duplicated the index Postgres already builds for UNIQUE (batch_id, position)
-- (receipts_batch_id_position_key): same columns, same order. It only added work to every write.
DROP INDEX IF EXISTS receipts_batch_idx;
