-- Library catalogs write who it's by into an edition's title ("Flowers for
-- Algernon [by] Daniel Keyes", "Beloved / by Toni Morrison"). Keep the title
-- alone. Only rows with the marker change, and only when a title is left.
UPDATE "Book" SET "title" = trim(substr("title", 1, instr("title", ' [by] ') - 1))
  WHERE instr("title", ' [by] ') > 1;
UPDATE "Book" SET "title" = trim(substr("title", 1, instr("title", ' / by ') - 1))
  WHERE instr("title", ' / by ') > 1;
UPDATE "CatalogBook" SET "title" = trim(substr("title", 1, instr("title", ' [by] ') - 1))
  WHERE instr("title", ' [by] ') > 1;
UPDATE "CatalogBook" SET "title" = trim(substr("title", 1, instr("title", ' / by ') - 1))
  WHERE instr("title", ' / by ') > 1;
UPDATE "WantToRead" SET "title" = trim(substr("title", 1, instr("title", ' [by] ') - 1))
  WHERE instr("title", ' [by] ') > 1;
UPDATE "WantToRead" SET "title" = trim(substr("title", 1, instr("title", ' / by ') - 1))
  WHERE instr("title", ' / by ') > 1;
UPDATE "WorkNote" SET "title" = trim(substr("title", 1, instr("title", ' [by] ') - 1))
  WHERE instr("title", ' [by] ') > 1;
UPDATE "WorkNote" SET "title" = trim(substr("title", 1, instr("title", ' / by ') - 1))
  WHERE instr("title", ' / by ') > 1;
