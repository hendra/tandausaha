import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { normalizeSlug, isReservedSlug } from "@tandausaha/shared";

function buildImportSslConfig(dbUrl: string) {
  const isProd = (process.env.NODE_ENV || "").toLowerCase() === "production" || (process.env.APP_ENV || "").toLowerCase() === "production";
  const enabled = ["1", "true", "yes", "on"].includes((process.env.DATABASE_SSL || "").toLowerCase());
  if (isProd && !enabled) throw new Error("DATABASE_SSL must be true in production.");
  if (!enabled) return undefined;
  try {
    const mode = new URL(dbUrl).searchParams.get("sslmode")?.toLowerCase();
    if (isProd && (mode === "disable" || mode === "allow")) throw new Error("DATABASE_URL sslmode must not disable TLS verification in production.");
  } catch (e) { if (isProd) { /* URL parse failed - continue to explicit SSL config */ } }
  const caFile = process.env.DATABASE_SSL_CA_FILE?.trim();
  const caInline = process.env.DATABASE_SSL_CA?.trim();
  const rejectUnauthorizedEnv = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase();
  if (isProd && rejectUnauthorizedEnv && ["0", "false", "no", "off"].includes(rejectUnauthorizedEnv)) {
    throw new Error("DATABASE_SSL_REJECT_UNAUTHORIZED=false is not allowed in production.");
  }
  const rejectUnauthorized = rejectUnauthorizedEnv
    ? !["0", "false", "no", "off"].includes(rejectUnauthorizedEnv)
    : true;
  const ca = caFile ? readFileSync(caFile, "utf8") : caInline ? caInline.replace(/\\n/g, "\n") : undefined;
  return { rejectUnauthorized, ...(ca ? { ca } : {}) } as const;
}

type Source = { url: string; checked_at?: string; fields?: string[]; note?: string };
type Item = {
  name: string;
  slug?: string;
  category?: string;
  tagline?: string;
  description?: string;
  location?: string;
  province?: string;
  regency?: string;
  district?: string;
  village?: string;
  address?: string;
  google_maps_url?: string;
  opening_hours?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  website?: string;
  instagram?: string;
  facebook?: string;
  tiktok?: string;
  linkedin?: string;
  threads?: string;
  sources: Source[];
};

type Dataset = { generated_at?: string; source_policy?: string; items: Item[] };

const args = new Map<string, string | boolean>();
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i] ?? "";
  const next = argv[i + 1];
  if (a === "--dry-run") args.set("dry-run", true);
  else if (a === "--apply") args.set("apply", true);
  else if (a.startsWith("--file=")) args.set("file", a.slice("--file=".length));
  else if (a === "--file" && next) { args.set("file", next); i++; }
  else if (a.startsWith("--database-url=")) args.set("database-url", a.slice("--database-url=".length));
  else if (a === "--database-url" && next) { args.set("database-url", next); i++; }
}
const dryRun = args.get("apply") !== true;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultFile = path.resolve(__dirname, "../../../../data/imports/unclaimed-businesses-2026-05-26.json");
const file = String(args.get("file") || defaultFile);
const dbUrl = String(args.get("database-url") || process.env.DATABASE_URL || "");

