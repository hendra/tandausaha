/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  // Enable RLS on tenant-scoped tables. Server-side API uses a DB role that bypasses RLS
  // (table owner / service role). These policies provide defense-in-depth when using
  // Supabase PostgREST or a non-owner role.
  const tenantTables = [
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
  ];

  for (const t of tenantTables) {
    pgm.sql(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`);
    // Service role (Supabase) full access
    pgm.sql(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', '${t}_service_role_all', '${t}');
        END IF;
      END $$;
    `);
  }

  // Workspace-scoped read/write policies for authenticated Supabase users.
  // These assume a mapping table exists (workspace_memberships.user_id = auth.uid()).
  // They are safe no-ops in local non-Supabase usage.
  pgm.sql(`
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
  `);
};

exports.down = (pgm) => {
  // Policies/tables dropped by 001 down cascade; no-op.
  void pgm;
};
