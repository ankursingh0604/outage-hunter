-- Track every user action for the activity feed.
CREATE TABLE events (
  id          SERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL,
  kind        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX events_user_id_idx ON events (user_id);

-- Speed up the admin search page.
CREATE INDEX users_email_idx ON users (email);
