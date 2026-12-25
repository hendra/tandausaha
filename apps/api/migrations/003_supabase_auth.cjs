/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  // Link local users to Supabase Auth users (auth.users.id UUID).
  pgm.addColumn("users", {
    supabase_user_id: { type: "uuid", unique: true },
  });
  pgm.createIndex("users", "supabase_user_id");

  // Make password_hash nullable for Supabase-managed auth users.
  pgm.alterColumn("users", "password_hash", { notNull: false });

  // Track external identity source (local|supabase) for migration clarity.
  pgm.addColumn("users", {
    auth_provider: { type: "text", notNull: true, default: "local" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("users", ["supabase_user_id", "auth_provider"]);
  // password_hash nullability not reverted safely (legacy rows may exist).
};
