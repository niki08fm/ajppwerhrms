-- Designations: a list kept in Settings, like departments.
CREATE TABLE "designation" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6),
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "designation_pkey" PRIMARY KEY ("id")
);
-- One live designation per name, ignoring case.
CREATE UNIQUE INDEX "designation_name_live" ON "designation" (lower("name")) WHERE "deleted_at" IS NULL;

-- Start the list with the designations employees already have.
INSERT INTO "designation" ("name")
SELECT DISTINCT ON (lower(trim("designation"))) trim("designation")
FROM "employee"
WHERE "deleted_at" IS NULL AND trim("designation") <> ''
ORDER BY lower(trim("designation")), "designation";

-- Each person's designations over time: from a date, to the day before the next one starts.
CREATE TABLE "employee_designation" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "designation" TEXT NOT NULL,
  "valid_from" DATE NOT NULL,
  "valid_to" DATE,
  "created_by" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "employee_designation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employee_designation_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "employee_designation_employee_id_valid_from_idx" ON "employee_designation" ("employee_id", "valid_from");

-- Everyone's current designation, from the day they joined.
INSERT INTO "employee_designation" ("employee_id", "designation", "valid_from", "created_by")
SELECT "id", trim("designation"), "joined_on", 'migration'
FROM "employee"
WHERE "deleted_at" IS NULL AND trim("designation") <> '';
