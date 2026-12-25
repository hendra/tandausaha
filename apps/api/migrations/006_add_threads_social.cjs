/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  pgm.addColumn("business_profiles", {
    threads: { type: "text", notNull: true, default: "" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumn("business_profiles", "threads", { ifExists: true });
};
