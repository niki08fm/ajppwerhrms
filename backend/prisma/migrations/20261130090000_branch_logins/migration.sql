-- Branch logins: users who only add new employees and see the ones they added.

-- A password reset or disabling a login ends its open sessions.
ALTER TABLE "app_user" ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 1;

-- Who added an employee (a branch login, or HR).
ALTER TABLE "employee" ADD COLUMN "added_by_id" UUID;
ALTER TABLE "employee" ADD CONSTRAINT "employee_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "employee_added_by_id_idx" ON "employee"("added_by_id");

-- The Branch role: add new employees, nothing else.
INSERT INTO "role" ("name", "permissions") VALUES ('Branch', ARRAY['people.create']) ON CONFLICT ("name") DO NOTHING;

-- HR admins can also add employees this way and manage branch logins.
UPDATE "role"
SET "permissions" = ARRAY(SELECT DISTINCT unnest("permissions" || ARRAY['people.create', 'users.manage']))
WHERE "name" = 'HR Admin';
