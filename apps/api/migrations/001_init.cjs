/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  pgm.createExtension("pgcrypto", { ifNotExists: true });

  pgm.createTable("users", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    email: { type: "text", notNull: true, unique: true },
    name: { type: "text", notNull: true },
    password_hash: { type: "text", notNull: true },
    email_verified_at: { type: "timestamptz" },
    is_platform_admin: { type: "boolean", notNull: true, default: false },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createTable("sessions", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    user_id: { type: "uuid", notNull: true, references: "users", onDelete: "CASCADE" },
    token_hash: { type: "text", notNull: true, unique: true },
    expires_at: { type: "timestamptz", notNull: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    ip_address: { type: "text" },
    user_agent: { type: "text" },
  });
  pgm.createIndex("sessions", "user_id");
  pgm.createIndex("sessions", "expires_at");

  pgm.createTable("email_verification_tokens", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    user_id: { type: "uuid", notNull: true, references: "users", onDelete: "CASCADE" },
    token_hash: { type: "text", notNull: true, unique: true },
    expires_at: { type: "timestamptz", notNull: true },
    used_at: { type: "timestamptz" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createTable("password_reset_tokens", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    user_id: { type: "uuid", notNull: true, references: "users", onDelete: "CASCADE" },
    token_hash: { type: "text", notNull: true, unique: true },
    expires_at: { type: "timestamptz", notNull: true },
    used_at: { type: "timestamptz" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createTable("workspaces", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    name: { type: "text", notNull: true },
    plan_id: { type: "text", notNull: true, default: "free" },
    created_by: { type: "uuid", references: "users" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    suspended_at: { type: "timestamptz" },
    suspended_reason: { type: "text" },
    deleted_at: { type: "timestamptz" },
  });

  pgm.createTable("workspace_memberships", {
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    user_id: { type: "uuid", notNull: true, references: "users", onDelete: "CASCADE" },
    role: { type: "text", notNull: true }, // owner/admin/member
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.addConstraint("workspace_memberships", "workspace_memberships_pkey", {
    primaryKey: ["workspace_id", "user_id"],
  });
  pgm.addConstraint("workspace_memberships", "workspace_memberships_role_check", {
    check: "role IN ('owner','admin','member')",
  });
  pgm.createIndex("workspace_memberships", "user_id");

  pgm.createTable("business_profiles", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: {
      type: "uuid",
      notNull: true,
      unique: true,
      references: "workspaces",
      onDelete: "CASCADE",
    },
    name: { type: "text", notNull: true },
    slug: { type: "text", notNull: true, unique: true },
    description: { type: "text", notNull: true, default: "" },
    category: { type: "text", notNull: true, default: "" },
    location: { type: "text", notNull: true, default: "" },
    address: { type: "text", notNull: true, default: "" },
    opening_hours: { type: "text", notNull: true, default: "" },
    whatsapp: { type: "text", notNull: true, default: "" },
    phone: { type: "text", notNull: true, default: "" },
    email: { type: "text", notNull: true, default: "" },
    website: { type: "text", notNull: true, default: "" },
    instagram: { type: "text", notNull: true, default: "" },
    facebook: { type: "text", notNull: true, default: "" },
    tiktok: { type: "text", notNull: true, default: "" },
    logo_key: { type: "text" },
    logo_url: { type: "text" },
    cover_key: { type: "text" },
    cover_url: { type: "text" },
    is_published: { type: "boolean", notNull: true, default: false },
    verification_badge: { type: "text", notNull: true, default: "self_declared" }, // self_declared/contact_verified/documents_reviewed
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("business_profiles", "slug");
  pgm.createIndex("business_profiles", "is_published");
  pgm.createIndex("business_profiles", "category");

  pgm.createTable("catalog_items", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    name: { type: "text", notNull: true },
    description: { type: "text", notNull: true, default: "" },
    price_minor: { type: "bigint" },
    image_key: { type: "text" },
    image_url: { type: "text" },
    is_active: { type: "boolean", notNull: true, default: true },
    sort_order: { type: "integer", notNull: true, default: 0 },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("catalog_items", ["workspace_id", "is_active"]);

  pgm.createTable("business_reports", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    business_profile_id: {
      type: "uuid",
      notNull: true,
      references: "business_profiles",
      onDelete: "CASCADE",
    },
    reason: { type: "text", notNull: true },
    reporter_name: { type: "text", notNull: true, default: "" },
    reporter_email: { type: "text", notNull: true, default: "" },
    reporter_phone: { type: "text", notNull: true, default: "" },
    status: { type: "text", notNull: true, default: "open" },
    admin_note: { type: "text", notNull: true, default: "" },
    resolved_by: { type: "uuid", references: "users" },
    resolved_at: { type: "timestamptz" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("business_reports", "status");
  pgm.createTable("customers", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    name: { type: "text", notNull: true },
    email: { type: "text", notNull: true, default: "" },
    phone: { type: "text", notNull: true, default: "" },
    address: { type: "text", notNull: true, default: "" },
    notes: { type: "text", notNull: true, default: "" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("customers", "workspace_id");

  pgm.createTable("workspace_counters", {
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    key: { type: "text", notNull: true },
    value: { type: "bigint", notNull: true, default: 0 },
  });
  pgm.addConstraint("workspace_counters", "workspace_counters_pkey", {
    primaryKey: ["workspace_id", "key"],
  });

  pgm.createTable("invoices", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    customer_id: { type: "uuid", references: "customers", onDelete: "SET NULL" },
    invoice_number: { type: "text" },
    sequence_number: { type: "bigint" },
    status: { type: "text", notNull: true, default: "draft" },
    customer_name: { type: "text", notNull: true },
    customer_email: { type: "text", notNull: true, default: "" },
    customer_address: { type: "text", notNull: true, default: "" },
    issue_date: { type: "date", notNull: true },
    due_date: { type: "date", notNull: true },
    currency: { type: "text", notNull: true, default: "IDR" },
    subtotal_minor: { type: "bigint", notNull: true, default: 0 },
    discount_minor: { type: "bigint", notNull: true, default: 0 },
    tax_percent: { type: "numeric(5,2)", notNull: true, default: 0 },
    tax_minor: { type: "bigint", notNull: true, default: 0 },
    total_minor: { type: "bigint", notNull: true, default: 0 },
    amount_paid_minor: { type: "bigint", notNull: true, default: 0 },
    notes: { type: "text", notNull: true, default: "" },
    issued_at: { type: "timestamptz" },
    voided_at: { type: "timestamptz" },
    void_reason: { type: "text", notNull: true, default: "" },
    created_by: { type: "uuid", references: "users" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("invoices", ["workspace_id", "created_at"]);
  pgm.createIndex("invoices", ["workspace_id", "status"]);
  pgm.addConstraint("invoices", "invoices_workspace_number_unique", {
    unique: ["workspace_id", "invoice_number"],
  });
  pgm.addConstraint("invoices", "invoices_status_check", {
    check: "status IN ('draft','issued','partially_paid','paid','overdue','void')",
  });

  pgm.createTable("invoice_lines", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    invoice_id: { type: "uuid", notNull: true, references: "invoices", onDelete: "CASCADE" },
    position: { type: "integer", notNull: true, default: 0 },
    description: { type: "text", notNull: true },
    quantity: { type: "integer", notNull: true },
    unit_price_minor: { type: "bigint", notNull: true },
    line_total_minor: { type: "bigint", notNull: true },
  });
  pgm.createIndex("invoice_lines", "invoice_id");

  pgm.createTable("invoice_payments", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    invoice_id: { type: "uuid", notNull: true, references: "invoices", onDelete: "CASCADE" },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    amount_minor: { type: "bigint", notNull: true },
    paid_at: { type: "timestamptz", notNull: true },
    method: { type: "text", notNull: true, default: "transfer" },
    note: { type: "text", notNull: true, default: "" },
    recorded_by: { type: "uuid", references: "users" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("invoice_payments", "invoice_id");

  pgm.createTable("invoice_public_tokens", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    invoice_id: { type: "uuid", notNull: true, references: "invoices", onDelete: "CASCADE" },
    token_hash: { type: "text", notNull: true, unique: true },
    expires_at: { type: "timestamptz" },
    revoked_at: { type: "timestamptz" },
    created_by: { type: "uuid", references: "users" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("invoice_public_tokens", "invoice_id");
  pgm.createTable("verification_requests", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    business_profile_id: { type: "uuid", references: "business_profiles", onDelete: "SET NULL" },
    status: { type: "text", notNull: true, default: "pending" },
    business_legal_name: { type: "text", notNull: true },
    business_type: { type: "text", notNull: true },
    contact_name: { type: "text", notNull: true },
    contact_email: { type: "text", notNull: true },
    contact_phone: { type: "text", notNull: true },
    address: { type: "text", notNull: true },
    website_or_social: { type: "text", notNull: true, default: "" },
    notes: { type: "text", notNull: true, default: "" },
    declaration_accepted_at: { type: "timestamptz", notNull: true },
    submitted_by: { type: "uuid", references: "users" },
    reviewed_by: { type: "uuid", references: "users" },
    reviewed_at: { type: "timestamptz" },
    review_note: { type: "text", notNull: true, default: "" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.addConstraint("verification_requests", "verification_requests_status_check", {
    check: "status IN ('draft','pending','approved','rejected','revoked')",
  });
  pgm.createIndex("verification_requests", "workspace_id");
  pgm.createIndex("verification_requests", "status");

  pgm.createTable("verification_documents", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    verification_request_id: {
      type: "uuid",
      notNull: true,
      references: "verification_requests",
      onDelete: "CASCADE",
    },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    file_key: { type: "text", notNull: true },
    file_url: { type: "text" },
    original_name: { type: "text", notNull: true },
    mime_type: { type: "text", notNull: true },
    size_bytes: { type: "bigint", notNull: true },
    uploaded_by: { type: "uuid", references: "users" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("verification_documents", "verification_request_id");

  pgm.createTable("whatsapp_integrations", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: {
      type: "uuid",
      notNull: true,
      unique: true,
      references: "workspaces",
      onDelete: "CASCADE",
    },
    provider: { type: "text", notNull: true, default: "mock" },
    status: { type: "text", notNull: true, default: "not_configured" }, // not_configured/mock_active/pending/active/error
    display_phone_number: { type: "text", notNull: true, default: "" },
    business_account_name: { type: "text", notNull: true, default: "" },
    config: { type: "jsonb", notNull: true, default: pgm.func("'{}'::jsonb") },
    last_error: { type: "text", notNull: true, default: "" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createTable("whatsapp_conversations", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    customer_name: { type: "text", notNull: true, default: "" },
    customer_phone: { type: "text", notNull: true },
    last_message_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    status: { type: "text", notNull: true, default: "open" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("whatsapp_conversations", ["workspace_id", "last_message_at"]);

  pgm.createTable("whatsapp_messages", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: { type: "uuid", notNull: true, references: "workspaces", onDelete: "CASCADE" },
    conversation_id: {
      type: "uuid",
      notNull: true,
      references: "whatsapp_conversations",
      onDelete: "CASCADE",
    },
    direction: { type: "text", notNull: true }, // inbound/outbound
    sender_type: { type: "text", notNull: true }, // customer/user/system/provider
    body: { type: "text", notNull: true },
    provider_message_id: { type: "text" },
    status: { type: "text", notNull: true, default: "stored" },
    metadata: { type: "jsonb", notNull: true, default: pgm.func("'{}'::jsonb") },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("whatsapp_messages", ["conversation_id", "created_at"]);
  pgm.createIndex("whatsapp_messages", "provider_message_id");

  pgm.createTable("webhook_events", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    provider: { type: "text", notNull: true },
    event_key: { type: "text", notNull: true },
    workspace_id: { type: "uuid", references: "workspaces", onDelete: "SET NULL" },
    payload: { type: "jsonb", notNull: true, default: pgm.func("'{}'::jsonb") },
    processed_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.addConstraint("webhook_events", "webhook_events_provider_key_unique", {
    unique: ["provider", "event_key"],
  });

  pgm.createTable("subscriptions", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: {
      type: "uuid",
      notNull: true,
      unique: true,
      references: "workspaces",
      onDelete: "CASCADE",
    },
    plan_id: { type: "text", notNull: true, default: "free" },
    status: { type: "text", notNull: true, default: "active" }, // active/pending/canceled/expired
    provider: { type: "text", notNull: true, default: "mock" },
    current_period_end: { type: "timestamptz" },
    cancel_at_period_end: { type: "boolean", notNull: true, default: false },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createTable("billing_events", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    workspace_id: { type: "uuid", references: "workspaces", onDelete: "SET NULL" },
    provider: { type: "text", notNull: true },
    event_key: { type: "text", notNull: true },
    event_type: { type: "text", notNull: true },
    status: { type: "text", notNull: true, default: "processed" },
    payload: { type: "jsonb", notNull: true, default: pgm.func("'{}'::jsonb") },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.addConstraint("billing_events", "billing_events_provider_key_unique", {
    unique: ["provider", "event_key"],
  });

  pgm.createTable("audit_logs", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    actor_user_id: { type: "uuid", references: "users", onDelete: "SET NULL" },
    workspace_id: { type: "uuid", references: "workspaces", onDelete: "SET NULL" },
    action: { type: "text", notNull: true },
    entity_type: { type: "text", notNull: true },
    entity_id: { type: "text" },
    metadata: { type: "jsonb", notNull: true, default: pgm.func("'{}'::jsonb") },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.createIndex("audit_logs", ["workspace_id", "created_at"]);
  pgm.createIndex("audit_logs", ["entity_type", "entity_id"]);
};

exports.down = (pgm) => {
  const tables = [
    "audit_logs",
    "billing_events",
    "subscriptions",
    "webhook_events",
    "whatsapp_messages",
    "whatsapp_conversations",
    "whatsapp_integrations",
    "verification_documents",
    "verification_requests",
    "invoice_public_tokens",
    "invoice_payments",
    "invoice_lines",
    "invoices",
    "workspace_counters",
    "customers",
    "business_reports",
    "catalog_items",
    "business_profiles",
    "workspace_memberships",
    "workspaces",
    "password_reset_tokens",
    "email_verification_tokens",
    "sessions",
    "users",
  ];
  for (const t of tables) pgm.dropTable(t, { ifExists: true, cascade: true });
};
