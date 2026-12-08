-- Emails about found books they once picked up; on unless turned off
ALTER TABLE "User" ADD COLUMN "foundEmails" BOOLEAN NOT NULL DEFAULT true;
