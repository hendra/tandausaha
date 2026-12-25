exports.up = (pgm) => {
  // Fast sorted directory listing of published business profiles
  pgm.createIndex("business_profiles", [{ name: "updated_at", sort: "DESC" }], {
    name: "idx_business_profiles_published_updated",
    where: "is_published = true",
  });

  // Fast lateral lookup of latest verification request per workspace
  pgm.createIndex("verification_requests", ["workspace_id", { name: "created_at", sort: "DESC" }], {
    name: "idx_verification_requests_ws_created",
  });

  // Fast monthly outbound WhatsApp quota check
  pgm.createIndex("whatsapp_messages", ["workspace_id", { name: "created_at", sort: "DESC" }], {
    name: "idx_whatsapp_messages_outbound_ws_created",
    where: "direction = 'outbound'",
  });

  // Ordered catalog and customer reads per workspace
  pgm.createIndex("catalog_items", ["workspace_id", "sort_order", { name: "created_at", sort: "DESC" }], {
    name: "idx_catalog_items_ws_order",
  });
  pgm.createIndex("customers", ["workspace_id", { name: "created_at", sort: "DESC" }], {
    name: "idx_customers_ws_created",
  });
};

exports.down = (pgm) => {
  pgm.dropIndex("customers", ["workspace_id", "created_at"], {
    name: "idx_customers_ws_created",
    ifExists: true,
  });
  pgm.dropIndex("catalog_items", ["workspace_id", "sort_order", "created_at"], {
    name: "idx_catalog_items_ws_order",
    ifExists: true,
  });
  pgm.dropIndex("whatsapp_messages", ["workspace_id", "created_at"], {
    name: "idx_whatsapp_messages_outbound_ws_created",
    ifExists: true,
  });
  pgm.dropIndex("verification_requests", ["workspace_id", "created_at"], {
    name: "idx_verification_requests_ws_created",
    ifExists: true,
  });
  pgm.dropIndex("business_profiles", ["updated_at"], {
    name: "idx_business_profiles_published_updated",
    ifExists: true,
  });
};
