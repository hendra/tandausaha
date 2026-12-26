-- TandaUsaha Supabase/Postgres migration bundle (REVIEW / SQL EDITOR ALTERNATIVE)
-- Generated deterministically from node-pg-migrate source migrations (apps/api/migrations/001-012 *.cjs)
-- via: node-pg-migrate up --migrations-dir migrations --migrations-table pgmigrations --dry-run
-- Date generated: 2026-05-26 (local verification)
--
-- SOURCE OF TRUTH: apps/api/migrations/*.cjs + apps/api/src/db/migrate.ts (node-pg-migrate runner).
-- DO NOT apply this file if you already applied the .cjs migrations with the runner (would duplicate work / conflict).
-- DO NOT apply both this file and the runner migrations on the same database.
--
-- Intended for: review, or manual apply on a FRESH/EMPTY Supabase Postgres database via SQL Editor.
-- Assumes Supabase-provided schemas/roles exist (auth schema, auth.uid(), roles: authenticated, anon, service_role).
-- Does NOT create Supabase Auth users, storage buckets, secrets, or import business data.
--
-- Includes 011 (RLS identity mapping + sensitive table hardening) and 012 (PostgREST surface lockdown: no direct
-- anon/authenticated table writes, authenticated no direct table grants, anon column-limited public reads).
-- If DB already applied earlier migrations, do NOT run this full bundle; apply only pending migration(s) via runner after backup/review.
-- After manual SQL apply, you must also record migration tracking rows in pgmigrations (see docs).
--
> Migrating files:
> - 001_init
> - 002_rls
> - 003_supabase_auth
> - 004_perf_indexes
> - 005_profile_verification_enhancements
> - 006_add_threads_social
> - 007_verification_linkedin
> - 008_business_gallery
> - 009_unclaimed_profiles_and_claims
> - 010_verify_featured_profiles
> - 011_harden_rls_identity_and_grants
> - 012_lockdown_postgrest_surface

-- node-pg-migrate tracking table (created automatically by runner; included here for manual SQL apply)
CREATE TABLE IF NOT EXISTS public.pgmigrations (
  id serial PRIMARY KEY,
  name varchar(255) NOT NULL,
  run_on timestamp NOT NULL
);

### MIGRATION 001_init (UP) ###
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE TABLE "users" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "email" text UNIQUE NOT NULL,
  "name" text NOT NULL,
  "password_hash" text NOT NULL,
  "email_verified_at" timestamptz,
  "is_platform_admin" boolean DEFAULT false NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE "sessions" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "users" ON DELETE CASCADE,
  "token_hash" text UNIQUE NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "ip_address" text,
  "user_agent" text
);
CREATE INDEX "sessions_user_id_index" ON "sessions" ("user_id");
CREATE INDEX "sessions_expires_at_index" ON "sessions" ("expires_at");
CREATE TABLE "email_verification_tokens" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "users" ON DELETE CASCADE,
  "token_hash" text UNIQUE NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE "password_reset_tokens" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "users" ON DELETE CASCADE,
  "token_hash" text UNIQUE NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE "workspaces" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "name" text NOT NULL,
  "plan_id" text DEFAULT $pga$free$pga$ NOT NULL,
  "created_by" uuid REFERENCES "users",
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "suspended_at" timestamptz,
  "suspended_reason" text,
  "deleted_at" timestamptz
);
CREATE TABLE "workspace_memberships" (
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users" ON DELETE CASCADE,
  "role" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "workspace_memberships"
  ADD CONSTRAINT "workspace_memberships_pkey" PRIMARY KEY ("workspace_id", "user_id");
ALTER TABLE "workspace_memberships"
  ADD CONSTRAINT "workspace_memberships_role_check" CHECK (role IN ('owner','admin','member'));
CREATE INDEX "workspace_memberships_user_id_index" ON "workspace_memberships" ("user_id");
CREATE TABLE "business_profiles" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid UNIQUE NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "name" text NOT NULL,
  "slug" text UNIQUE NOT NULL,
  "description" text DEFAULT $pga$$pga$ NOT NULL,
  "category" text DEFAULT $pga$$pga$ NOT NULL,
  "location" text DEFAULT $pga$$pga$ NOT NULL,
  "address" text DEFAULT $pga$$pga$ NOT NULL,
  "opening_hours" text DEFAULT $pga$$pga$ NOT NULL,
  "whatsapp" text DEFAULT $pga$$pga$ NOT NULL,
  "phone" text DEFAULT $pga$$pga$ NOT NULL,
  "email" text DEFAULT $pga$$pga$ NOT NULL,
  "website" text DEFAULT $pga$$pga$ NOT NULL,
  "instagram" text DEFAULT $pga$$pga$ NOT NULL,
  "facebook" text DEFAULT $pga$$pga$ NOT NULL,
  "tiktok" text DEFAULT $pga$$pga$ NOT NULL,
  "logo_key" text,
  "logo_url" text,
  "cover_key" text,
  "cover_url" text,
  "is_published" boolean DEFAULT false NOT NULL,
  "verification_badge" text DEFAULT $pga$self_declared$pga$ NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "business_profiles_slug_index" ON "business_profiles" ("slug");
CREATE INDEX "business_profiles_is_published_index" ON "business_profiles" ("is_published");
CREATE INDEX "business_profiles_category_index" ON "business_profiles" ("category");
CREATE TABLE "catalog_items" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text DEFAULT $pga$$pga$ NOT NULL,
  "price_minor" bigint,
  "image_key" text,
  "image_url" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "catalog_items_workspace_id_is_active_index" ON "catalog_items" ("workspace_id", "is_active");
CREATE TABLE "business_reports" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "business_profile_id" uuid NOT NULL REFERENCES "business_profiles" ON DELETE CASCADE,
  "reason" text NOT NULL,
  "reporter_name" text DEFAULT $pga$$pga$ NOT NULL,
  "reporter_email" text DEFAULT $pga$$pga$ NOT NULL,
  "reporter_phone" text DEFAULT $pga$$pga$ NOT NULL,
  "status" text DEFAULT $pga$open$pga$ NOT NULL,
  "admin_note" text DEFAULT $pga$$pga$ NOT NULL,
  "resolved_by" uuid REFERENCES "users",
  "resolved_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "business_reports_status_index" ON "business_reports" ("status");
CREATE TABLE "customers" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "name" text NOT NULL,
  "email" text DEFAULT $pga$$pga$ NOT NULL,
  "phone" text DEFAULT $pga$$pga$ NOT NULL,
  "address" text DEFAULT $pga$$pga$ NOT NULL,
  "notes" text DEFAULT $pga$$pga$ NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "customers_workspace_id_index" ON "customers" ("workspace_id");
CREATE TABLE "workspace_counters" (
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "key" text NOT NULL,
  "value" bigint DEFAULT 0 NOT NULL
);
ALTER TABLE "workspace_counters"
  ADD CONSTRAINT "workspace_counters_pkey" PRIMARY KEY ("workspace_id", "key");
CREATE TABLE "invoices" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "customer_id" uuid REFERENCES "customers" ON DELETE SET NULL,
  "invoice_number" text,
  "sequence_number" bigint,
  "status" text DEFAULT $pga$draft$pga$ NOT NULL,
  "customer_name" text NOT NULL,
  "customer_email" text DEFAULT $pga$$pga$ NOT NULL,
  "customer_address" text DEFAULT $pga$$pga$ NOT NULL,
  "issue_date" date NOT NULL,
  "due_date" date NOT NULL,
  "currency" text DEFAULT $pga$IDR$pga$ NOT NULL,
  "subtotal_minor" bigint DEFAULT 0 NOT NULL,
  "discount_minor" bigint DEFAULT 0 NOT NULL,
  "tax_percent" numeric(5,2) DEFAULT 0 NOT NULL,
  "tax_minor" bigint DEFAULT 0 NOT NULL,
  "total_minor" bigint DEFAULT 0 NOT NULL,
  "amount_paid_minor" bigint DEFAULT 0 NOT NULL,
  "notes" text DEFAULT $pga$$pga$ NOT NULL,
  "issued_at" timestamptz,
  "voided_at" timestamptz,
  "void_reason" text DEFAULT $pga$$pga$ NOT NULL,
  "created_by" uuid REFERENCES "users",
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "invoices_workspace_id_created_at_index" ON "invoices" ("workspace_id", "created_at");
CREATE INDEX "invoices_workspace_id_status_index" ON "invoices" ("workspace_id", "status");
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_workspace_number_unique" UNIQUE ("workspace_id", "invoice_number");
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_status_check" CHECK (status IN ('draft','issued','partially_paid','paid','overdue','void'));
CREATE TABLE "invoice_lines" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "invoice_id" uuid NOT NULL REFERENCES "invoices" ON DELETE CASCADE,
  "position" integer DEFAULT 0 NOT NULL,
  "description" text NOT NULL,
  "quantity" integer NOT NULL,
  "unit_price_minor" bigint NOT NULL,
  "line_total_minor" bigint NOT NULL
);
CREATE INDEX "invoice_lines_invoice_id_index" ON "invoice_lines" ("invoice_id");
CREATE TABLE "invoice_payments" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "invoice_id" uuid NOT NULL REFERENCES "invoices" ON DELETE CASCADE,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "amount_minor" bigint NOT NULL,
  "paid_at" timestamptz NOT NULL,
  "method" text DEFAULT $pga$transfer$pga$ NOT NULL,
  "note" text DEFAULT $pga$$pga$ NOT NULL,
  "recorded_by" uuid REFERENCES "users",
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "invoice_payments_invoice_id_index" ON "invoice_payments" ("invoice_id");
CREATE TABLE "invoice_public_tokens" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "invoice_id" uuid NOT NULL REFERENCES "invoices" ON DELETE CASCADE,
  "token_hash" text UNIQUE NOT NULL,
  "expires_at" timestamptz,
  "revoked_at" timestamptz,
  "created_by" uuid REFERENCES "users",
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "invoice_public_tokens_invoice_id_index" ON "invoice_public_tokens" ("invoice_id");
CREATE TABLE "verification_requests" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "business_profile_id" uuid REFERENCES "business_profiles" ON DELETE SET NULL,
  "status" text DEFAULT $pga$pending$pga$ NOT NULL,
  "business_legal_name" text NOT NULL,
  "business_type" text NOT NULL,
  "contact_name" text NOT NULL,
  "contact_email" text NOT NULL,
  "contact_phone" text NOT NULL,
  "address" text NOT NULL,
  "website_or_social" text DEFAULT $pga$$pga$ NOT NULL,
  "notes" text DEFAULT $pga$$pga$ NOT NULL,
  "declaration_accepted_at" timestamptz NOT NULL,
  "submitted_by" uuid REFERENCES "users",
  "reviewed_by" uuid REFERENCES "users",
  "reviewed_at" timestamptz,
  "review_note" text DEFAULT $pga$$pga$ NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "verification_requests"
  ADD CONSTRAINT "verification_requests_status_check" CHECK (status IN ('draft','pending','approved','rejected','revoked'));
CREATE INDEX "verification_requests_workspace_id_index" ON "verification_requests" ("workspace_id");
CREATE INDEX "verification_requests_status_index" ON "verification_requests" ("status");
CREATE TABLE "verification_documents" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "verification_request_id" uuid NOT NULL REFERENCES "verification_requests" ON DELETE CASCADE,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "file_key" text NOT NULL,
  "file_url" text,
  "original_name" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "uploaded_by" uuid REFERENCES "users",
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "verification_documents_verification_request_id_index" ON "verification_documents" ("verification_request_id");
CREATE TABLE "whatsapp_integrations" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid UNIQUE NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "provider" text DEFAULT $pga$mock$pga$ NOT NULL,
  "status" text DEFAULT $pga$not_configured$pga$ NOT NULL,
  "display_phone_number" text DEFAULT $pga$$pga$ NOT NULL,
  "business_account_name" text DEFAULT $pga$$pga$ NOT NULL,
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_error" text DEFAULT $pga$$pga$ NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE "whatsapp_conversations" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "customer_name" text DEFAULT $pga$$pga$ NOT NULL,
  "customer_phone" text NOT NULL,
  "last_message_at" timestamptz DEFAULT now() NOT NULL,
  "status" text DEFAULT $pga$open$pga$ NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "whatsapp_conversations_workspace_id_last_message_at_index" ON "whatsapp_conversations" ("workspace_id", "last_message_at");
CREATE TABLE "whatsapp_messages" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "conversation_id" uuid NOT NULL REFERENCES "whatsapp_conversations" ON DELETE CASCADE,
  "direction" text NOT NULL,
  "sender_type" text NOT NULL,
  "body" text NOT NULL,
  "provider_message_id" text,
  "status" text DEFAULT $pga$stored$pga$ NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "whatsapp_messages_conversation_id_created_at_index" ON "whatsapp_messages" ("conversation_id", "created_at");
CREATE INDEX "whatsapp_messages_provider_message_id_index" ON "whatsapp_messages" ("provider_message_id");
CREATE TABLE "webhook_events" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "provider" text NOT NULL,
  "event_key" text NOT NULL,
  "workspace_id" uuid REFERENCES "workspaces" ON DELETE SET NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "processed_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "webhook_events"
  ADD CONSTRAINT "webhook_events_provider_key_unique" UNIQUE ("provider", "event_key");
CREATE TABLE "subscriptions" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid UNIQUE NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "plan_id" text DEFAULT $pga$free$pga$ NOT NULL,
  "status" text DEFAULT $pga$active$pga$ NOT NULL,
  "provider" text DEFAULT $pga$mock$pga$ NOT NULL,
  "current_period_end" timestamptz,
  "cancel_at_period_end" boolean DEFAULT false NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE "billing_events" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "workspace_id" uuid REFERENCES "workspaces" ON DELETE SET NULL,
  "provider" text NOT NULL,
  "event_key" text NOT NULL,
  "event_type" text NOT NULL,
  "status" text DEFAULT $pga$processed$pga$ NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "billing_events"
  ADD CONSTRAINT "billing_events_provider_key_unique" UNIQUE ("provider", "event_key");
CREATE TABLE "audit_logs" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "actor_user_id" uuid REFERENCES "users" ON DELETE SET NULL,
  "workspace_id" uuid REFERENCES "workspaces" ON DELETE SET NULL,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "audit_logs_workspace_id_created_at_index" ON "audit_logs" ("workspace_id", "created_at");
CREATE INDEX "audit_logs_entity_type_entity_id_index" ON "audit_logs" ("entity_type", "entity_id");
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('001_init', NOW());


### MIGRATION 002_rls (UP) ###
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'workspaces_service_role_all', 'workspaces');
        END IF;
      END $$;
    ;
ALTER TABLE workspace_memberships ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'workspace_memberships_service_role_all', 'workspace_memberships');
        END IF;
      END $$;
    ;
ALTER TABLE business_profiles ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_profiles_service_role_all', 'business_profiles');
        END IF;
      END $$;
    ;
ALTER TABLE catalog_items ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'catalog_items_service_role_all', 'catalog_items');
        END IF;
      END $$;
    ;
ALTER TABLE business_reports ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_reports_service_role_all', 'business_reports');
        END IF;
      END $$;
    ;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'customers_service_role_all', 'customers');
        END IF;
      END $$;
    ;
ALTER TABLE workspace_counters ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'workspace_counters_service_role_all', 'workspace_counters');
        END IF;
      END $$;
    ;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoices_service_role_all', 'invoices');
        END IF;
      END $$;
    ;
ALTER TABLE invoice_lines ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoice_lines_service_role_all', 'invoice_lines');
        END IF;
      END $$;
    ;
ALTER TABLE invoice_payments ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoice_payments_service_role_all', 'invoice_payments');
        END IF;
      END $$;
    ;
ALTER TABLE invoice_public_tokens ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoice_public_tokens_service_role_all', 'invoice_public_tokens');
        END IF;
      END $$;
    ;
ALTER TABLE verification_requests ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'verification_requests_service_role_all', 'verification_requests');
        END IF;
      END $$;
    ;
ALTER TABLE verification_documents ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'verification_documents_service_role_all', 'verification_documents');
        END IF;
      END $$;
    ;
ALTER TABLE whatsapp_integrations ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'whatsapp_integrations_service_role_all', 'whatsapp_integrations');
        END IF;
      END $$;
    ;
ALTER TABLE whatsapp_conversations ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'whatsapp_conversations_service_role_all', 'whatsapp_conversations');
        END IF;
      END $$;
    ;
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'whatsapp_messages_service_role_all', 'whatsapp_messages');
        END IF;
      END $$;
    ;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'subscriptions_service_role_all', 'subscriptions');
        END IF;
      END $$;
    ;
ALTER TABLE billing_events ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'billing_events_service_role_all', 'billing_events');
        END IF;
      END $$;
    ;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'audit_logs_service_role_all', 'audit_logs');
        END IF;
      END $$;
    ;

    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        -- workspaces: member can read
        CREATE POLICY workspaces_member_select ON workspaces FOR SELECT TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = workspaces.id AND wm.user_id = auth.uid()));

        -- workspace_memberships: member can read own workspace memberships
        CREATE POLICY wm_member_select ON workspace_memberships FOR SELECT TO authenticated
          USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM workspace_memberships wm2 WHERE wm2.workspace_id = workspace_memberships.workspace_id AND wm2.user_id = auth.uid()));

        -- generic workspace_id tables
        CREATE POLICY business_profiles_member_all ON business_profiles FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = business_profiles.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = business_profiles.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY catalog_items_member_all ON catalog_items FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = catalog_items.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = catalog_items.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY customers_member_all ON customers FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = customers.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = customers.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY invoices_member_all ON invoices FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = invoices.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = invoices.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY invoice_payments_member_all ON invoice_payments FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = invoice_payments.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = invoice_payments.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY verification_requests_member_all ON verification_requests FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = verification_requests.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = verification_requests.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY verification_documents_member_all ON verification_documents FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = verification_documents.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = verification_documents.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY whatsapp_integrations_member_all ON whatsapp_integrations FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = whatsapp_integrations.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = whatsapp_integrations.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY whatsapp_conversations_member_all ON whatsapp_conversations FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = whatsapp_conversations.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = whatsapp_conversations.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY whatsapp_messages_member_all ON whatsapp_messages FOR ALL TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = whatsapp_messages.workspace_id AND wm.user_id = auth.uid()))
          WITH CHECK (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = whatsapp_messages.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY subscriptions_member_select ON subscriptions FOR SELECT TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = subscriptions.workspace_id AND wm.user_id = auth.uid()));

        CREATE POLICY audit_logs_member_select ON audit_logs FOR SELECT TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = audit_logs.workspace_id AND wm.user_id = auth.uid()));

        -- Public can read published business profiles/catalog via anon role
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE POLICY business_profiles_public_read ON business_profiles FOR SELECT TO anon USING (is_published = true);
        CREATE POLICY catalog_items_public_read ON catalog_items FOR SELECT TO anon
          USING (is_active = true AND EXISTS (SELECT 1 FROM business_profiles bp WHERE bp.workspace_id = catalog_items.workspace_id AND bp.is_published = true));
      END IF;
    END $$;
  ;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('002_rls', NOW());


### MIGRATION 003_supabase_auth (UP) ###
ALTER TABLE "users"
  ADD "supabase_user_id" uuid UNIQUE;
CREATE INDEX "users_supabase_user_id_index" ON "users" ("supabase_user_id");
ALTER TABLE "users"
  ALTER "password_hash" DROP NOT NULL;
ALTER TABLE "users"
  ADD "auth_provider" text DEFAULT $pga$local$pga$ NOT NULL;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('003_supabase_auth', NOW());


### MIGRATION 004_perf_indexes (UP) ###
CREATE INDEX "idx_business_profiles_published_updated" ON "business_profiles" ("updated_at" DESC) WHERE is_published = true;
CREATE INDEX "idx_verification_requests_ws_created" ON "verification_requests" ("workspace_id", "created_at" DESC);
CREATE INDEX "idx_whatsapp_messages_outbound_ws_created" ON "whatsapp_messages" ("workspace_id", "created_at" DESC) WHERE direction = 'outbound';
CREATE INDEX "idx_catalog_items_ws_order" ON "catalog_items" ("workspace_id", "sort_order", "created_at" DESC);
CREATE INDEX "idx_customers_ws_created" ON "customers" ("workspace_id", "created_at" DESC);
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('004_perf_indexes', NOW());


### MIGRATION 005_profile_verification_enhancements (UP) ###
ALTER TABLE "business_profiles"
  ADD "tagline" text DEFAULT $pga$$pga$ NOT NULL,
  ADD "province" text DEFAULT $pga$$pga$ NOT NULL,
  ADD "regency" text DEFAULT $pga$$pga$ NOT NULL,
  ADD "district" text DEFAULT $pga$$pga$ NOT NULL,
  ADD "village" text DEFAULT $pga$$pga$ NOT NULL,
  ADD "google_maps_url" text DEFAULT $pga$$pga$ NOT NULL,
  ADD "opening_hours_schedule" jsonb,
  ADD "linkedin" text DEFAULT $pga$$pga$ NOT NULL;
ALTER TABLE "verification_requests"
  ADD "nib" text DEFAULT $pga$$pga$ NOT NULL;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('005_profile_verification_enhancements', NOW());


### MIGRATION 006_add_threads_social (UP) ###
ALTER TABLE "business_profiles"
  ADD "threads" text DEFAULT $pga$$pga$ NOT NULL;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('006_add_threads_social', NOW());


### MIGRATION 007_verification_linkedin (UP) ###
ALTER TABLE "verification_requests"
  ADD "linkedin" text DEFAULT $pga$$pga$ NOT NULL;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('007_verification_linkedin', NOW());


### MIGRATION 008_business_gallery (UP) ###
ALTER TABLE "business_profiles"
  ADD "gallery_images" jsonb DEFAULT $pga$[]$pga$ NOT NULL;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('008_business_gallery', NOW());


### MIGRATION 009_unclaimed_profiles_and_claims (UP) ###
ALTER TABLE "workspaces"
  ADD "is_system" boolean DEFAULT false NOT NULL,
  ADD "system_kind" text;
ALTER TABLE "business_profiles"
  ADD "claim_status" text DEFAULT $pga$claimed$pga$ NOT NULL,
  ADD "source_kind" text DEFAULT $pga$self_registered$pga$ NOT NULL,
  ADD "claimed_at" timestamptz,
  ADD "claimed_by_user_id" uuid REFERENCES "users" ON DELETE SET NULL,
  ADD "directory_hidden_at" timestamptz,
  ADD "directory_hidden_reason" text DEFAULT $pga$$pga$ NOT NULL,
  ADD "import_batch_id" text,
  ADD "last_imported_at" timestamptz;
ALTER TABLE "business_profiles"
  ADD CONSTRAINT "business_profiles_claim_status_check" CHECK (claim_status IN ('unclaimed','claimed','suspended'));
ALTER TABLE "business_profiles"
  ADD CONSTRAINT "business_profiles_source_kind_check" CHECK (source_kind IN ('self_registered','imported_public'));
CREATE INDEX "business_profiles_claim_status_index" ON "business_profiles" ("claim_status");
CREATE INDEX "business_profiles_source_kind_index" ON "business_profiles" ("source_kind");
CREATE INDEX "business_profiles_directory_hidden_at_index" ON "business_profiles" ("directory_hidden_at");
CREATE TABLE "business_profile_sources" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "business_profile_id" uuid NOT NULL REFERENCES "business_profiles" ON DELETE CASCADE,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "field_name" text NOT NULL,
  "source_url" text NOT NULL,
  "source_label" text DEFAULT $pga$$pga$ NOT NULL,
  "source_checked_at" timestamptz,
  "is_editorial_summary" boolean DEFAULT false NOT NULL,
  "note" text DEFAULT $pga$$pga$ NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "business_profile_sources_business_profile_id_index" ON "business_profile_sources" ("business_profile_id");
CREATE INDEX "business_profile_sources_workspace_id_index" ON "business_profile_sources" ("workspace_id");
CREATE TABLE "business_claim_requests" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  "business_profile_id" uuid NOT NULL REFERENCES "business_profiles" ON DELETE CASCADE,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ON DELETE CASCADE,
  "requester_user_id" uuid NOT NULL REFERENCES "users" ON DELETE CASCADE,
  "status" text DEFAULT $pga$pending$pga$ NOT NULL,
  "requester_name" text NOT NULL,
  "requester_role" text DEFAULT $pga$$pga$ NOT NULL,
  "requester_email" text DEFAULT $pga$$pga$ NOT NULL,
  "requester_phone" text DEFAULT $pga$$pga$ NOT NULL,
  "proof_method" text DEFAULT $pga$manual_review$pga$ NOT NULL,
  "proof_note" text DEFAULT $pga$$pga$ NOT NULL,
  "website_admin_proof" text DEFAULT $pga$$pga$ NOT NULL,
  "review_note" text DEFAULT $pga$$pga$ NOT NULL,
  "reviewed_by" uuid REFERENCES "users",
  "reviewed_at" timestamptz,
  "approved_membership_role" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "business_claim_requests"
  ADD CONSTRAINT "business_claim_requests_status_check" CHECK (status IN ('pending','approved','rejected','cancelled'));
CREATE INDEX "business_claim_requests_business_profile_id_index" ON "business_claim_requests" ("business_profile_id");
CREATE INDEX "business_claim_requests_workspace_id_index" ON "business_claim_requests" ("workspace_id");
CREATE INDEX "business_claim_requests_requester_user_id_index" ON "business_claim_requests" ("requester_user_id");
CREATE INDEX "business_claim_requests_status_index" ON "business_claim_requests" ("status");
CREATE UNIQUE INDEX "business_claim_requests_one_pending_per_profile" ON "business_claim_requests" ("business_profile_id", "status") WHERE status = 'pending';
CREATE UNIQUE INDEX "business_claim_requests_one_pending_per_user_profile" ON "business_claim_requests" ("requester_user_id", "business_profile_id", "status") WHERE status = 'pending';
ALTER TABLE "business_reports"
  ADD "report_type" text DEFAULT $pga$inaccuracy$pga$ NOT NULL,
  ADD "requested_change" text DEFAULT $pga$$pga$ NOT NULL;
ALTER TABLE "business_reports"
  ADD CONSTRAINT "business_reports_report_type_check" CHECK (report_type IN ('inaccuracy','correction','removal','other'));
ALTER TABLE business_profile_sources ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_profile_sources_service_role_all', 'business_profile_sources');
        END IF;
      END $$;
    ;
ALTER TABLE business_claim_requests ENABLE ROW LEVEL SECURITY;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_claim_requests_service_role_all', 'business_claim_requests');
        END IF;
      END $$;
    ;

    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE POLICY business_profile_sources_member_select ON business_profile_sources FOR SELECT TO authenticated
          USING (EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = business_profile_sources.workspace_id AND wm.user_id = auth.uid()));
        CREATE POLICY business_claim_requests_member_select ON business_claim_requests FOR SELECT TO authenticated
          USING (requester_user_id = auth.uid() OR EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.workspace_id = business_claim_requests.workspace_id AND wm.user_id = auth.uid()));
        CREATE POLICY business_claim_requests_requester_insert ON business_claim_requests FOR INSERT TO authenticated
          WITH CHECK (requester_user_id = auth.uid());
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        -- no anon access to claim requests or source records
        NULL;
      END IF;
    END $$;
  ;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('009_unclaimed_profiles_and_claims', NOW());


### MIGRATION 010_verify_featured_profiles (UP) ###

    UPDATE business_profiles
    SET verification_badge = 'documents_reviewed',
        updated_at = now()
    WHERE slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac');
  ;

    UPDATE verification_requests vr
    SET status = 'approved',
        reviewed_at = COALESCE(vr.reviewed_at, now()),
        review_note = CASE
          WHEN vr.review_note = '' THEN 'Disetujui melalui migrasi profil terverifikasi'
          ELSE vr.review_note
        END,
        updated_at = now()
    FROM business_profiles bp
    WHERE vr.workspace_id = bp.workspace_id
      AND bp.slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac')
      AND vr.status = 'pending';
  ;

    INSERT INTO verification_requests (
      workspace_id,
      business_profile_id,
      status,
      business_legal_name,
      business_type,
      contact_name,
      contact_email,
      contact_phone,
      address,
      website_or_social,
      notes,
      declaration_accepted_at,
      reviewed_at,
      review_note
    )
    SELECT
      bp.workspace_id,
      bp.id,
      'approved',
      bp.name,
      COALESCE(NULLIF(bp.category, ''), 'UMKM'),
      bp.name,
      bp.email,
      bp.phone,
      bp.address,
      bp.website,
      '',
      now(),
      now(),
      'Disetujui melalui migrasi profil terverifikasi'
    FROM business_profiles bp
    WHERE bp.slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac')
      AND NOT EXISTS (
        SELECT 1
        FROM verification_requests vr
        WHERE vr.workspace_id = bp.workspace_id
          AND vr.status = 'approved'
      );
  ;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('010_verify_featured_profiles', NOW());


### MIGRATION 011_harden_rls_identity_and_grants (UP) ###

    CREATE OR REPLACE FUNCTION public.current_app_user_id()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
      SELECT u.id
      FROM public.users u
      WHERE u.supabase_user_id = auth.uid()
      LIMIT 1
    $$;
  ;

    CREATE OR REPLACE FUNCTION public.is_platform_admin()
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
      SELECT EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.supabase_user_id = auth.uid()
          AND u.is_platform_admin = true
      )
    $$;
  ;

    CREATE OR REPLACE FUNCTION public.is_workspace_member(p_workspace_id uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
      SELECT EXISTS (
        SELECT 1
        FROM public.workspace_memberships wm
        JOIN public.users u ON u.id = wm.user_id
        WHERE wm.workspace_id = p_workspace_id
          AND u.supabase_user_id = auth.uid()
      )
    $$;
  ;

    CREATE OR REPLACE FUNCTION public.has_workspace_role(p_workspace_id uuid, p_roles text[])
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
      SELECT EXISTS (
        SELECT 1
        FROM public.workspace_memberships wm
        JOIN public.users u ON u.id = wm.user_id
        WHERE wm.workspace_id = p_workspace_id
          AND u.supabase_user_id = auth.uid()
          AND wm.role = ANY (p_roles)
      )
    $$;
  ;

    CREATE OR REPLACE FUNCTION public.is_workspace_public(p_workspace_id uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
      SELECT EXISTS (
        SELECT 1
        FROM public.workspaces w
        WHERE w.id = p_workspace_id
          AND w.deleted_at IS NULL
          AND w.suspended_at IS NULL
      )
    $$;
  ;

    REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.is_workspace_member(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.has_workspace_role(uuid, text[]) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.is_workspace_public(uuid) FROM PUBLIC;
  ;

    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_workspace_member(uuid) TO authenticated';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.has_workspace_role(uuid, text[]) TO authenticated';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_workspace_public(uuid) TO authenticated';
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_workspace_public(uuid) TO anon';
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO service_role';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO service_role';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_workspace_member(uuid) TO service_role';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.has_workspace_role(uuid, text[]) TO service_role';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_workspace_public(uuid) TO service_role';
      END IF;
    END $$;
  ;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_service_role_all ON users;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'users_service_role_all', 'users');
        END IF;
      END $$;
    ;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sessions_service_role_all ON sessions;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'sessions_service_role_all', 'sessions');
        END IF;
      END $$;
    ;
ALTER TABLE email_verification_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS email_verification_tokens_service_role_all ON email_verification_tokens;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'email_verification_tokens_service_role_all', 'email_verification_tokens');
        END IF;
      END $$;
    ;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS password_reset_tokens_service_role_all ON password_reset_tokens;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'password_reset_tokens_service_role_all', 'password_reset_tokens');
        END IF;
      END $$;
    ;
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS webhook_events_service_role_all ON webhook_events;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'webhook_events_service_role_all', 'webhook_events');
        END IF;
      END $$;
    ;

    DO $$
    DECLARE t text;
    DECLARE app_tables text[] := ARRAY[
      'users','sessions','email_verification_tokens','password_reset_tokens',
      'workspaces','workspace_memberships','business_profiles','catalog_items','business_reports',
      'customers','workspace_counters','invoices','invoice_lines','invoice_payments','invoice_public_tokens',
      'verification_requests','verification_documents','whatsapp_integrations','whatsapp_conversations','whatsapp_messages',
      'subscriptions','billing_events','audit_logs','webhook_events','business_profile_sources','business_claim_requests','pgmigrations'
    ];
    BEGIN
      FOREACH t IN ARRAY app_tables LOOP
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=t) THEN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
          END IF;
        END IF;
      END LOOP;

      IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='pgmigrations_id_seq' AND c.relkind='S') THEN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE 'REVOKE ALL ON SEQUENCE public.pgmigrations_id_seq FROM anon';
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE 'REVOKE ALL ON SEQUENCE public.pgmigrations_id_seq FROM authenticated';
        END IF;
      END IF;

      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA public TO anon';
        -- Public profile columns only (no internal IDs/keys/moderation/import metadata).
        EXECUTE $g$GRANT SELECT (
          name, slug, tagline, description, category, location,
          province, regency, district, village, google_maps_url,
          address, opening_hours, opening_hours_schedule,
          whatsapp, phone, email, website, instagram, facebook, tiktok, linkedin, threads,
          logo_url, cover_url, gallery_images,
          is_published, verification_badge,
          claim_status, source_kind, claimed_at, last_imported_at,
          created_at, updated_at
        ) ON TABLE public.business_profiles TO anon$g$;
        -- Public catalog columns only.
        EXECUTE $g$GRANT SELECT (
          id, name, description, price_minor, image_url, is_active, sort_order, created_at, updated_at
        ) ON TABLE public.catalog_items TO anon$g$;
      END IF;

      -- Authenticated: no direct PostgREST/Data API table access. Backend API (privileged DB connection)
      -- enforces authZ, validation, rate limits, and audit logging.
      -- (RLS policies remain as defense-in-depth if grants are intentionally opened later.)
    END $$;
  ;
DROP POLICY IF EXISTS workspaces_member_select ON workspaces;
DROP POLICY IF EXISTS workspaces_service_role_all ON workspaces;
DROP POLICY IF EXISTS wm_member_select ON workspace_memberships;
DROP POLICY IF EXISTS workspace_memberships_service_role_all ON workspace_memberships;
DROP POLICY IF EXISTS business_profiles_member_all ON business_profiles;
DROP POLICY IF EXISTS business_profiles_public_read ON business_profiles;
DROP POLICY IF EXISTS business_profiles_service_role_all ON business_profiles;
DROP POLICY IF EXISTS catalog_items_member_all ON catalog_items;
DROP POLICY IF EXISTS catalog_items_public_read ON catalog_items;
DROP POLICY IF EXISTS catalog_items_service_role_all ON catalog_items;
DROP POLICY IF EXISTS customers_member_all ON customers;
DROP POLICY IF EXISTS customers_service_role_all ON customers;
DROP POLICY IF EXISTS invoices_member_all ON invoices;
DROP POLICY IF EXISTS invoices_service_role_all ON invoices;
DROP POLICY IF EXISTS invoice_payments_member_all ON invoice_payments;
DROP POLICY IF EXISTS invoice_payments_service_role_all ON invoice_payments;
DROP POLICY IF EXISTS verification_requests_member_all ON verification_requests;
DROP POLICY IF EXISTS verification_requests_service_role_all ON verification_requests;
DROP POLICY IF EXISTS verification_documents_member_all ON verification_documents;
DROP POLICY IF EXISTS verification_documents_service_role_all ON verification_documents;
DROP POLICY IF EXISTS whatsapp_integrations_member_all ON whatsapp_integrations;
DROP POLICY IF EXISTS whatsapp_integrations_service_role_all ON whatsapp_integrations;
DROP POLICY IF EXISTS whatsapp_conversations_member_all ON whatsapp_conversations;
DROP POLICY IF EXISTS whatsapp_conversations_service_role_all ON whatsapp_conversations;
DROP POLICY IF EXISTS whatsapp_messages_member_all ON whatsapp_messages;
DROP POLICY IF EXISTS whatsapp_messages_service_role_all ON whatsapp_messages;
DROP POLICY IF EXISTS subscriptions_member_select ON subscriptions;
DROP POLICY IF EXISTS subscriptions_service_role_all ON subscriptions;
DROP POLICY IF EXISTS audit_logs_member_select ON audit_logs;
DROP POLICY IF EXISTS audit_logs_service_role_all ON audit_logs;
DROP POLICY IF EXISTS business_reports_service_role_all ON business_reports;
DROP POLICY IF EXISTS workspace_counters_service_role_all ON workspace_counters;
DROP POLICY IF EXISTS invoice_lines_service_role_all ON invoice_lines;
DROP POLICY IF EXISTS invoice_public_tokens_service_role_all ON invoice_public_tokens;
DROP POLICY IF EXISTS billing_events_service_role_all ON billing_events;
DROP POLICY IF EXISTS business_profile_sources_member_select ON business_profile_sources;
DROP POLICY IF EXISTS business_profile_sources_service_role_all ON business_profile_sources;
DROP POLICY IF EXISTS business_claim_requests_member_select ON business_claim_requests;
DROP POLICY IF EXISTS business_claim_requests_requester_insert ON business_claim_requests;
DROP POLICY IF EXISTS business_claim_requests_service_role_all ON business_claim_requests;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'workspaces_service_role_all', 'workspaces');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'workspace_memberships_service_role_all', 'workspace_memberships');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_profiles_service_role_all', 'business_profiles');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'catalog_items_service_role_all', 'catalog_items');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_reports_service_role_all', 'business_reports');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'customers_service_role_all', 'customers');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'workspace_counters_service_role_all', 'workspace_counters');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoices_service_role_all', 'invoices');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoice_lines_service_role_all', 'invoice_lines');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoice_payments_service_role_all', 'invoice_payments');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'invoice_public_tokens_service_role_all', 'invoice_public_tokens');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'verification_requests_service_role_all', 'verification_requests');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'verification_documents_service_role_all', 'verification_documents');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'whatsapp_integrations_service_role_all', 'whatsapp_integrations');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'whatsapp_conversations_service_role_all', 'whatsapp_conversations');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'whatsapp_messages_service_role_all', 'whatsapp_messages');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'subscriptions_service_role_all', 'subscriptions');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'billing_events_service_role_all', 'billing_events');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'audit_logs_service_role_all', 'audit_logs');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_profile_sources_service_role_all', 'business_profile_sources');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'business_claim_requests_service_role_all', 'business_claim_requests');
        END IF;
      END $$;
    ;

    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RETURN;
      END IF;

      -- Workspace: member can read own workspace row.
      EXECUTE $pol$
        CREATE POLICY workspaces_member_select ON workspaces
        FOR SELECT TO authenticated
        USING (public.is_workspace_member(id))
      $pol$;

      -- Memberships: visible to members of the same workspace (no self-recursion; helper is SECURITY DEFINER).
      EXECUTE $pol$
        CREATE POLICY workspace_memberships_member_select ON workspace_memberships
        FOR SELECT TO authenticated
        USING (public.is_workspace_member(workspace_id))
      $pol$;

      -- Business profiles: workspace members full access; public read is separate anon policy.
      EXECUTE $pol$
        CREATE POLICY business_profiles_member_all ON business_profiles
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- Catalog items: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY catalog_items_member_all ON catalog_items
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- Customers: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY customers_member_all ON customers
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- Invoices: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY invoices_member_all ON invoices
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- Invoice payments: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY invoice_payments_member_all ON invoice_payments
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- Verification requests: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY verification_requests_member_all ON verification_requests
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- Verification documents: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY verification_documents_member_all ON verification_documents
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- WhatsApp integrations: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY whatsapp_integrations_member_all ON whatsapp_integrations
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- WhatsApp conversations: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY whatsapp_conversations_member_all ON whatsapp_conversations
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- WhatsApp messages: workspace members full access.
      EXECUTE $pol$
        CREATE POLICY whatsapp_messages_member_all ON whatsapp_messages
        FOR ALL TO authenticated
        USING (public.is_workspace_member(workspace_id))
        WITH CHECK (public.is_workspace_member(workspace_id))
      $pol$;

      -- Subscriptions: workspace members read.
      EXECUTE $pol$
        CREATE POLICY subscriptions_member_select ON subscriptions
        FOR SELECT TO authenticated
        USING (public.is_workspace_member(workspace_id))
      $pol$;

      -- Audit logs: workspace members read.
      EXECUTE $pol$
        CREATE POLICY audit_logs_member_select ON audit_logs
        FOR SELECT TO authenticated
        USING (public.is_workspace_member(workspace_id))
      $pol$;

      -- Business profile sources: workspace members read.
      EXECUTE $pol$
        CREATE POLICY business_profile_sources_member_select ON business_profile_sources
        FOR SELECT TO authenticated
        USING (public.is_workspace_member(workspace_id))
      $pol$;

      -- Claim requests: requester can read own claims only.
      -- Platform admin review happens via backend privileged connection.
      EXECUTE $pol$
        CREATE POLICY business_claim_requests_select ON business_claim_requests
        FOR SELECT TO authenticated
        USING (
          requester_user_id = public.current_app_user_id()
        )
      $pol$;

      -- Claim requests: authenticated user can submit only as themselves.
      EXECUTE $pol$
        CREATE POLICY business_claim_requests_insert ON business_claim_requests
        FOR INSERT TO authenticated
        WITH CHECK (
          requester_user_id = public.current_app_user_id()
          AND public.current_app_user_id() IS NOT NULL
        )
      $pol$;
    END $$;
  ;

    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        RETURN;
      END IF;

      -- Public business profiles: only published, visible, non-suspended, workspace active.
      EXECUTE $pol$
        CREATE POLICY business_profiles_public_read ON business_profiles
        FOR SELECT TO anon
        USING (
          is_published = true
          AND directory_hidden_at IS NULL
          AND claim_status IN ('unclaimed', 'claimed')
          AND public.is_workspace_public(workspace_id)
        )
      $pol$;

      -- Public catalog items: active items for publicly visible business profiles.
      EXECUTE $pol$
        CREATE POLICY catalog_items_public_read ON catalog_items
        FOR SELECT TO anon
        USING (
          is_active = true
          AND public.is_workspace_public(workspace_id)
          AND EXISTS (
            SELECT 1
            FROM public.business_profiles bp
            WHERE bp.workspace_id = catalog_items.workspace_id
              AND bp.is_published = true
              AND bp.directory_hidden_at IS NULL
              AND bp.claim_status IN ('unclaimed', 'claimed')
          )
        )
      $pol$;
    END $$;
  ;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('011_harden_rls_identity_and_grants', NOW());


### MIGRATION 012_lockdown_postgrest_surface (UP) ###

    DO $$
    DECLARE pol record;
    BEGIN
      FOR pol IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND 'authenticated' = ANY(roles)
          AND tablename = ANY(ARRAY['users', 'sessions', 'email_verification_tokens', 'password_reset_tokens', 'workspaces', 'workspace_memberships', 'business_profiles', 'catalog_items', 'business_reports', 'customers', 'workspace_counters', 'invoices', 'invoice_lines', 'invoice_payments', 'invoice_public_tokens', 'verification_requests', 'verification_documents', 'whatsapp_integrations', 'whatsapp_conversations', 'whatsapp_messages', 'subscriptions', 'billing_events', 'audit_logs', 'webhook_events', 'business_profile_sources', 'business_claim_requests', 'pgmigrations']::text[])
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
      END LOOP;
    END $$;
  ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'users');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'users');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'sessions');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'sessions');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'email_verification_tokens');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'email_verification_tokens');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'password_reset_tokens');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'password_reset_tokens');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'workspaces');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'workspaces');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'workspace_memberships');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'workspace_memberships');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'business_profiles');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'business_profiles');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'catalog_items');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'catalog_items');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'business_reports');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'business_reports');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'customers');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'customers');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'workspace_counters');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'workspace_counters');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'invoices');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'invoices');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'invoice_lines');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'invoice_lines');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'invoice_payments');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'invoice_payments');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'invoice_public_tokens');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'invoice_public_tokens');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'verification_requests');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'verification_requests');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'verification_documents');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'verification_documents');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'whatsapp_integrations');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'whatsapp_integrations');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'whatsapp_conversations');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'whatsapp_conversations');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'whatsapp_messages');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'whatsapp_messages');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'subscriptions');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'subscriptions');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'billing_events');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'billing_events');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'audit_logs');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'audit_logs');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'webhook_events');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'webhook_events');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'business_profile_sources');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'business_profile_sources');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'business_claim_requests');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'business_claim_requests');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', 'pgmigrations');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', 'pgmigrations');
        END IF;
      END $$;
    ;

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='pgmigrations_id_seq' AND c.relkind='S') THEN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon', 'pgmigrations_id_seq');
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM authenticated', 'pgmigrations_id_seq');
          END IF;
        END IF;
      END $$;
    ;

    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA public TO anon';
        EXECUTE $g$GRANT SELECT (
          name, slug, tagline, description, category, location,
          province, regency, district, village, google_maps_url,
          address, opening_hours, opening_hours_schedule,
          whatsapp, phone, email, website, instagram, facebook, tiktok, linkedin, threads,
          logo_url, cover_url, gallery_images,
          is_published, verification_badge,
          claim_status, source_kind, claimed_at, last_imported_at,
          created_at, updated_at
        ) ON TABLE public.business_profiles TO anon$g$;
        EXECUTE $g$GRANT SELECT (
          id, name, description, price_minor, image_url, is_active, sort_order, created_at, updated_at
        ) ON TABLE public.catalog_items TO anon$g$;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA public TO authenticated';
      END IF;
    END $$;
  ;
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('012_lockdown_postgrest_surface', NOW());


Migrations complete!
