ALTER TABLE "persons" ADD COLUMN "nickname" text;--> statement-breakpoint
-- Notas que são só «Alcunha: X» (X curto, sem mais frase) passam para o campo próprio.
UPDATE "persons"
SET "nickname" = btrim((regexp_match("notes", '^\s*alcunha\s*:\s*["“«'']?([^"“”«»''.,;:—\n]{1,40})["”»'']?\s*\.?\s*$', 'i'))[1]), "notes" = NULL
WHERE regexp_match("notes", '^\s*alcunha\s*:\s*["“«'']?([^"“”«»''.,;:—\n]{1,40})["”»'']?\s*\.?\s*$', 'i') IS NOT NULL;
