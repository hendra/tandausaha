/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  pgm.addColumn("business_profiles", {
    gallery_images: { type: "jsonb", notNull: true, default: "[]" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumn("business_profiles", "gallery_images", { ifExists: true });
};
