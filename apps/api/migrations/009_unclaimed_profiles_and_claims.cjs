/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  pgm.addColumn("workspaces", {
    is_system: { type: "boolean", notNull: true, default: false },
    system_kind: { type: "text" },
  });

  pgm.addColumn("business_profiles", {
    claim_status: { type: "text", notNull: true, default: "claimed" },
    source_kind: { type: "text", notNull: true, default: "self_registered" },
    claimed_at: { type: "timestamptz" },
    claimed_by_user_id: { type: "uuid", references: "users", onDelete: "SET NULL" },
    directory_hidden_at: { type: "timestamptz" },
    directory_hidden_reason: { type: "text", notNull: true, default: "" },
    import_batch_id: { type: "text" },
    last_imported_at: { type: "timestamptz" },
  });

  pgm.addConstraint("business_profiles", "business_profiles_claim_status_check", {
    check: "claim_status IN ('unclaimed','claimed','suspended')",
  });
  pgm.addConstraint("business_profiles", "business_profiles_source_kind_check", {
    check: "source_kind IN ('self_registered','imported_public')",
  });
  pgm.createIndex("business_profiles", "claim_status");
  pgm.createIndex("business_profiles", "source_kind");
  pgm.createIndex("business_profiles", "directory_hidden_at");

  pgm.createTable("business_profile_sources", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    business_profile_id: {
      type: "uuid",
      notNull: true,
      references: "business_profiles",
      onDelete: "CASCADE",
    },
    workspace_id: {
      type: "uuid",
      notNull: true,
      references: "workspaces",
      onDelete: "CASCADE",
    },
    field_name: { type: "text", notNull: true },
    source_url: { type: "text", notNull: true },
    source_label: { type: "text", notNull: true, default: "" },
    source_checked_at: { type: "timestamptz" },
    is_editorial_summary: { type: "boolean", notNull: true, default: false },
    note: { type: "text", notNull: true, default: "" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("business_profile_sources", "business_profile_id");
  pgm.createIndex("business_profile_sources", "workspace_id");

  pgm.createTable("business_claim_requests", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    business_profile_id: {
      type: "uuid",
      notNull: true,
      references: "business_profiles",
      onDelete: "CASCADE",
    },
    workspace_id: {
      type: "uuid",
      notNull: true,
      references: "workspaces",
      onDelete: "CASCADE",
    },
    requester_user_id: {
      type: "uuid",
      notNull: true,
      references: "users",
      onDelete: "CASCADE",
    },
    status: { type: "text", notNull: true, default: "pending" },
    requester_name: { type: "text", notNull: true },
    requester_role: { type: "text", notNull: true, default: "" },
    requester_email: { type: "text", notNull: true, default: "" },
    requester_phone: { type: "text", notNull: true, default: "" },
    proof_method: { type: "text", notNull: true, default: "manual_review" },
    proof_note: { type: "text", notNull: true, default: "" },
    website_admin_proof: { type: "text", notNull: true, default: "" },
    review_note: { type: "text", notNull: true, default: "" },
    reviewed_by: { type: "uuid", references: "users" },
    reviewed_at: { type: "timestamptz" },
    approved_membership_role: { type: "text" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.addConstraint("business_claim_requests", "business_claim_requests_status_check", {
    check: "status IN ('pending','approved','rejected','cancelled')",
  });
  pgm.createIndex("business_claim_requests", "business_profile_id");
  pgm.createIndex("business_claim_requests", "workspace_id");
  pgm.createIndex("business_claim_requests", "requester_user_id");
  pgm.createIndex("business_claim_requests", "status");
  pgm.createIndex("business_claim_requests", ["business_profile_id", "status"], {
    name: "business_claim_requests_one_pending_per_profile",
    unique: true,
    where: "status = 'pending'",
  });
  pgm.createIndex("business_claim_requests", ["requester_user_id", "business_profile_id", "status"], {
    name: "business_claim_requests_one_pending_per_user_profile",
    unique: true,
    where: "status = 'pending'",
  });

  pgm.addColumn("business_reports", {
    report_type: { type: "text", notNull: true, default: "inaccuracy" },
    requested_change: { type: "text", notNull: true, default: "" },
  });
  pgm.addConstraint("business_reports", "business_reports_report_type_check", {
    check: "report_type IN ('inaccuracy','correction','removal','other')",
  });

  // RLS defense-in-depth for new tables.
  const newTables = ["business_profile_sources", "business_claim_requests"];
  for (const t of newTables) {
    pgm.sql(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`);
    pgm.sql(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', '${t}_service_role_all', '${t}');
        END IF;
      END $$;
    `);
  }
  pgm.sql(`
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
  `);
};

exports.down = (pgm) => {
  pgm.dropTable("business_claim_requests", { ifExists: true, cascade: true });
  pgm.dropTable("business_profile_sources", { ifExists: true, cascade: true });
  pgm.dropColumns("business_reports", ["report_type", "requested_change"], { ifExists: true });
  pgm.dropColumns(
    "business_profiles",
    [
      "claim_status",
      "source_kind",
      "claimed_at",
      "claimed_by_user_id",
      "directory_hidden_at",
      "directory_hidden_reason",
      "import_batch_id",
      "last_imported_at",
    ],
    { ifExists: true },
  );
  pgm.dropColumns("workspaces", ["is_system", "system_kind"], { ifExists: true });
};
