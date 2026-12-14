CREATE TABLE "packing_reminder_recipient" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text DEFAULT 'packing' NOT NULL,
	"day_key" text NOT NULL,
	"admin_id" text NOT NULL,
	"scope_mode" text NOT NULL,
	"scope_branch_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"count" integer,
	"checked_at" timestamp with time zone,
	"is_read" boolean DEFAULT false NOT NULL,
	"read_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "packing_reminder_recipient_identity_unique" UNIQUE("kind","day_key","admin_id")
);
--> statement-breakpoint
CREATE TABLE "packing_reminder_run" (
	"id" text PRIMARY KEY NOT NULL,
	"day_key" text NOT NULL,
	"window_before" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "packing_reminder_run_day_key_unique" UNIQUE("day_key")
);
--> statement-breakpoint
ALTER TABLE "packing_reminder_recipient" ADD CONSTRAINT "packing_reminder_recipient_day_key_packing_reminder_run_day_key_fk" FOREIGN KEY ("day_key") REFERENCES "public"."packing_reminder_run"("day_key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packing_reminder_recipient" ADD CONSTRAINT "packing_reminder_recipient_admin_id_user_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_packing_reminder_recipient_admin_read_checked" ON "packing_reminder_recipient" USING btree ("admin_id","is_read","checked_at");