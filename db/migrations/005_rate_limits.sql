-- Rate limiting for the two endpoints that start AI work: upload and "Summarise".
-- One row per allowed request, weighted by cost (an upload costs one per receipt).
-- Kept in Postgres so the limit holds across processes and restarts without adding a service.
CREATE TABLE rate_limit_hits (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action      text NOT NULL,
  cost        int  NOT NULL CHECK (cost > 0),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_limit_hits_lookup_idx ON rate_limit_hits(user_id, action, created_at);

COMMENT ON TABLE  rate_limit_hits IS 'One row per allowed upload or summary request; old rows are deleted as limits are checked. Rejected requests are not recorded.';
COMMENT ON COLUMN rate_limit_hits.action IS 'upload | summary';
COMMENT ON COLUMN rate_limit_hits.cost   IS 'How much of the limit this request used: receipts for an upload, 1 for a summary.';
