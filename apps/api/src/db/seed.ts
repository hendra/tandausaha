import "dotenv/config";
import { pool, withTransaction } from "./pool.js";
import { hashPassword } from "../lib/password.js";
import { config } from "../config.js";

async function main() {
  // Local/dev seed only. With Supabase Auth, real login happens via Supabase.
  // These rows preserve local workspace/role data for development and tests.
  const adminEmail = config.platformAdminEmail ?? "admin@tandausaha.local";
  const adminPassword = process.env.PLATFORM_ADMIN_PASSWORD ?? "Admin123!TandaUsaha";
  const demoPassword = "Demo123!TandaUsaha";

  await withTransaction(async (tx) => {
    // Platform admin
    const adminHash = await hashPassword(adminPassword);
    const adminRes = await tx.query(
      `INSERT INTO users (email, name, password_hash, email_verified_at, is_platform_admin, auth_provider)
       VALUES ($1,'Admin TandaUsaha',$2,now(),true,'local')
       ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name, is_platform_admin=true, email_verified_at=COALESCE(users.email_verified_at, now())
       RETURNING id`,
      [adminEmail.toLowerCase(), adminHash],
    );
    const adminId = adminRes.rows[0].id as string;

    // Demo owner
    const ownerHash = await hashPassword(demoPassword);
    const ownerRes = await tx.query(
      `INSERT INTO users (email, name, password_hash, email_verified_at, is_platform_admin, auth_provider)
       VALUES ('owner@demo.tandausaha.local','Budi Pemilik',$1,now(),false,'local')
       ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name, email_verified_at=COALESCE(users.email_verified_at, now())
       RETURNING id`,
      [ownerHash],
    );
    const ownerId = ownerRes.rows[0].id as string;

    // Demo member
    const memberHash = await hashPassword(demoPassword);
    const memberRes = await tx.query(
      `INSERT INTO users (email, name, password_hash, email_verified_at, is_platform_admin, auth_provider)
       VALUES ('staff@demo.tandausaha.local','Sari Staf',$1,now(),false,'local')
       ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name, email_verified_at=COALESCE(users.email_verified_at, now())
       RETURNING id`,
      [memberHash],
    );
    const memberId = memberRes.rows[0].id as string;

    // Workspace
    let wsId: string;
    const wsExisting = await tx.query(
      `SELECT id FROM workspaces WHERE name='Kopi Nusantara Demo' AND created_by=$1`,
      [ownerId],
    );
    if (wsExisting.rowCount) {
      wsId = wsExisting.rows[0].id as string;
    } else {
      const wsRes = await tx.query(
        `INSERT INTO workspaces (name, plan_id, created_by) VALUES ('Kopi Nusantara Demo','free',$1) RETURNING id`,
        [ownerId],
      );
      wsId = wsRes.rows[0].id as string;
      await tx.query(
        `INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING`,
        [wsId, ownerId],
      );
      await tx.query(
        `INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,'member') ON CONFLICT DO NOTHING`,
        [wsId, memberId],
      );
      await tx.query(
        `INSERT INTO subscriptions (workspace_id, plan_id, status, provider) VALUES ($1,'free','active','mock') ON CONFLICT (workspace_id) DO NOTHING`,
        [wsId],
      );
    }
    // Ensure admin is not a workspace member (separate role)

    // Business profile
    await tx.query(
      `INSERT INTO business_profiles (workspace_id, name, slug, description, category, location, address, opening_hours, whatsapp, phone, email, instagram, is_published, verification_badge)
       VALUES ($1,'Kopi Nusantara Demo','kopi-nusantara-demo','Kedai kopi lokal dengan biji pilihan dari petani Indonesia. Contoh profil demo TandaUsaha.','Kuliner','Bandung, Jawa Barat','Jl. Contoh No. 12, Bandung','Senin-Sabtu 08.00-21.00','6281234567890','0221234567','halo@kopinusantara.demo','@kopinusantarademo',true,'self_declared')
       ON CONFLICT (workspace_id) DO UPDATE SET name=EXCLUDED.name, slug=EXCLUDED.slug, description=EXCLUDED.description, is_published=true`,
      [wsId],
    );

    // Catalog
    const catCount = await tx.query(
      `SELECT COUNT(*)::int as c FROM catalog_items WHERE workspace_id=$1`,
      [wsId],
    );
    if ((catCount.rows[0].c as number) === 0) {
      await tx.query(
        `INSERT INTO catalog_items (workspace_id,name,description,price_minor,is_active,sort_order) VALUES
        ($1,'Kopi Susu Gula Aren','Kopi susu dengan gula aren.',25000,true,1),
        ($1,'Americano','Kopi hitam espresso.',18000,true,2),
        ($1,'Paket Meeting Box','Snack dan minuman untuk rapat (min. 10).',45000,true,3)`,
        [wsId],
      );
    }

    // Customer + sample invoice
    let customerId: string;
    const cust = await tx.query(
      `SELECT id FROM customers WHERE workspace_id=$1 AND name='PT Contoh Sejahtera' LIMIT 1`,
      [wsId],
    );
    if (cust.rowCount) {
      customerId = cust.rows[0].id as string;
    } else {
      const cRes = await tx.query(
        `INSERT INTO customers (workspace_id,name,email,phone,address) VALUES ($1,'PT Contoh Sejahtera','pembelian@contoh.local','021555000','Jakarta') RETURNING id`,
        [wsId],
      );
      customerId = cRes.rows[0].id as string;
    }

    const invCount = await tx.query(
      `SELECT COUNT(*)::int as c FROM invoices WHERE workspace_id=$1`,
      [wsId],
    );
    if ((invCount.rows[0].c as number) === 0) {
      const invRes = await tx.query(
        `INSERT INTO invoices (workspace_id,customer_id,invoice_number,sequence_number,status,customer_name,customer_email,customer_address,issue_date,due_date,currency,subtotal_minor,discount_minor,tax_percent,tax_minor,total_minor,notes,issued_at,created_by)
         VALUES ($1,$2,'INV-2026-0001',1,'issued','PT Contoh Sejahtera','pembelian@contoh.local','Jakarta',CURRENT_DATE,CURRENT_DATE+interval '14 days','IDR',250000,0,11,27500,277500,'Contoh invoice demo. Bukan faktur pajak.',now(),$3) RETURNING id`,
        [wsId, customerId, ownerId],
      );
      const invId = invRes.rows[0].id as string;
      await tx.query(
        `INSERT INTO invoice_lines (invoice_id,position,description,quantity,unit_price_minor,line_total_minor) VALUES ($1,0,'Paket Meeting Box',5,45000,225000),($1,1,'Kopi Susu Gula Aren',1,25000,25000)`,
        [invId],
      );
      await tx.query(
        `INSERT INTO workspace_counters (workspace_id,key,value) VALUES ($1,'invoice-2026',1) ON CONFLICT (workspace_id,key) DO UPDATE SET value=GREATEST(workspace_counters.value,1)`,
        [wsId],
      );
    }

    console.log("Seed selesai.");
    console.log("Akun demo (lokal):");
    console.log(`- Admin platform: ${adminEmail} / ${adminPassword}`);
    console.log(`- Owner workspace: owner@demo.tandausaha.local / ${demoPassword}`);
    console.log(`- Member workspace: staff@demo.tandausaha.local / ${demoPassword}`);
  });

  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
