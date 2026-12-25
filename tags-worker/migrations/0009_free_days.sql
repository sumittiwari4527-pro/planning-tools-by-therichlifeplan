-- Free trials counted in days, next to the ones counted in months.
ALTER TABLE batches ADD COLUMN free_days INTEGER;                          -- NULL = use free_months. 0 = pay before using it
-- How long everything keeps working after the free period. Trials in months have 7 extra days, trials in days have none.
ALTER TABLE tags ADD COLUMN extra_days INTEGER NOT NULL DEFAULT 7;
