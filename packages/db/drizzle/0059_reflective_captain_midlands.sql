CREATE TABLE "order_group" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"contact_phone" text NOT NULL,
	"contact_email" text NOT NULL,
	"address_id" text,
	"payment_status" text DEFAULT 'pending' NOT NULL,
	"payment_method" text,
	"payment_failure_reason" text,
	"midtrans_failure_status" text,
	"midtrans_transaction_id" text,
	"snap_redirect_url" text,
	"subtotal" numeric(15, 2) NOT NULL,
	"shipping_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"shipping_before_subsidy" numeric(15, 2) DEFAULT '0' NOT NULL,
	"shipping_subsidy" numeric(15, 2) DEFAULT '0' NOT NULL,
	"merchant_funding" numeric(15, 2) DEFAULT '0' NOT NULL,
	"service_fee" numeric(15, 2) DEFAULT '0' NOT NULL,
	"ppn_rate" numeric(9, 6) DEFAULT '0' NOT NULL,
	"ppn_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"total" numeric(15, 2) NOT NULL,
	"pricing_contract_version" integer DEFAULT 1 NOT NULL,
	"pricing_snapshot" jsonb,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_group_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "order_group_payment_status_valid" CHECK ("order_group"."payment_status" in ('pending', 'paid', 'failed')),
	CONSTRAINT "order_group_amounts_nonnegative" CHECK ("order_group"."subtotal" >= 0 and "order_group"."shipping_cost" >= 0 and "order_group"."discount" >= 0 and "order_group"."shipping_before_subsidy" >= 0 and "order_group"."shipping_subsidy" >= 0 and "order_group"."merchant_funding" >= 0 and "order_group"."service_fee" >= 0 and "order_group"."ppn_amount" >= 0 and "order_group"."total" >= 0),
	CONSTRAINT "order_group_ppn_rate_valid" CHECK ("order_group"."ppn_rate" >= 0 and "order_group"."ppn_rate" <= 100),
	CONSTRAINT "order_group_pricing_snapshot_size" CHECK ("order_group"."pricing_snapshot" is null or octet_length("order_group"."pricing_snapshot"::text) <= 262144)
);
--> statement-breakpoint
ALTER TABLE "checkout_attempt" DROP CONSTRAINT "checkout_attempt_version_valid";--> statement-breakpoint
ALTER TABLE "checkout_attempt" DROP CONSTRAINT "checkout_attempt_promotion_valid";--> statement-breakpoint
ALTER TABLE "checkout_attempt" DROP CONSTRAINT "checkout_attempt_snapshot_valid";--> statement-breakpoint
ALTER TABLE "admin_role_grant" DROP CONSTRAINT "admin_role_grant_module_scope_shape_check";--> statement-breakpoint
ALTER TABLE "discount_redemption" DROP CONSTRAINT "discount_redemption_owner_required";--> statement-breakpoint
ALTER TABLE "discount_redemption" DROP CONSTRAINT "discount_redemption_consumed_order_required";--> statement-breakpoint
ALTER TABLE "order_discount_allocation" DROP CONSTRAINT "order_discount_allocation_redemption_ownership_fk";
--> statement-breakpoint
ALTER TABLE "jubelio_sales_operation" DROP CONSTRAINT "jubelio_sales_operation_attempt_order_fk";
--> statement-breakpoint
DROP INDEX "order_discount_allocation_shipping_unique";--> statement-breakpoint
DROP INDEX "jubelio_sales_operation_attempt_type_unique";--> statement-breakpoint
ALTER TABLE "checkout_attempt" ALTER COLUMN "branch_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "order_communication_event" ALTER COLUMN "order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "order_email_job" ALTER COLUMN "order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "order_payment_session" ALTER COLUMN "order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "order_group_id" text;--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD COLUMN "order_group_id" text;--> statement-breakpoint
ALTER TABLE "discount_redemption" ADD COLUMN "order_group_id" text;--> statement-breakpoint
ALTER TABLE "order_communication_event" ADD COLUMN "order_group_id" text;--> statement-breakpoint
ALTER TABLE "order_email_job" ADD COLUMN "order_group_id" text;--> statement-breakpoint
ALTER TABLE "jubelio_sales_operation" ADD COLUMN "reserved_order_id" text;--> statement-breakpoint
ALTER TABLE "order_payment_session" ADD COLUMN "order_group_id" text;--> statement-breakpoint
ALTER TABLE "order_group" ADD CONSTRAINT "order_group_user_id_client_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."client"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_group" ADD CONSTRAINT "order_group_address_id_address_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."address"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_order_group_user_created_at" ON "order_group" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_order_group_payment_status_expires" ON "order_group" USING btree ("payment_status","expires_at");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_order_group_id_order_group_id_fk" FOREIGN KEY ("order_group_id") REFERENCES "public"."order_group"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD CONSTRAINT "checkout_attempt_order_group_id_order_group_id_fk" FOREIGN KEY ("order_group_id") REFERENCES "public"."order_group"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD CONSTRAINT "checkout_attempt_promoted_group_owner_fk" FOREIGN KEY ("order_group_id","client_id") REFERENCES "public"."order_group"("id","user_id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "discount_redemption" ADD CONSTRAINT "discount_redemption_attempt_group_fk" FOREIGN KEY ("checkout_attempt_id","order_group_id") REFERENCES "public"."checkout_attempt"("id","order_group_id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "discount_redemption" ADD CONSTRAINT "discount_redemption_group_owner_fk" FOREIGN KEY ("order_group_id","client_id") REFERENCES "public"."order_group"("id","user_id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "order_communication_event" ADD CONSTRAINT "order_communication_event_order_group_id_order_group_id_fk" FOREIGN KEY ("order_group_id") REFERENCES "public"."order_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_email_job" ADD CONSTRAINT "order_email_job_order_group_id_order_group_id_fk" FOREIGN KEY ("order_group_id") REFERENCES "public"."order_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_payment_session" ADD CONSTRAINT "order_payment_session_order_group_id_order_group_id_fk" FOREIGN KEY ("order_group_id") REFERENCES "public"."order_group"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_orders_order_group" ON "orders" USING btree ("order_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_order_group_branch_unique" ON "orders" USING btree ("order_group_id","branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "checkout_attempt_order_group_unique" ON "checkout_attempt" USING btree ("order_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discount_redemption_order_group_unique" ON "discount_redemption" USING btree ("order_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "order_communication_event_group_kind_unique" ON "order_communication_event" USING btree ("order_group_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "order_email_job_group_kind_unique" ON "order_email_job" USING btree ("order_group_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "jubelio_sales_operation_attempt_type_legacy_unique" ON "jubelio_sales_operation" USING btree ("checkout_attempt_id","type") WHERE "jubelio_sales_operation"."reserved_order_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "order_payment_session_order_group_unique" ON "order_payment_session" USING btree ("order_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "order_discount_allocation_shipping_unique" ON "order_discount_allocation" USING btree ("redemption_id","order_id") WHERE "order_discount_allocation"."component" = 'offer_shipping';--> statement-breakpoint
CREATE UNIQUE INDEX "jubelio_sales_operation_attempt_type_unique" ON "jubelio_sales_operation" USING btree ("checkout_attempt_id","reserved_order_id","type");--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD CONSTRAINT "checkout_attempt_order_group_identity_unique" UNIQUE("id","order_group_id");--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD CONSTRAINT "checkout_attempt_branch_required_for_v2" CHECK ("checkout_attempt"."lifecycle_version" <> 2 OR "checkout_attempt"."branch_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD CONSTRAINT "checkout_attempt_version_valid" CHECK ("checkout_attempt"."lifecycle_version" IN (2, 3));--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD CONSTRAINT "checkout_attempt_promotion_valid" CHECK ((
    ("checkout_attempt"."state" = 'promoted' AND "checkout_attempt"."payment_state" = 'ready' AND (
      ("checkout_attempt"."lifecycle_version" = 2 AND "checkout_attempt"."order_id" IS NOT NULL AND "checkout_attempt"."order_id" = "checkout_attempt"."reserved_order_id" AND "checkout_attempt"."order_group_id" IS NULL)
      OR
      ("checkout_attempt"."lifecycle_version" = 3 AND "checkout_attempt"."order_group_id" IS NOT NULL AND "checkout_attempt"."order_group_id" = "checkout_attempt"."reserved_order_id" AND "checkout_attempt"."order_id" IS NULL)
    ))
    OR ("checkout_attempt"."state" <> 'promoted' AND "checkout_attempt"."order_id" IS NULL AND "checkout_attempt"."order_group_id" IS NULL)) IS TRUE);--> statement-breakpoint
ALTER TABLE "checkout_attempt" ADD CONSTRAINT "checkout_attempt_snapshot_valid" CHECK ((jsonb_typeof("checkout_attempt"."snapshot") = 'object'
    AND octet_length("checkout_attempt"."snapshot"::text) <= 262144
    AND (
      ("checkout_attempt"."snapshot"->'version' = '1'::jsonb AND jsonb_typeof("checkout_attempt"."snapshot"->'order') = 'object'
        AND jsonb_typeof("checkout_attempt"."snapshot"->'items') = 'array' AND jsonb_array_length("checkout_attempt"."snapshot"->'items') > 0
        AND jsonb_typeof("checkout_attempt"."snapshot"->'cart') = 'array' AND jsonb_array_length("checkout_attempt"."snapshot"->'cart') > 0
        AND jsonb_typeof("checkout_attempt"."snapshot"->'createRequest') = 'object')
      OR
      ("checkout_attempt"."snapshot"->'version' = '2'::jsonb AND jsonb_typeof("checkout_attempt"."snapshot"->'group') = 'object'
        AND jsonb_typeof("checkout_attempt"."snapshot"->'branches') = 'array' AND jsonb_array_length("checkout_attempt"."snapshot"->'branches') > 0)
    )) IS TRUE);--> statement-breakpoint
ALTER TABLE "admin_role_grant" ADD CONSTRAINT "admin_role_grant_module_scope_shape_check" CHECK (((
        "admin_role_grant"."module" in ('products', 'orders', 'notifications', 'branches', 'analytics', 'audit_log')
        and "admin_role_grant"."scope" in ('own_branch', 'all_branches')
      ) or (
        "admin_role_grant"."module" in ('customers', 'homepage', 'pages', 'users', 'roles', 'footer')
        and ("admin_role_grant"."scope" = 'global' or "admin_role_grant"."scope" is null)
      )) or (
        "admin_role_grant"."module" in ('discounts', 'discount_capacity', 'prices')
        and "admin_role_grant"."action" in ('view', 'edit')
        and ("admin_role_grant"."scope" = 'global' or "admin_role_grant"."scope" is null)
      ) or (
        "admin_role_grant"."module" = 'order_exports'
        and "admin_role_grant"."action" = 'view'
        and ("admin_role_grant"."scope" = 'global' or "admin_role_grant"."scope" is null)
      ));--> statement-breakpoint
ALTER TABLE "discount_redemption" ADD CONSTRAINT "discount_redemption_order_group_exclusive" CHECK (not ("discount_redemption"."order_id" is not null and "discount_redemption"."order_group_id" is not null));--> statement-breakpoint
ALTER TABLE "discount_redemption" ADD CONSTRAINT "discount_redemption_owner_required" CHECK ("discount_redemption"."order_id" IS NOT NULL OR "discount_redemption"."order_group_id" IS NOT NULL OR "discount_redemption"."checkout_attempt_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "discount_redemption" ADD CONSTRAINT "discount_redemption_consumed_order_required" CHECK ("discount_redemption"."status" <> 'consumed' OR "discount_redemption"."order_id" IS NOT NULL OR "discount_redemption"."order_group_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "order_communication_event" ADD CONSTRAINT "order_communication_event_owner_exclusive" CHECK (("order_communication_event"."order_id" is not null and "order_communication_event"."order_group_id" is null) or ("order_communication_event"."order_id" is null and "order_communication_event"."order_group_id" is not null));--> statement-breakpoint
ALTER TABLE "order_communication_event" ADD CONSTRAINT "order_communication_event_group_kind_valid" CHECK ("order_communication_event"."order_group_id" is null or "order_communication_event"."kind" = 'payment_failed');--> statement-breakpoint
ALTER TABLE "order_email_job" ADD CONSTRAINT "order_email_job_owner_exclusive" CHECK (("order_email_job"."order_id" is not null and "order_email_job"."order_group_id" is null) or ("order_email_job"."order_id" is null and "order_email_job"."order_group_id" is not null));--> statement-breakpoint
ALTER TABLE "order_payment_session" ADD CONSTRAINT "order_payment_session_owner_exclusive" CHECK (("order_payment_session"."order_id" is not null and "order_payment_session"."order_group_id" is null) or ("order_payment_session"."order_id" is null and "order_payment_session"."order_group_id" is not null));