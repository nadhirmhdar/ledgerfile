-- The sample client is marked by a stored flag instead of its name.
--
-- What it adds: one nullable column, clients.sample_added_at, with no default. Null means a real client. The application sets it only when it creates the
-- sample (the first-run button and the sample seed); renaming the client leaves it. No grant changes, and no screen edits it.
--
-- Safe for db:setup-hosted on the live database while an older build is serving: the old code never reads or writes it, and the one update below touches
-- only rows with the sample's exact name, setting the new column to the client's creation time.
--
-- Known edges: a real client someone typed with exactly that name before this migration is flagged too; and a sample added by the older build after this
-- migration is not flagged.
alter table clients add column sample_added_at timestamptz;
update clients set sample_added_at = created_at where name = 'Falcon Trading LLC (sample)' and sample_added_at is null;
