-- Who lent a loan or advance: us (the company running payroll) or a client company.
CREATE TYPE "LoanLender" AS ENUM ('OURS', 'CLIENT');

ALTER TABLE "loan" ADD COLUMN "lender" "LoanLender" NOT NULL DEFAULT 'OURS';
ALTER TABLE "loan" ADD COLUMN "lender_name" TEXT;
ALTER TABLE "advance" ADD COLUMN "lender" "LoanLender" NOT NULL DEFAULT 'OURS';
ALTER TABLE "advance" ADD COLUMN "lender_name" TEXT;

-- A client loan names the client.
ALTER TABLE "loan" ADD CONSTRAINT "loan_client_named" CHECK ("lender" = 'OURS' OR length(trim(coalesce("lender_name", ''))) > 0);
ALTER TABLE "advance" ADD CONSTRAINT "advance_client_named" CHECK ("lender" = 'OURS' OR length(trim(coalesce("lender_name", ''))) > 0);
