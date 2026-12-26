/** @type {import('node-pg-migrate').MigrationBuilder} */
exports.up = (pgm) => {
  pgm.sql(`
    UPDATE business_profiles
    SET verification_badge = 'documents_reviewed',
        updated_at = now()
    WHERE slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac');
  `);

  pgm.sql(`
    UPDATE verification_requests vr
    SET status = 'approved',
        reviewed_at = COALESCE(vr.reviewed_at, now()),
        review_note = CASE
          WHEN vr.review_note = '' THEN 'Disetujui melalui migrasi profil terverifikasi'
          ELSE vr.review_note
        END,
        updated_at = now()
    FROM business_profiles bp
    WHERE vr.workspace_id = bp.workspace_id
      AND bp.slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac')
      AND vr.status = 'pending';
  `);

  pgm.sql(`
    INSERT INTO verification_requests (
      workspace_id,
      business_profile_id,
      status,
      business_legal_name,
      business_type,
      contact_name,
      contact_email,
      contact_phone,
      address,
      website_or_social,
      notes,
      declaration_accepted_at,
      reviewed_at,
      review_note
    )
    SELECT
      bp.workspace_id,
      bp.id,
      'approved',
      bp.name,
      COALESCE(NULLIF(bp.category, ''), 'UMKM'),
      bp.name,
      bp.email,
      bp.phone,
      bp.address,
      bp.website,
      '',
      now(),
      now(),
      'Disetujui melalui migrasi profil terverifikasi'
    FROM business_profiles bp
    WHERE bp.slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac')
      AND NOT EXISTS (
        SELECT 1
        FROM verification_requests vr
        WHERE vr.workspace_id = bp.workspace_id
          AND vr.status = 'approved'
      );
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM verification_requests vr
    USING business_profiles bp
    WHERE vr.workspace_id = bp.workspace_id
      AND bp.slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac')
      AND vr.review_note = 'Disetujui melalui migrasi profil terverifikasi';
  `);

  pgm.sql(`
    UPDATE business_profiles
    SET verification_badge = 'self_declared',
        updated_at = now()
    WHERE slug IN ('inasoft-technology-indonesia', 'jadwaloka', 'servisac');
  `);
};
