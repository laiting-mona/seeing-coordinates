-- Cached replies of the assisting language model (D1 database seeing-coordinates-log). Last edited: 2026-11-27: first version.
-- One row per (model, prompt version, question): the same question always gets the same parse.
-- The reply is the model's raw JSON (node ids and an intent); it is checked against the graph again on every read.
-- No question text is stored here: k is a SHA-256 of model, prompt version and question.
CREATE TABLE IF NOT EXISTS parse_cache (
  k       TEXT PRIMARY KEY,
  reply   TEXT NOT NULL,
  model   TEXT NOT NULL,
  created TEXT NOT NULL            -- ISO 8601 UTC
);
