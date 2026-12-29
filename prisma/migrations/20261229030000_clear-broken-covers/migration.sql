-- Books added from a search result with no cover were given the address of
-- one with no ID, which never loads and stopped a real one being found.
-- They go back to having none, and are looked up again when next opened.
UPDATE "Book"
SET "cover" = '', "detailsFetchedAt" = NULL
WHERE "cover" = 'https://covers.openlibrary.org/b/id/-L.jpg';
