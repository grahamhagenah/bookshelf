-- Hand fixes and hidden entries in the dashboard's catalog. Columns are
-- added in place: nothing to copy, so nothing that can fail on old rows.
ALTER TABLE "CatalogBook" ADD COLUMN "editedAt" DATETIME;
ALTER TABLE "CatalogBook" ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;
