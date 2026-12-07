-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "weeks" INTEGER;

-- Requests for more time made before this kept the weeks in the message;
-- move them across (a message that isn't a number becomes 1 week)
UPDATE "Notification"
SET "weeks" = MAX(1, CAST("message" AS INTEGER)), "message" = NULL
WHERE "type" = 'EXTENSION_REQUEST';
