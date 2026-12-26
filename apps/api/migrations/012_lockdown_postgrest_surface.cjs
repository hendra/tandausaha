/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  // Forward-only hardening after 011.
  // Scope: TandaUsaha app tables only (not every object in public schema).
  // Reason: 011 revoked anon/authenticated on all public tables; that is broader than needed
  // and may affect non-app/extension objects. 012 tightens to an explicit app allowlist.
  // App does not use Supabase PostgREST/Data API for table reads/writes; backend API uses a privileged DB connection.

  const appTables = [
    "users",
    "sessions",
    "email_verification_tokens",
    "password_reset_tokens",
    "workspaces",
    "workspace_memberships",
    "business_profiles",
    "catalog_items",
    "business_reports",
    "customers",
    "workspace_counters",
    "invoices",
    "invoice_lines",
    "invoice_payments",
    "invoice_public_tokens",
    "verification_requests",
    "verification_documents",
    "whatsapp_integrations",
    "whatsapp_conversations",
    "whatsapp_messages",
    "subscriptions",
    "billing_events",
    "audit_logs",
    "webhook_events",
    "business_profile_sources",
    "business_claim_requests",
    "pgmigrations",
  ];

  const tblList = appTables.map((t) => `'${t}'`).join(", ");

  // Drop authenticated policies on app tables (direct Data API access not required).
  pgm.sql(`
    DO $$
    DECLARE pol record;
    BEGIN
      FOR pol IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND 'authenticated' = ANY(roles)
          AND tablename = ANY(ARRAY[${tblList}]::text[])
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
      END LOOP;
    END $$;
  `);

  // Revoke all table/sequence privileges for anon/authenticated on app tables only.
  for (const t of appTables) {
    pgm.sql(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', '${t}');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', '${t}');
        END IF;
      END $$;
    `);
  }
  // Sequences used by app tables (serial/identity names known in this schema).
  const appSequences = ["pgmigrations_id_seq"];
  for (const s of appSequences) {
    pgm.sql(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='${s}' AND c.relkind='S') THEN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon', '${s}');
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM authenticated', '${s}');
          END IF;
        END IF;
      END $$;
    `);
  }

  // Minimal anon read surface (column-limited). RLS policies remain in force.
  pgm.sql(`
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
  `);
};

exports.down = (pgm) => {
  // Irreversible hardening migration. Restore from backup/snapshot if needed.
  pgm.sql(`SELECT 1;`);
};
