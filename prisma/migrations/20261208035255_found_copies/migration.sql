-- CreateTable
CREATE TABLE "FoundCopy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "cover" TEXT NOT NULL DEFAULT '',
    "openLibraryKey" TEXT,
    "isbn" TEXT,
    "scans" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "FoundCopyEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "place" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "copyId" TEXT NOT NULL,
    "userId" TEXT,
    "bookId" TEXT,
    "joined" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "FoundCopyEvent_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "FoundCopy" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FoundCopyEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "FoundCopy_code_key" ON "FoundCopy"("code");

-- CreateIndex
CREATE INDEX "FoundCopyEvent_copyId_createdAt_idx" ON "FoundCopyEvent"("copyId", "createdAt");
