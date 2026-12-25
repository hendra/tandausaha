exports.up = (pgm) => {
  pgm.addColumns("business_profiles", {
    tagline: { type: "text", notNull: true, default: "" },
    province: { type: "text", notNull: true, default: "" },
    regency: { type: "text", notNull: true, default: "" },
    district: { type: "text", notNull: true, default: "" },
    village: { type: "text", notNull: true, default: "" },
    google_maps_url: { type: "text", notNull: true, default: "" },
    opening_hours_schedule: { type: "jsonb" },
    linkedin: { type: "text", notNull: true, default: "" },
  });

  pgm.addColumns("verification_requests", {
    nib: { type: "text", notNull: true, default: "" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("verification_requests", ["nib"], { ifExists: true });
  pgm.dropColumns(
    "business_profiles",
    [
      "tagline",
      "province",
      "regency",
      "district",
      "village",
      "google_maps_url",
      "opening_hours_schedule",
      "linkedin",
    ],
    { ifExists: true },
  );
};
