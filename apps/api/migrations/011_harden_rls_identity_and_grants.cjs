/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  // ---------------------------------------------------------------------------
  // 1) Identity mapping helpers (Supabase auth.uid() -> local users.id)
  //    - SECURITY DEFINER so policy evaluation can map identity without opening
  //      the users table to anon/authenticated.
  //    - Fixed search_path prevents object-shadowing attacks.
  //    - STABLE: same result within a statement.
  // ---------------------------------------------------------------------------
  pgm.sql(`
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
  `);

  pgm.sql(`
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
  `);

  pgm.sql(`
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
  `);

  pgm.sql(`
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
  `);

  pgm.sql(`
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
  `);

  // Lock down function privileges: no PUBLIC/anon/authenticated broad execute by default,
  // then grant minimum required for policy evaluation.
  pgm.sql(`
    REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.is_workspace_member(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.has_workspace_role(uuid, text[]) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.is_workspace_public(uuid) FROM PUBLIC;
  `);
  pgm.sql(`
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
  `);
  // ---------------------------------------------------------------------------
  // 2) Enable RLS + default deny on sensitive tables not covered before.
  //    No permissive policies for anon/authenticated; service_role only.
  // ---------------------------------------------------------------------------
  const sensitiveTables = [
    "users",
    "sessions",
    "email_verification_tokens",
    "password_reset_tokens",
    "webhook_events",
  ];
  for (const t of sensitiveTables) {
    pgm.sql(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`);
    pgm.sql(`DROP POLICY IF EXISTS ${t}_service_role_all ON ${t};`);
    pgm.sql(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', '${t}_service_role_all', '${t}');
        END IF;
      END $$;
    `);
  }

  // Table privileges: default deny for anon/authenticated, then grant minimum needed.
  // RLS still enforces row-level access; privileges are an additional required layer.
  // IMPORTANT: no direct PostgREST/Data API writes for anon/authenticated (app uses backend API).
  // Public reads are column-limited to avoid leaking internal/moderation identifiers.
  // Scope limited to known app tables (see also 012 for forward-only tightening on existing DBs).
  pgm.sql(`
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
  `);

  // ---------------------------------------------------------------------------
  // 3) Replace policies with identity-mapped, least-privilege versions.
  //    Drop old policies (names from 002/009) then recreate.
  // ---------------------------------------------------------------------------
  const dropPolicies = [
    ["workspaces", "workspaces_member_select"],
    ["workspaces", "workspaces_service_role_all"],
    ["workspace_memberships", "wm_member_select"],
    ["workspace_memberships", "workspace_memberships_service_role_all"],
    ["business_profiles", "business_profiles_member_all"],
    ["business_profiles", "business_profiles_public_read"],
    ["business_profiles", "business_profiles_service_role_all"],
    ["catalog_items", "catalog_items_member_all"],
    ["catalog_items", "catalog_items_public_read"],
    ["catalog_items", "catalog_items_service_role_all"],
    ["customers", "customers_member_all"],
    ["customers", "customers_service_role_all"],
    ["invoices", "invoices_member_all"],
    ["invoices", "invoices_service_role_all"],
    ["invoice_payments", "invoice_payments_member_all"],
    ["invoice_payments", "invoice_payments_service_role_all"],
    ["verification_requests", "verification_requests_member_all"],
    ["verification_requests", "verification_requests_service_role_all"],
    ["verification_documents", "verification_documents_member_all"],
    ["verification_documents", "verification_documents_service_role_all"],
    ["whatsapp_integrations", "whatsapp_integrations_member_all"],
    ["whatsapp_integrations", "whatsapp_integrations_service_role_all"],
    ["whatsapp_conversations", "whatsapp_conversations_member_all"],
    ["whatsapp_conversations", "whatsapp_conversations_service_role_all"],
    ["whatsapp_messages", "whatsapp_messages_member_all"],
    ["whatsapp_messages", "whatsapp_messages_service_role_all"],
    ["subscriptions", "subscriptions_member_select"],
    ["subscriptions", "subscriptions_service_role_all"],
    ["audit_logs", "audit_logs_member_select"],
    ["audit_logs", "audit_logs_service_role_all"],
    ["business_reports", "business_reports_service_role_all"],
    ["workspace_counters", "workspace_counters_service_role_all"],
    ["invoice_lines", "invoice_lines_service_role_all"],
    ["invoice_public_tokens", "invoice_public_tokens_service_role_all"],
    ["billing_events", "billing_events_service_role_all"],
    ["business_profile_sources", "business_profile_sources_member_select"],
    ["business_profile_sources", "business_profile_sources_service_role_all"],
    ["business_claim_requests", "business_claim_requests_member_select"],
    ["business_claim_requests", "business_claim_requests_requester_insert"],
    ["business_claim_requests", "business_claim_requests_service_role_all"],
  ];
  for (const [table, policy] of dropPolicies) {
    pgm.sql(`DROP POLICY IF EXISTS ${policy} ON ${table};`);
  }

  // Recreate service_role bypass policies for all tenant/app tables (defense-in-depth explicitness).
  const serviceRoleTables = [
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
    "business_profile_sources",
    "business_claim_requests",
  ];
  for (const t of serviceRoleTables) {
    pgm.sql(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', '${t}_service_role_all', '${t}');
        END IF;
      END $$;
    `);
  }
  // Authenticated policies: identity-mapped (auth.uid() -> local users.id).
  pgm.sql(`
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
  `);
  // Anon/public read policies (narrow).
  pgm.sql(`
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
  `);
};

exports.down = (pgm) => {
  // Irreversible hardening migration: restoring old policies would reintroduce
  // identity-mismatch and over-broad access. Roll back by restoring DB backup/snapshot.
  pgm.sql(`SELECT 1;`);
};
