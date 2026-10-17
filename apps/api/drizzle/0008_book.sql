CREATE TABLE "book_editions" (
	"id" text PRIMARY KEY NOT NULL,
	"tree_id" text NOT NULL,
	"file" text NOT NULL,
	"bytes" integer NOT NULL,
	"pages" integer NOT NULL,
	"persons" integer NOT NULL,
	"source_at" timestamp with time zone NOT NULL,
	"trigger" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "book_texts" (
	"person_id" text PRIMARY KEY NOT NULL,
	"tree_id" text NOT NULL,
	"hash" text NOT NULL,
	"story" text NOT NULL,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "book_editions" ADD CONSTRAINT "book_editions_tree_id_trees_id_fk" FOREIGN KEY ("tree_id") REFERENCES "public"."trees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_editions" ADD CONSTRAINT "book_editions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_texts" ADD CONSTRAINT "book_texts_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_texts" ADD CONSTRAINT "book_texts_tree_id_trees_id_fk" FOREIGN KEY ("tree_id") REFERENCES "public"."trees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "book_editions_tree_idx" ON "book_editions" USING btree ("tree_id","created_at");