CREATE TABLE trial_keys (
  id SERIAL PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  -- Unix seconds. This exact number is part of the link's signature.
  expires_at BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);