function fail(msg: string): never { console.error(msg); process.exit(1); }
function norm(v: unknown) { return String(v ?? "").trim(); }
function normKey(v: unknown) { return norm(v).toLowerCase().replace(/\s+/g, " "); }
function isHttpUrl(v: string) { return /^https?:\/\//i.test(v); }

function validateItem(item: Item, idx: number): string[] {
  const errs: string[] = [];
  const name = norm(item.name);
  if (name.length < 2) errs.push(`item[${idx}]: name kosong/terlalu pendek`);
  if (!Array.isArray(item.sources) || item.sources.length === 0) errs.push(`item[${idx}] ${name}: sources wajib`);
  for (const s of item.sources || []) {
    if (!isHttpUrl(norm(s.url))) errs.push(`item[${idx}] ${name}: source URL tidak valid: ${s.url}`);
  }
  for (const f of ["website","google_maps_url","instagram","facebook","tiktok","linkedin","threads"] as const) {
    const v = norm((item as any)[f]);
    if (v && !isHttpUrl(v) && !["instagram","facebook","tiktok","linkedin","threads"].includes(f)) errs.push(`item[${idx}] ${name}: ${f} URL tidak valid`);
  }
  const email = norm(item.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push(`item[${idx}] ${name}: email tidak valid`);
  // whatsapp/phone: keep loose but non-garbage
  for (const f of ["phone","whatsapp"] as const) {
    const v = norm((item as any)[f]);
    if (v && !/^[0-9+()\-.\s]{6,30}$/.test(v)) errs.push(`item[${idx}] ${name}: ${f} format tidak valid`);
  }
  return errs;
}

async function main() {
  const full = path.resolve(process.cwd(), file);
  const raw = JSON.parse(readFileSync(full, "utf8")) as Dataset;
  if (!raw || !Array.isArray(raw.items)) fail("Dataset tidak valid: items[] wajib.");
  const items = raw.items;
  const errors: string[] = [];
  const warnings: string[] = [];
  const seenSlug = new Set<string>();
  const seenNameCity = new Set<string>();
  const seenWebsite = new Set<string>();

  const normalized = items.map((item, idx) => {
    errors.push(...validateItem(item, idx));
    const name = norm(item.name);
    const baseSlug = normalizeSlug(norm(item.slug) || name);
    const slug = isReservedSlug(baseSlug) ? `${baseSlug}-usaha` : baseSlug;
    if (!slug || slug.length < 3) errors.push(`item[${idx}] ${name}: slug tidak valid`);
    if (seenSlug.has(slug)) errors.push(`duplikat slug dalam dataset: ${slug}`);
    seenSlug.add(slug);
    const nameCity = `${normKey(name)}|${normKey(item.regency || item.location)}`;
    if (seenNameCity.has(nameCity)) errors.push(`duplikat nama+kota dalam dataset: ${name} / ${item.regency || item.location}`);
    seenNameCity.add(nameCity);
    const website = norm(item.website).toLowerCase().replace(/\/$/, "");
    if (website) {
      if (seenWebsite.has(website)) warnings.push(`duplikat website dalam dataset (diizinkan untuk cabang/brand sama): ${website}`);
      seenWebsite.add(website);
    }
    return {
      ...item,
      name,
      slug,
      tagline: norm(item.tagline),
      description: norm(item.description),
      category: norm(item.category),
      location: norm(item.location),
      province: norm(item.province),
      regency: norm(item.regency),
      district: norm(item.district),
      village: norm(item.village),
      address: norm(item.address),
      google_maps_url: norm(item.google_maps_url),
      opening_hours: norm(item.opening_hours),
      phone: norm(item.phone),
      whatsapp: norm(item.whatsapp),
      email: norm(item.email).toLowerCase(),
      website: norm(item.website),
      instagram: norm(item.instagram),
      facebook: norm(item.facebook),
      tiktok: norm(item.tiktok),
      linkedin: norm(item.linkedin),
      threads: norm(item.threads),
    };
  });

  const report = { file: full, total: normalized.length, valid: errors.length === 0, errors, warnings, dryRun, planned: [] as any[] };
  if (errors.length) {
    console.log(JSON.stringify(report, null, 2));
    fail("Validasi dataset gagal.");
  }

  if (dryRun) {
    for (const item of normalized) {
      report.planned.push({ slug: item.slug, name: item.name, city: item.regency || item.location, sourceCount: item.sources.length });
    }
    console.log(JSON.stringify({ ...report, note: "Dry-run: tidak ada perubahan DB. Jalankan dengan --apply untuk import ke DB lokal/dev." }, null, 2));
    return;
  }

  if (!dbUrl) fail("DATABASE_URL/--database-url wajib untuk --apply.");
  if (/supabase\.co|pooler\.supabase|neon\.tech|aws-.*rds|cloudflare|prod/i.test(dbUrl) && process.env.ALLOW_PROD_IMPORT !== "YES") {
    fail("Refusing to import: DATABASE_URL tampak non-local/production. Set ALLOW_PROD_IMPORT=YES hanya jika Anda benar-benar sengaja.");
  }

  const { Client } = pg;
  const client = new Client({ connectionString: dbUrl, ssl: buildImportSslConfig(dbUrl) });
  await client.connect();
  const summary = { inserted: 0, updated: 0, skipped_claimed: 0, skipped_conflict: 0, failed: 0, details: [] as any[] };
  try {
    for (const item of normalized) {
      try {
        await client.query("BEGIN");
        // Match by slug only. Do NOT match by shared website: multiple distinct
        // branches can legitimately share one website, and website-matching can
        // overwrite the wrong profile (field-swap corruption).
        const existing = await client.query(
          `SELECT bp.id, bp.workspace_id, bp.slug, bp.claim_status, bp.source_kind, bp.directory_hidden_at
           FROM business_profiles bp
           WHERE bp.slug=$1
           LIMIT 1 FOR UPDATE`,
          [item.slug],
        );
        const row = existing.rows[0];
        if (row) {
          if (row.claim_status === "claimed" || row.claim_status === "suspended") {
            await client.query("ROLLBACK");
            summary.skipped_claimed++;
            summary.details.push({ slug: item.slug, action: "skipped_claimed", existingSlug: row.slug, claimStatus: row.claim_status });
            continue;
          }
          if (row.directory_hidden_at) {
            await client.query("ROLLBACK");
            summary.skipped_conflict++;
            summary.details.push({ slug: item.slug, action: "skipped_hidden", existingSlug: row.slug });
            continue;
          }
          // update only if unclaimed imported record
          await client.query(
            `UPDATE business_profiles SET
              name=$1, tagline=$2, description=$3, category=$4, location=$5,
              province=$6, regency=$7, district=$8, village=$9, address=$10,
              google_maps_url=$11, opening_hours=$12,
              whatsapp=$13, phone=$14, email=$15, website=$16,
              instagram=$17, facebook=$18, tiktok=$19, linkedin=$20, threads=$21,
              is_published=true, source_kind='imported_public', claim_status='unclaimed',
              last_imported_at=now(), updated_at=now(), import_batch_id=$22
             WHERE id=$23`,
            [
              item.name, item.tagline, item.description, item.category, item.location,
              item.province, item.regency, item.district, item.village, item.address,
              item.google_maps_url, item.opening_hours,
              item.whatsapp, item.phone, item.email, item.website,
              item.instagram, item.facebook, item.tiktok, item.linkedin, item.threads,
              path.basename(file),
              row.id,
            ],
          );
          await client.query(`DELETE FROM business_profile_sources WHERE business_profile_id=$1`, [row.id]);
          for (const s of item.sources) {
            for (const field of (s.fields && s.fields.length ? s.fields : ["profile"])) {
              await client.query(
                `INSERT INTO business_profile_sources (business_profile_id, workspace_id, field_name, source_url, source_label, source_checked_at, is_editorial_summary, note)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
                [row.id, row.workspace_id, field, s.url, "official_website", s.checked_at || null, field === "description", s.note || ""],
              );
            }
          }
          await client.query("COMMIT");
          summary.updated++;
          summary.details.push({ slug: item.slug, action: "updated_unclaimed", profileId: row.id });
          continue;
        }

        // create system workspace + profile
        const ws = await client.query(
          `INSERT INTO workspaces (name, plan_id, created_by, is_system, system_kind)
           VALUES ($1,'free',NULL,true,'imported_unclaimed_profile') RETURNING id`,
          [`[Imported] ${item.name}`],
        );
        const workspaceId = ws.rows[0].id as string;
        const slugExists = await client.query(`SELECT 1 FROM business_profiles WHERE slug=$1`, [item.slug]);
        const finalSlug = slugExists.rowCount ? `${item.slug}-${workspaceId.slice(0,4)}` : item.slug;
        const bp = await client.query(
          `INSERT INTO business_profiles (
             workspace_id, name, slug, tagline, description, category, location,
             province, regency, district, village, address, google_maps_url, opening_hours,
             whatsapp, phone, email, website, instagram, facebook, tiktok, linkedin, threads,
             is_published, verification_badge, claim_status, source_kind, import_batch_id, last_imported_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,
             $8,$9,$10,$11,$12,$13,
             $14,$15,$16,$17,$18,$19,$20,$21,$22,$23,
             true,'self_declared','unclaimed','imported_public',$24,now()
           ) RETURNING id`,
          [
            workspaceId, item.name, finalSlug, item.tagline, item.description, item.category, item.location,
            item.province, item.regency, item.district, item.village, item.address, item.google_maps_url, item.opening_hours,
            item.whatsapp, item.phone, item.email, item.website, item.instagram, item.facebook, item.tiktok, item.linkedin, item.threads,
            path.basename(file),
          ],
        );
        const profileId = bp.rows[0].id as string;
        for (const s of item.sources) {
          for (const field of (s.fields && s.fields.length ? s.fields : ["profile"])) {
            await client.query(
              `INSERT INTO business_profile_sources (business_profile_id, workspace_id, field_name, source_url, source_label, source_checked_at, is_editorial_summary, note)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [profileId, workspaceId, field, s.url, "official_website", s.checked_at || null, field === "description", s.note || ""],
            );
          }
        }
        await client.query("COMMIT");
        summary.inserted++;
        summary.details.push({ slug: finalSlug, action: "inserted", profileId, workspaceId });
      } catch (e: any) {
        await client.query("ROLLBACK").catch(() => {});
        summary.failed++;
        summary.details.push({ slug: item.slug, action: "failed", error: e?.message || String(e) });
      }
    }
  } finally {
    await client.end();
  }
  console.log(JSON.stringify({ ok: summary.failed === 0, ...summary }, null, 2));
  if (summary.failed > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
