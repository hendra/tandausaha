import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { api, getError, openApiBlob, PUBLIC_APP_URL } from "./api";
import { optimizeImageFile } from "./lib/image-optimize";
import { supabase } from "./lib/supabase";
import { pickWorkspaceId } from "./lib/workspace-selection";
import {
  buildGoogleMapsEmbedUrl,
  buildGoogleMapsLink,
  BUSINESS_CATEGORIES,
  BUSINESS_ENTITY_TYPES,
  businessProfileSchema,
  catalogItemSchema,
  createDefaultOpeningHoursSchedule,
  customerSchema,
  formatIDR,
  formatOpeningHoursSchedule,
  invoiceSchema,
  normalizeLocalPhone,
  OPERATING_DAYS,
  OPERATING_TIME_OPTIONS,
  passwordSchema,
  toWhatsAppDigits,
  updateMyProfileSchema,
  updateWorkspaceSchema,
  verificationRequestSchema,
  type OpeningHoursSchedule,
  type OperatingDayKey,
} from "@tandausaha/shared";
import {
  AuthLoading,
  AuthPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from "./components/AuthPages";
import { CreateWorkspaceModal } from "./components/CreateWorkspaceModal";

// WhatsApp feature is intentionally hidden/disabled for now; keep implementation for future re-enable.
const WHATSAPP_FEATURE_ENABLED = false;
import { DashIcon, type DashIconName } from "./components/DashIcon";
import { LogoMark } from "./components/LogoMark";

type User = {
  id: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  emailVerifiedAt: string | null;
};
type Workspace = {
  workspaceId: string;
  workspaceName: string;
  role: string;
  planId: string;
  businessSlug?: string;
  businessName?: string;
};
type Me = { user: User; workspaces: Workspace[] };

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = async () => {
    setLoading(true);
    setError("");
    try {
      setData(await fn());
    } catch (e) {
      setError(getError(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void reload();
  }, deps); // eslint-disable-line
  return { data, error, loading, reload, setData };
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    draft: "badge-gray",
    issued: "badge-blue",
    partially_paid: "badge-yellow",
    paid: "badge-green",
    overdue: "badge-red",
    void: "badge-red",
    pending: "badge-yellow",
    approved: "badge-green",
    rejected: "badge-red",
    revoked: "badge-red",
    open: "badge-yellow",
    reviewing: "badge-blue",
    resolved: "badge-green",
    dismissed: "badge-gray",
    mock_active: "badge-green",
    not_configured: "badge-gray",
    active: "badge-green",
    published: "badge-green",
    owner: "badge-green",
    admin: "badge-blue",
    member: "badge-gray",
  };
  const labels: Record<string, string> = {
    draft: "Draft",
    issued: "Terbit",
    published: "Terbit",
    partially_paid: "Sebagian",
    paid: "Lunas",
    overdue: "Jatuh tempo",
    void: "Void",
    pending: "Menunggu",
    approved: "Disetujui",
    rejected: "Ditolak",
    revoked: "Dicabut",
    cancelled: "Dicabut",
    open: "Terbuka",
    reviewing: "Ditinjau",
    resolved: "Selesai",
    dismissed: "Diabaikan",
    mock_active: "Mock aktif",
    owner: "Owner",
    admin: "Admin",
    member: "Anggota",
    not_configured: "Belum diatur",
    active: "Aktif",
  };
  return <span className={`badge ${map[status] ?? "badge-gray"}`}>{labels[status] ?? status}</span>;
}

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [workspaceId, setWorkspaceId] = useState<string>(() => localStorage.getItem("tu_ws") ?? "");
  const navigate = useNavigate();
  const location = useLocation();

  const loadMe = async (preferredWorkspaceId?: string) => {
    try {
      // If we have a Supabase session but no local workspace yet, bootstrap.
      if (supabase) {
        const { data: sess } = await supabase.auth.getSession();
        if (!sess.session) {
          setMe(null);
          return;
        }
        try { await api("/api/auth/bootstrap", { method: "POST", body: JSON.stringify({}) }); } catch { /* ignore if already exists */ }
      }
      const data = await api<Me>("/api/auth/me");
      setMe(data);
      const nextWorkspaceId = pickWorkspaceId(
        data.workspaces,
        preferredWorkspaceId,
        localStorage.getItem("tu_ws") ?? workspaceId,
      );
      if (nextWorkspaceId) {
        setWorkspaceId(nextWorkspaceId);
        localStorage.setItem("tu_ws", nextWorkspaceId);
      }
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void loadMe();
  }, []);

  const currentWs =
    me?.workspaces.find((w) => w.workspaceId === workspaceId) ?? me?.workspaces[0] ?? null;
  useEffect(() => {
    if (currentWs) localStorage.setItem("tu_ws", currentWs.workspaceId);
  }, [currentWs?.workspaceId]);

  const logout = async () => {
    try { if (supabase) await supabase.auth.signOut(); } catch {}
    try { await api("/api/auth/logout", { method: "POST" }); } catch {}
    setMe(null);
    navigate("/masuk");
  };

  if (loading) return <AuthLoading />;

  const fromState = (location.state as any)?.from as string | undefined;
  const fromQuery = new URLSearchParams(location.search).get("next") || undefined;
  const from = (fromQuery && fromQuery.startsWith("/")) ? fromQuery : (fromState && fromState.startsWith("/") ? fromState : undefined);
  const authProps = {
    nextPath: from,
    onAuthed: async () => {
      await loadMe();
      navigate(from || "/");
    },
  };

  return (
    <Routes>
      <Route
        path="/masuk"
        element={me ? <Navigate to={from || "/"} replace /> : <AuthPage mode="login" {...authProps} />}
      />
      <Route
        path="/daftar"
        element={me ? <Navigate to={from || "/"} replace /> : <AuthPage mode="register" {...authProps} />}
      />
      <Route path="/lupa-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verifikasi-email" element={<VerifyEmailPage onDone={loadMe} />} />
      <Route
        path="/*"
        element={
          me && currentWs ? (
            <DashboardShell
              me={me}
              ws={currentWs}
              setWorkspaceId={(id) => {
                setWorkspaceId(id);
                localStorage.setItem("tu_ws", id);
              }}
              onLogout={logout}
              reloadMe={loadMe}
              onWorkspaceCreated={async (id) => {
                setWorkspaceId(id);
                localStorage.setItem("tu_ws", id);
                await loadMe(id);
                navigate("/profil-bisnis");
              }}
            />
          ) : (
            <Navigate to="/masuk" state={{ from: location.pathname }} />
          )
        }
      />
    </Routes>
  );
}

function DashboardShell({
  me,
  ws,
  setWorkspaceId,
  onLogout,
  reloadMe,
  onWorkspaceCreated,
}: {
  me: Me;
  ws: Workspace;
  setWorkspaceId: (id: string) => void;
  onLogout: () => void;
  reloadMe: () => Promise<void>;
  onWorkspaceCreated: (workspaceId: string) => Promise<void>;
}) {
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const nav: { to: string; label: string; icon: DashIconName }[] = [
    { to: "/", label: "Ringkasan", icon: "overview" },
    { to: "/profil-bisnis", label: "Profil bisnis", icon: "store" },
    { to: "/katalog", label: "Katalog", icon: "catalog" },
    { to: "/pelanggan", label: "Pelanggan", icon: "customers" },
    { to: "/invoice", label: "Invoice", icon: "invoice" },
    { to: "/verifikasi", label: "Verifikasi", icon: "verify" },
    ...(WHATSAPP_FEATURE_ENABLED
      ? [{ to: "/whatsapp", label: "WhatsApp", icon: "whatsapp" as const }]
      : []),
    { to: "/tim", label: "Tim & akses", icon: "team" },
    { to: "/billing", label: "Langganan", icon: "billing" },
    { to: "/profil-saya", label: "Profil saya", icon: "user" },
  ];
  const openCreateWorkspace = () => {
    if (me.workspaces.length >= 999999) {
      toast.error("Batas workspace paket Gratis tercapai.");
      return;
    }
    setCreateWorkspaceOpen(true);
  };
  const loc = useLocation();
  const isNavActive = (to: string) =>
    loc.pathname === to || (to !== "/" && loc.pathname.startsWith(to));
  const initial = (me.user.name?.trim()[0] || me.user.email?.[0] || "U").toUpperCase();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div aria-hidden="true" className="sidebar-glow-tl" />
        <div aria-hidden="true" className="sidebar-glow-br" />
        <a className="brand" href={PUBLIC_APP_URL} target="_blank" rel="noopener noreferrer" aria-label="Buka website TandaUsaha">
          <LogoMark className="brand-mark" size={40} light />
          <div>
            <div className="brand-name">TandaUsaha</div>
            <span className="brand-tag">Dashboard usaha</span>
          </div>
        </a>
        <div className="ws-box">
          <label className="ws-label" htmlFor="ws-select">
            Workspace aktif
          </label>
          <select
            id="ws-select"
            className="ws-select"
            value={ws.workspaceId}
            onChange={(e) => setWorkspaceId(e.target.value)}
          >
            {me.workspaces.map((w) => (
              <option key={w.workspaceId} value={w.workspaceId}>
                {w.workspaceName}
              </option>
            ))}
          </select>
          <button
            className="ws-add"
            type="button"
            onClick={openCreateWorkspace}
          >
            + Tambah workspace
          </button>
        </div>
        <div className="nav-group">Menu</div>
        {nav.map((n) => (
          <Link key={n.to} to={n.to} className={`nav-item ${isNavActive(n.to) ? "active" : ""}`}>
            <DashIcon name={n.icon} size={17} />
            <span>{n.label}</span>
          </Link>
        ))}
        {me.user.isPlatformAdmin && (
          <>
            <div className="nav-group">Platform</div>
            <Link
              to="/admin"
              className={`nav-item ${loc.pathname.startsWith("/admin") ? "active" : ""}`}
            >
              <DashIcon name="admin" size={17} />
              <span>Admin platform</span>
            </Link>
          </>
        )}
        <div className="sidebar-footer">
          <div className="user-row">
            <span className="user-avatar" aria-hidden="true">
              {initial}
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {me.user.name}
              </div>
              <div className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {me.user.email}
              </div>
            </div>
          </div>
          {!me.user.emailVerifiedAt && (
            <div className="small" style={{ color: "var(--amber-light)", marginTop: 10, fontWeight: 600 }}>
              Email belum diverifikasi.
            </div>
          )}
          <button
            className="nav-item"
            onClick={onLogout}
            style={{ marginTop: 10, paddingLeft: 4 }}
            type="button"
          >
            <DashIcon name="logout" size={16} />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      <div className="main">
        {/* Mobile brand bar + horizontal scrollable pill nav */}
        <div className="mobile-bar">
          <a
            href={PUBLIC_APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Buka website TandaUsaha"
            style={{ display: "flex", alignItems: "center", gap: 10, color: "inherit", textDecoration: "none", minWidth: 0 }}
          >
            <LogoMark className="brand-mark" size={34} light />
            <div style={{ minWidth: 0 }}>
              <div className="brand-name" style={{ fontSize: 15 }}>TandaUsaha</div>
              <span className="brand-tag" style={{ fontSize: 11 }}>{ws.role} · {ws.planId}</span>
            </div>
          </a>
          <select
            aria-label="Workspace aktif"
            className="mobile-bar-ws"
            value={ws.workspaceId}
            onChange={(e) => setWorkspaceId(e.target.value)}
          >
            {me.workspaces.map((w) => (
              <option key={w.workspaceId} value={w.workspaceId}>
                {w.workspaceName}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="mobile-ws-add"
            aria-label="Tambah workspace"
            onClick={openCreateWorkspace}
          >
            +
          </button>
        </div>
        <nav className="mobile-nav no-scrollbar" aria-label="Menu utama">
          {nav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className={`mobile-pill ${isNavActive(n.to) ? "active" : ""}`}
            >
              <DashIcon name={n.icon} size={14} />
              <span>{n.label}</span>
            </Link>
          ))}
          {me.user.isPlatformAdmin && (
            <Link
              to="/admin"
              className={`mobile-pill ${loc.pathname.startsWith("/admin") ? "active" : ""}`}
            >
              <DashIcon name="admin" size={14} />
              <span>Admin</span>
            </Link>
          )}
          <button type="button" className="mobile-pill" onClick={onLogout}>
            <DashIcon name="logout" size={14} />
            <span>Keluar</span>
          </button>
        </nav>

        <div className="topbar">
          <div>
            <h1>{ws.workspaceName}</h1>
            <p>
              Peran: {ws.role} · Paket: {ws.planId}
            </p>
          </div>
          <div className="row">
            {ws.businessSlug && (
              <a
                className="btn btn-secondary btn-sm"
                href={`${PUBLIC_APP_URL}/${ws.businessSlug}`}
                target="_blank"
                rel="noreferrer"
              >
                <DashIcon name="external" size={14} />
                <span>Lihat halaman publik</span>
              </a>
            )}
          </div>
        </div>
        <div className="content">
          <Routes>
            <Route path="/" element={<OverviewPage ws={ws} />} />
            <Route path="/profil-bisnis" element={<BusinessPage ws={ws} />} />
            <Route path="/katalog" element={<CatalogPage ws={ws} />} />
            <Route path="/pelanggan" element={<CustomersPage ws={ws} />} />
            <Route path="/invoice" element={<InvoicesPage ws={ws} />} />
            <Route path="/verifikasi" element={<VerificationPage ws={ws} />} />
            {WHATSAPP_FEATURE_ENABLED ? (
              <Route path="/whatsapp" element={<WhatsAppPage ws={ws} />} />
            ) : (
              <Route path="/whatsapp" element={<Navigate to="/" replace />} />
            )}
            <Route path="/tim" element={<TeamPage ws={ws} me={me} />} />
            <Route path="/billing" element={<BillingPage ws={ws} reloadMe={reloadMe} />} />
            <Route path="/profil-saya" element={<MyProfilePage me={me} ws={ws} reloadMe={reloadMe} />} />
            <Route path="/klaim/:slug" element={<ClaimBusinessPage />} />
            <Route
              path="/admin"
              element={me.user.isPlatformAdmin ? <AdminPage /> : <Navigate to="/" />}
            />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </div>
      </div>
      <CreateWorkspaceModal
        open={createWorkspaceOpen}
        onClose={() => setCreateWorkspaceOpen(false)}
        onCreated={onWorkspaceCreated}
      />
    </div>
  );
}

function OverviewPage({ ws }: { ws: Workspace }) {
  const biz = useAsync<any>(
    () => api(`/api/workspaces/${ws.workspaceId}/business`),
    [ws.workspaceId],
  );
  const invoices = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/invoices`),
    [ws.workspaceId],
  );
  const customers = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/customers`),
    [ws.workspaceId],
  );
  const inv = invoices.data ?? [];
  const totalPaid = inv
    .filter((i: any) => i.status === "paid")
    .reduce((s: number, i: any) => s + Number(i.totalMinor || 0), 0);
  const outstanding = inv
    .filter((i: any) => ["issued", "partially_paid", "overdue"].includes(i.status))
    .reduce(
      (s: number, i: any) =>
        s + Math.max(0, Number(i.totalMinor || 0) - Number(i.amountPaidMinor || 0)),
      0,
    );
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Ringkasan</h2>
          <p>Pantau identitas bisnis, invoice, dan aktivitas workspace Anda.</p>
        </div>
      </div>
      <div className="grid grid-4">
        <div className="card stat">
          <div className="stat-label">Status profil</div>
          <div className="stat-value" style={{ fontSize: 22 }}>
            <StatusBadge status={biz.data?.isPublished ? "published" : "draft"} />
          </div>
          <div className="stat-note mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {biz.data?.slug ?? "-"}
          </div>
        </div>
        <div className="card stat">
          <div className="stat-label">Pelanggan</div>
          <div className="stat-value" style={{ fontVariantNumeric: "tabular-nums" }}>
            {customers.data?.length ?? 0}
          </div>
          <div className="stat-note">Total pelanggan tersimpan</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Invoice lunas</div>
          <div className="stat-value" style={{ fontSize: 22, fontVariantNumeric: "tabular-nums" }}>
            {formatIDR(totalPaid)}
          </div>
          <div className="stat-note">Akumulasi nominal lunas</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Sisa tagihan</div>
          <div className="stat-value" style={{ fontSize: 22, fontVariantNumeric: "tabular-nums" }}>
            {formatIDR(outstanding)}
          </div>
          <div className="stat-note">Belum dibayar/parsial</div>
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Langkah cepat</h3>
          <p className="card-sub">Mulai dari fondasi yang paling penting.</p>
          <div className="quick-actions">
            <Link className="quick-action" to="/profil-bisnis">
              <span className="quick-action-left">
                <DashIcon name="store" size={16} />
                <span>Lengkapi profil bisnis</span>
              </span>
              <span className="quick-action-arrow" aria-hidden="true">→</span>
            </Link>
            <Link className="quick-action" to="/katalog">
              <span className="quick-action-left">
                <DashIcon name="catalog" size={16} />
                <span>Tambah produk/layanan</span>
              </span>
              <span className="quick-action-arrow" aria-hidden="true">→</span>
            </Link>
            <Link className="quick-action" to="/invoice">
              <span className="quick-action-left">
                <DashIcon name="invoice" size={16} />
                <span>Buat invoice pertama</span>
              </span>
              <span className="quick-action-arrow" aria-hidden="true">→</span>
            </Link>
            <Link className="quick-action" to="/verifikasi">
              <span className="quick-action-left">
                <DashIcon name="verify" size={16} />
                <span>Ajukan verifikasi bisnis</span>
              </span>
              <span className="quick-action-arrow" aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
        <div className="card card-pad">
          <div className="spread" style={{ marginBottom: 6 }}>
            <h3 className="card-title" style={{ margin: 0 }}>Invoice terbaru</h3>
            <Link to="/invoice" className="small" style={{ fontWeight: 700 }}>
              Lihat semua →
            </Link>
          </div>
          <p className="card-sub">Aktivitas invoice terakhir di workspace ini.</p>
          {invoices.loading ? (
            <p className="muted">Memuat...</p>
          ) : inv.length === 0 ? (
            <div className="empty">
              <h3>Belum ada invoice</h3>
              <p>Buat invoice untuk mulai menagih pelanggan.</p>
            </div>
          ) : (
            <ul className="list">
              {inv.slice(0, 5).map((i: any) => (
                <li key={i.id} className="spread">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className="mono" style={{ fontWeight: 700, color: "var(--brand-dark)" }}>
                        {i.invoiceNumber ?? "(draft)"}
                      </span>
                      <span style={{ fontWeight: 700 }}>{i.customerName}</span>
                    </div>
                    <div className="small muted" style={{ marginTop: 3 }}>
                      Jatuh tempo {String(i.dueDate).slice(0, 10)}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                    <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                      {formatIDR(i.totalMinor)}
                    </span>
                    <StatusBadge status={i.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function BusinessPage({ ws }: { ws: Workspace }) {
  const { data, loading, error, reload, setData } = useAsync<any>(
    () => api(`/api/workspaces/${ws.workspaceId}/business`),
    [ws.workspaceId],
  );
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<{ url: string; qrDataUrl: string } | null>(null);
  const set = (k: string, v: any) => setData((d: any) => ({ ...d, [k]: v }));

  const socialDefaultsFromSlug = (slug: string) => {
    const s = (slug || "").trim().toLowerCase();
    if (!s) {
      return { instagram: "", facebook: "", tiktok: "", linkedin: "", threads: "" };
    }
    return {
      instagram: `@${s}`,
      facebook: `https://facebook.com/${s}`,
      tiktok: `@${s}`,
      linkedin: `https://linkedin.com/company/${s}`,
      threads: `@${s}`,
    };
  };

  type RegionItem = { code: string; name: string };
  const [provinces, setProvinces] = useState<RegionItem[]>([]);
  const [regencies, setRegencies] = useState<RegionItem[]>([]);
  const [districts, setDistricts] = useState<RegionItem[]>([]);
  const [villages, setVillages] = useState<RegionItem[]>([]);
  const [geocodeBusy, setGeocodeBusy] = useState(false);
  const [geocodeStatus, setGeocodeStatus] = useState("");
  const [mapsManual, setMapsManual] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<RegionItem[]>("/api/public/regions/provinces")
      .then((list) => {
        if (!cancelled) setProvinces(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedProvinceCode = useMemo(() => {
    const val = (data?.province || "").trim().toLowerCase();
    return provinces.find((p) => p.name.toLowerCase() === val)?.code ?? "";
  }, [provinces, data?.province]);

  useEffect(() => {
    if (!selectedProvinceCode) {
      setRegencies([]);
      return;
    }
    let cancelled = false;
    api<RegionItem[]>(`/api/public/regions/regencies/${selectedProvinceCode}`)
      .then((list) => {
        if (!cancelled) setRegencies(list);
      })
      .catch(() => {
        if (!cancelled) setRegencies([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProvinceCode]);

  const selectedRegencyCode = useMemo(() => {
    const val = (data?.regency || "").trim().toLowerCase();
    return regencies.find((r) => r.name.toLowerCase() === val)?.code ?? "";
  }, [regencies, data?.regency]);

  useEffect(() => {
    if (!selectedRegencyCode) {
      setDistricts([]);
      return;
    }
    let cancelled = false;
    api<RegionItem[]>(`/api/public/regions/districts/${selectedRegencyCode}`)
      .then((list) => {
        if (!cancelled) setDistricts(list);
      })
      .catch(() => {
        if (!cancelled) setDistricts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRegencyCode]);

  const selectedDistrictCode = useMemo(() => {
    const val = (data?.district || "").trim().toLowerCase();
    return districts.find((d) => d.name.toLowerCase() === val)?.code ?? "";
  }, [districts, data?.district]);

  useEffect(() => {
    if (!selectedDistrictCode) {
      setVillages([]);
      return;
    }
    let cancelled = false;
    api<RegionItem[]>(`/api/public/regions/villages/${selectedDistrictCode}`)
      .then((list) => {
        if (!cancelled) setVillages(list);
      })
      .catch(() => {
        if (!cancelled) setVillages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDistrictCode]);

  const fullAddressForGeocode = useMemo(() => {
    if (!data) return "";
    return [data.address, data.village, data.district, data.regency, data.province]
      .map((v: string) => (v || "").trim())
      .filter(Boolean)
      .join(", ");
  }, [data?.address, data?.village, data?.district, data?.regency, data?.province]);

  const runGeocode = async (queryText: string) => {
    if (queryText.length < 4) return;
    setGeocodeBusy(true);
    setGeocodeStatus("Mencari koordinat...");
    try {
      const res = await api<{
        lat: number | null;
        lon: number | null;
        displayName: string;
        googleMapsUrl: string;
      }>(`/api/workspaces/${ws.workspaceId}/business/geocode?q=${encodeURIComponent(queryText)}`);
      setData((d: any) => (d ? { ...d, googleMapsUrl: res.googleMapsUrl } : d));
      setGeocodeStatus(
        res.lat !== null
          ? `Koordinat ditemukan (${res.lat.toFixed(5)}, ${res.lon?.toFixed(5)})`
          : "Tautan Google Maps dibuat dari alamat.",
      );
    } catch {
      setGeocodeStatus("");
    } finally {
      setGeocodeBusy(false);
    }
  };

  const detectBrowserLocation = async () => {
    if (!("geolocation" in navigator)) {
      setGeocodeStatus("Browser tidak mendukung deteksi lokasi.");
      return;
    }
    setGeocodeBusy(true);
    setGeocodeStatus("Mendeteksi lokasi browser...");
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000,
        });
      });
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      const res = await api<{
        lat: number;
        lon: number;
        displayName: string;
        address?: Record<string, string>;
        googleMapsUrl: string;
      }>(
        `/api/workspaces/${ws.workspaceId}/business/reverse-geocode?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`,
      );
      setData((d: any) => {
        if (!d) return d;
        const next = { ...d, googleMapsUrl: res.googleMapsUrl };
        if (!String(d.address || "").trim() && res.displayName) {
          next.address = res.displayName;
        }
        return next;
      });
      setMapsManual(true);
      setGeocodeStatus(
        res.displayName
          ? `Lokasi terdeteksi (${lat.toFixed(5)}, ${lon.toFixed(5)})`
          : `Koordinat terdeteksi (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
      );
    } catch (err: any) {
      const code = err?.code;
      if (code === 1) setGeocodeStatus("Izin lokasi ditolak. Izinkan akses lokasi di browser.");
      else setGeocodeStatus("Gagal mendeteksi lokasi. Coba isi alamat manual.");
    } finally {
      setGeocodeBusy(false);
    }
  };

  const prevAddressRef = useRef<string | null>(null);
  useEffect(() => {
    prevAddressRef.current = null;
  }, [ws.workspaceId]);

  useEffect(() => {
    if (!data) return;
    if (prevAddressRef.current === null) {
      prevAddressRef.current = fullAddressForGeocode;
      // Only auto-geocode on initial load if no Google Maps URL is saved yet
      if ((data.googleMapsUrl || "").trim()) return;
    } else if (prevAddressRef.current === fullAddressForGeocode) {
      return;
    } else {
      prevAddressRef.current = fullAddressForGeocode;
    }
    if (mapsManual) return;
    const hasRegionOrAddress = Boolean((data.address || "").trim() || (data.regency || "").trim());
    if (!hasRegionOrAddress || fullAddressForGeocode.length < 4) return;
    const timer = window.setTimeout(() => {
      void runGeocode(fullAddressForGeocode);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [fullAddressForGeocode, mapsManual, ws.workspaceId, data?.googleMapsUrl]);
  const schedule: OpeningHoursSchedule =
    data?.openingHoursSchedule ?? createDefaultOpeningHoursSchedule();
  const updateSchedule = (next: OpeningHoursSchedule) => {
    setData((d: any) => ({
      ...d,
      openingHoursSchedule: next,
      openingHours: formatOpeningHoursSchedule(next),
    }));
  };
  const toggleDay = (day: OperatingDayKey) => {
    const cur = schedule[day];
    updateSchedule({
      ...schedule,
      [day]: {
        isOpen: !cur.isOpen,
        slots: cur.slots?.length ? cur.slots : [{ open: "08:00", close: "17:00" }],
      },
    });
  };
  const updateSlot = (day: OperatingDayKey, idx: number, field: "open" | "close", val: string) => {
    const cur = schedule[day];
    const nextSlots = cur.slots.map((s, i) => (i === idx ? { ...s, [field]: val } : s));
    updateSchedule({ ...schedule, [day]: { ...cur, slots: nextSlots } });
  };
  const addSlot = (day: OperatingDayKey) => {
    const cur = schedule[day];
    if (cur.slots.length >= 6) return;
    updateSchedule({
      ...schedule,
      [day]: { ...cur, slots: [...cur.slots, { open: "13:00", close: "17:00" }] },
    });
  };
  const removeSlot = (day: OperatingDayKey, idx: number) => {
    const cur = schedule[day];
    if (cur.slots.length <= 1) return;
    updateSchedule({
      ...schedule,
      [day]: { ...cur, slots: cur.slots.filter((_, i) => i !== idx) },
    });
  };
  const applyPreset = (preset: "weekdays" | "everyday" | "copy_mon") => {
    if (preset === "weekdays") {
      const next = { ...schedule };
      for (const d of OPERATING_DAYS) {
        const isWeekday = !["sat", "sun"].includes(d.key);
        next[d.key] = {
          isOpen: isWeekday,
          slots: next[d.key]?.slots?.length ? next[d.key].slots : [{ open: "08:00", close: "17:00" }],
        };
      }
      updateSchedule(next);
    } else if (preset === "everyday") {
      const next = { ...schedule };
      for (const d of OPERATING_DAYS) {
        next[d.key] = {
          isOpen: true,
          slots: next[d.key]?.slots?.length ? next[d.key].slots : [{ open: "08:00", close: "17:00" }],
        };
      }
      updateSchedule(next);
    } else {
      const monSlots = schedule.mon?.slots?.length ? schedule.mon.slots : [{ open: "08:00", close: "17:00" }];
      const next = { ...schedule };
      for (const d of OPERATING_DAYS) {
        if (next[d.key]?.isOpen) {
          next[d.key] = { isOpen: true, slots: monSlots.map((s) => ({ ...s })) };
        }
      }
      updateSchedule(next);
    }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const activeSchedule = data.openingHoursSchedule ?? schedule;
    const payload = {
      ...data,
      tagline: data.tagline ?? "",
      description: data.description ?? "",
      category: data.category ?? "",
      province: data.province ?? "",
      regency: data.regency ?? "",
      district: data.district ?? "",
      village: data.village ?? "",
      googleMapsUrl: data.googleMapsUrl ?? "",
      location:
        [data.regency, data.province].filter((v: string) => v && v.trim()).join(", ") ||
        data.location ||
        "",
      openingHours: formatOpeningHoursSchedule(activeSchedule),
      openingHoursSchedule: activeSchedule,
      whatsapp: data.whatsapp ?? "",
      phone: data.phone ?? "",
      email: data.email ?? "",
      website: data.website ?? "",
      instagram: data.instagram ?? "",
      facebook: data.facebook ?? "",
      tiktok: data.tiktok ?? "",
      linkedin: data.linkedin ?? "",
      threads: data.threads ?? "",
      address: data.address ?? "",
      isPublished: Boolean(data.isPublished),
    };
    const check = businessProfileSchema.safeParse(payload);
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Data profil bisnis tidak valid.");
      return;
    }
    setBusy(true);
    try {
      const saved = await api(`/api/workspaces/${ws.workspaceId}/business`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setData(saved);
      toast.success("Profil bisnis disimpan.");
    } catch (e) {
      toast.error(getError(e));
    } finally {
      setBusy(false);
    }
  };
  const upload = async (kind: "logo" | "cover", file: File) => {
    try {
      const optimized = await optimizeImageFile(file, kind);
      const fd = new FormData();
      fd.append("file", optimized);
      const saved = await api(`/api/workspaces/${ws.workspaceId}/business/${kind}`, {
        method: "POST",
        body: fd,
      });
      setData(saved);
      toast.success(`${kind === "logo" ? "Logo" : "Cover"} diperbarui.`);
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const uploadGallery = async (file: File) => {
    try {
      const optimized = await optimizeImageFile(file, "gallery");
      const fd = new FormData();
      fd.append("file", optimized);
      const saved = await api(`/api/workspaces/${ws.workspaceId}/business/gallery`, {
        method: "POST",
        body: fd,
      });
      setData(saved);
      toast.success("Foto galeri ditambahkan.");
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const removeGallery = async (key: string) => {
    try {
      const saved = await api(
        `/api/workspaces/${ws.workspaceId}/business/gallery?key=${encodeURIComponent(key)}`,
        { method: "DELETE" },
      );
      setData(saved);
      toast.success("Foto galeri dihapus.");
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const togglePublish = async () => {
    if (!data) return;
    try {
      const saved = await api(
        `/api/workspaces/${ws.workspaceId}/business/${data.isPublished ? "unpublish" : "publish"}`,
        { method: "POST" },
      );
      setData(saved);
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const [inlineQr, setInlineQr] = useState<{ url: string; qrDataUrl: string } | null>(null);
  const loadQr = async () => {
    if (inlineQr) {
      setQr(inlineQr);
      return;
    }
    try {
      const res = await api<{ url: string; qrDataUrl: string }>(
        `/api/workspaces/${ws.workspaceId}/business/qr`,
      );
      setInlineQr(res);
      setQr(res);
    } catch (e) {
      toast.error(getError(e));
    }
  };
  useEffect(() => {
    if (!qr) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQr(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [qr]);
  useEffect(() => {
    if (!data?.slug) return;
    let cancelled = false;
    setInlineQr(null);
    api<{ url: string; qrDataUrl: string }>(`/api/workspaces/${ws.workspaceId}/business/qr`)
      .then((res) => {
        if (!cancelled) setInlineQr(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ws.workspaceId, data?.slug]);

  if (loading) return <p>Memuat profil...</p>;
  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return null;
  const publicUrl = `${PUBLIC_APP_URL}/${data.slug}`;
  const descLen = (data.description || "").trim().length;
  const waDigits = normalizeLocalPhone(data.whatsapp || "");
  const waLinkDigits = toWhatsAppDigits(data.whatsapp || "");
  const displayLocation =
    [data.regency, data.province].filter((v: string) => v && v.trim()).join(", ") ||
    data.location ||
    "";
  const mapsSearchUrl = buildGoogleMapsLink(data) ?? "";
  const mapsEmbedUrl = buildGoogleMapsEmbedUrl(data) ?? "";
  const effectiveOpeningHours = data.openingHoursSchedule
    ? formatOpeningHoursSchedule(data.openingHoursSchedule)
    : data.openingHours || "";
  const checks = [
    { label: "Nama & slug unik terisi", ok: (data.name || "").trim().length > 2 && (data.slug || "").trim().length > 2 },
    { label: "Tagline & deskripsi jelas", ok: !!(data.tagline || "").trim() && descLen >= 30 },
    { label: "Kategori & wilayah lengkap", ok: !!(data.category || "").trim() && !!(data.province || "").trim() && !!(data.regency || "").trim() },
    { label: "Jam operasional tercantum", ok: !!effectiveOpeningHours.trim() },
    { label: "WhatsApp siap dihubungi", ok: waDigits.length >= 10 },
    { label: "Alamat lengkap", ok: (data.address || "").trim().length > 8 },
    { label: "Foto sampul terpasang", ok: !!data.coverUrl },
    { label: "Logo terpasang", ok: !!data.logoUrl },
  ];
  const score = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100);
  const shortUrl = `tandausaha.id/${data.slug || "nama-usaha"}`;

  return (
    <div className="stack rise">
      <div className="page-header">
        <div>
          <h2>Profil bisnis</h2>
          <p>Kelola identitas publik usaha Anda. Perubahan langsung terlihat di pratinjau.</p>
        </div>
        <div className="btn-row">
          <button className="btn btn-secondary" type="button" onClick={togglePublish}>
            {data.isPublished ? "Jadikan draft" : "Publikasikan"}
          </button>
          <button className="btn btn-secondary" type="button" onClick={loadQr}>
            Lihat QR
          </button>
          <a
            className="btn btn-secondary"
            style={{ background: "var(--navy)", color: "#fff", borderColor: "var(--navy)" }}
            href={publicUrl}
            target="_blank"
            rel="noreferrer"
          >
            Preview publik
          </a>
        </div>
      </div>

      <div className="biz-layout">
        {/* Form column */}
        <div className="stack">
          {/* Top media & QR card: Logo, Cover, QR Code */}
          <div className="card card-pad">
            <div className="spread" style={{ marginBottom: 14 }}>
              <div>
                <h3 className="card-title" style={{ margin: 0 }}>Media &amp; QR Profil</h3>
                <p className="small muted" style={{ margin: "2px 0 0" }}>
                  JPG, PNG, atau WEBP (maks 5MB) · QR mengarah ke <span className="mono">{shortUrl}</span>
                </p>
              </div>
            </div>

            <div className="biz-media-grid">
              {/* Logo */}
              <div className="biz-media-slot">
                <div className="biz-media-head">
                  {data.logoUrl ? (
                    <img
                      src={data.logoUrl}
                      alt={`Logo ${data.name || "usaha"}`}
                      className="biz-media-thumb biz-media-thumb--logo"
                    />
                  ) : (
                    <div className="biz-media-thumb biz-media-thumb--logo biz-media-thumb--placeholder" aria-hidden="true">
                      {(data.name?.trim()[0] || "T").toUpperCase()}
                    </div>
                  )}
                  <div className="biz-media-meta">
                    <div className="biz-media-title">Logo</div>
                    <div className="small muted">Maks 1MB · min 128×128 px</div>
                  </div>
                </div>
                <label className="btn btn-secondary btn-sm" style={{ width: "100%", cursor: "pointer" }}>
                  {data.logoUrl ? "Ganti logo" : "Unggah logo"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void upload("logo", f);
                    }}
                  />
                </label>
              </div>

              {/* Cover */}
              <div className="biz-media-slot">
                <div className="biz-media-head">
                  {data.coverUrl ? (
                    <img
                      src={data.coverUrl}
                      alt={`Cover ${data.name || "usaha"}`}
                      className="biz-media-thumb biz-media-thumb--cover"
                    />
                  ) : (
                    <div className="biz-media-thumb biz-media-thumb--cover biz-media-thumb--cover-placeholder" aria-hidden="true" />
                  )}
                  <div className="biz-media-meta">
                    <div className="biz-media-title">Cover</div>
                    <div className="small muted">Maks 1MB · min 600×200 px (lanskap)</div>
                  </div>
                </div>
                <label className="btn btn-secondary btn-sm" style={{ width: "100%", cursor: "pointer" }}>
                  {data.coverUrl ? "Ganti cover" : "Unggah cover"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void upload("cover", f);
                    }}
                  />
                </label>
              </div>

              {/* QR Code */}
              <div className="biz-media-slot">
                <div className="biz-media-head">
                  {inlineQr ? (
                    <img
                      src={inlineQr.qrDataUrl}
                      alt="QR Code"
                      className="biz-media-thumb biz-media-thumb--qr"
                    />
                  ) : (
                    <div className="biz-media-thumb biz-media-thumb--qr biz-media-thumb--qr-placeholder">
                      QR
                    </div>
                  )}
                  <div className="biz-media-meta">
                    <div className="biz-media-title">QR Code</div>
                    <div className="small muted">Siap cetak</div>
                  </div>
                </div>
                <div className="btn-row" style={{ gap: 8 }}>
                  {inlineQr && (
                    <a
                      className="btn btn-secondary btn-sm"
                      style={{ flex: 1 }}
                      href={inlineQr.qrDataUrl}
                      download={`qr-${data.slug}.${inlineQr.qrDataUrl.startsWith("data:image/svg+xml") ? "svg" : "png"}`}
                    >
                      Unduh
                    </a>
                  )}
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1 }}
                    type="button"
                    onClick={loadQr}
                  >
                    Perbesar
                  </button>
                </div>
              </div>
            </div>

            {/* Galeri (maks 3 foto) */}
            <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 10 }}>
                <div>
                  <div className="biz-media-title">Galeri usaha</div>
                  <div className="small muted">
                    Maks 3 foto · 1MB · min 300×225 px. Ditampilkan di atas katalog pada halaman publik.
                  </div>
                </div>
                {(data.galleryImages?.length ?? 0) < 3 && (
                  <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer", flexShrink: 0 }}>
                    Tambah foto ({data.galleryImages?.length ?? 0}/3)
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void uploadGallery(f);
                      }}
                    />
                  </label>
                )}
              </div>
              {(data.galleryImages?.length ?? 0) > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 12 }}>
                  {(data.galleryImages as Array<{ key: string; url: string | null }>).map((img, idx) => (
                    <div key={img.key} className="stack" style={{ gap: 6 }}>
                      {img.url ? (
                        <img
                          src={img.url}
                          alt={`Galeri ${data.name || "usaha"} ${idx + 1}`}
                          style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 10, border: "1px solid var(--line)" }}
                        />
                      ) : (
                        <div style={{ width: "100%", aspectRatio: "4 / 3", borderRadius: 10, background: "var(--surface-2)" }} />
                      )}
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void removeGallery(img.key)}
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <form onSubmit={save} className="stack">
            <div className="card card-pad">
              <h3 className="card-title">Informasi utama</h3>
              <p className="card-sub">Identitas yang muncul di halaman publik dan hasil pencarian.</p>
              <div className="form-grid">
                <Field label="Nama bisnis">
                  <input
                    value={data.name || ""}
                    onChange={(e) => set("name", e.target.value)}
                    placeholder="cth. Kopi Nusantara"
                    minLength={2}
                    maxLength={120}
                    required
                  />
                </Field>
                <Field label="Slug URL" hint={`URL publik: ${publicUrl}`}>
                  <input
                    className="mono"
                    value={data.slug || ""}
                    onChange={(e) => {
                      const nextSlug = e.target.value;
                      setData((d: any) => {
                        if (!d) return d;
                        const prev = (d.slug || "").trim().toLowerCase();
                        const next = nextSlug.trim().toLowerCase();
                        const prevDefs = socialDefaultsFromSlug(prev);
                        const nextDefs = socialDefaultsFromSlug(next);
                        const patch: any = { ...d, slug: nextSlug };
                        (["instagram", "facebook", "tiktok", "linkedin", "threads"] as const).forEach((k) => {
                          const cur = String(d[k] || "").trim();
                          if (!cur || (prev && cur === prevDefs[k])) {
                            patch[k] = nextDefs[k] || "";
                          }
                        });
                        return patch;
                      });
                    }}
                    placeholder="nama-usaha-anda"
                    minLength={3}
                    maxLength={63}
                    pattern="[a-z0-9-]+"
                    title="Hanya huruf kecil, angka, dan tanda hubung (-)"
                    required
                  />
                </Field>
                <Field label="Kategori">
                  <select
                    value={data.category || ""}
                    onChange={(e) => set("category", e.target.value)}
                  >
                    <option value="">Pilih kategori usaha...</option>
                    {BUSINESS_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    {data.category &&
                      !(BUSINESS_CATEGORIES as readonly string[]).includes(data.category) && (
                        <option value={data.category}>{data.category}</option>
                      )}
                  </select>
                </Field>
                <Field label="Tagline" hint="Slogan singkat yang merangkum nilai usaha Anda.">
                  <input
                    value={data.tagline || ""}
                    onChange={(e) => set("tagline", e.target.value)}
                    placeholder="cth. Kopi pilihan Nusantara sejak 2018"
                    maxLength={160}
                  />
                </Field>
              </div>
              <div className="stack" style={{ gap: 14, marginTop: 14 }}>
                <Field
                  label={`Deskripsi (${descLen}/160 karakter)`}
                  hint="Kalimat pertama dibaca pelanggan dan mesin pencari sebelum menghubungi Anda."
                >
                  <textarea
                    rows={3}
                    value={data.description || ""}
                    onChange={(e) => set("description", e.target.value)}
                    placeholder="Jelaskan usaha Anda dalam satu-dua kalimat yang membuat pelanggan yakin."
                    maxLength={2000}
                  />
                </Field>
              </div>
            </div>

            <div className="card card-pad">
              <h3 className="card-title">Alamat &amp; Google Maps</h3>
              <p className="card-sub">Detail wilayah dan titik lokasi agar pelanggan mudah menemukan usaha Anda.</p>
              <div className="form-grid">
                <Field label="Provinsi">
                  <select
                    value={data.province || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMapsManual(false);
                      setData((d: any) => ({
                        ...d,
                        province: val,
                        regency: "",
                        district: "",
                        village: "",
                      }));
                    }}
                  >
                    <option value="">Pilih provinsi...</option>
                    {provinces.map((p) => (
                      <option key={p.code} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                    {data.province &&
                      !provinces.some((p) => p.name.toLowerCase() === data.province.toLowerCase()) && (
                        <option value={data.province}>{data.province}</option>
                      )}
                  </select>
                </Field>
                <Field label="Kabupaten / Kota">
                  <select
                    value={data.regency || ""}
                    disabled={!data.province}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMapsManual(false);
                      setData((d: any) => ({
                        ...d,
                        regency: val,
                        district: "",
                        village: "",
                      }));
                    }}
                  >
                    <option value="">
                      {data.province ? "Pilih kabupaten / kota..." : "Pilih provinsi dahulu"}
                    </option>
                    {regencies.map((r) => (
                      <option key={r.code} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                    {data.regency &&
                      !regencies.some((r) => r.name.toLowerCase() === data.regency.toLowerCase()) && (
                        <option value={data.regency}>{data.regency}</option>
                      )}
                  </select>
                </Field>
                <Field label="Kecamatan">
                  <select
                    value={data.district || ""}
                    disabled={!data.regency}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMapsManual(false);
                      setData((d: any) => ({
                        ...d,
                        district: val,
                        village: "",
                      }));
                    }}
                  >
                    <option value="">
                      {data.regency ? "Pilih kecamatan..." : "Pilih kabupaten / kota dahulu"}
                    </option>
                    {districts.map((d) => (
                      <option key={d.code} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                    {data.district &&
                      !districts.some((d) => d.name.toLowerCase() === data.district.toLowerCase()) && (
                        <option value={data.district}>{data.district}</option>
                      )}
                  </select>
                </Field>
                <Field label="Kelurahan / Desa">
                  <select
                    value={data.village || ""}
                    disabled={!data.district}
                    onChange={(e) => {
                      setMapsManual(false);
                      set("village", e.target.value);
                    }}
                  >
                    <option value="">
                      {data.district ? "Pilih kelurahan / desa..." : "Pilih kecamatan dahulu"}
                    </option>
                    {villages.map((v) => (
                      <option key={v.code} value={v.name}>
                        {v.name}
                      </option>
                    ))}
                    {data.village &&
                      !villages.some((v) => v.name.toLowerCase() === data.village.toLowerCase()) && (
                        <option value={data.village}>{data.village}</option>
                      )}
                  </select>
                </Field>
              </div>
              <div className="stack" style={{ gap: 14, marginTop: 14 }}>
                <Field label="Alamat lengkap (Jalan, No, RT/RW, Kode Pos)">
                  <textarea
                    rows={2}
                    value={data.address || ""}
                    onChange={(e) => {
                      setMapsManual(false);
                      set("address", e.target.value);
                    }}
                    placeholder="cth. Jl. Ir. H. Juanda No. 12, RT 02/RW 05"
                    maxLength={300}
                  />
                </Field>
                <Field
                  label="Link Google Maps"
                  hint={geocodeStatus || "Terisi otomatis dari alamat, atau gunakan deteksi lokasi browser."}
                >
                  <div className="row" style={{ gap: 8, alignItems: "stretch", flexWrap: "wrap" }}>
                    <input
                      type="url"
                      style={{ flex: 1, minWidth: 220 }}
                      value={data.googleMapsUrl || ""}
                      onChange={(e) => {
                        setMapsManual(true);
                        set("googleMapsUrl", e.target.value);
                      }}
                      placeholder="https://www.google.com/maps?q=..."
                      maxLength={500}
                      pattern="https?://.+"
                      title="Link Google Maps harus diawali http:// atau https://"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={geocodeBusy}
                      onClick={() => {
                        void detectBrowserLocation();
                      }}
                    >
                      {geocodeBusy ? "Mendeteksi..." : "Deteksi lokasi"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={geocodeBusy || fullAddressForGeocode.length < 4}
                      onClick={() => {
                        setMapsManual(false);
                        void runGeocode(fullAddressForGeocode);
                      }}
                    >
                      {geocodeBusy ? "Mencari..." : "Auto-isi"}
                    </button>
                    {mapsSearchUrl && (
                      <a
                        className="btn btn-secondary btn-sm"
                        href={mapsSearchUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Buka Maps
                      </a>
                    )}
                  </div>
                </Field>
                {mapsEmbedUrl && (
                  <div style={{ borderRadius: 12, overflow: "hidden", border: "1px solid var(--line)" }}>
                    <iframe
                      title="Pratinjau Google Maps"
                      src={mapsEmbedUrl}
                      width="100%"
                      height="220"
                      style={{ border: 0, display: "block" }}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="card card-pad">
              <h3 className="card-title">Jam operasional</h3>
              <p className="card-sub">Pilih hari buka dan tambahkan satu atau beberapa sesi jam operasional per hari.</p>
              <div className="oh-toolbar">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => applyPreset("weekdays")}
                >
                  Senin–Jumat
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => applyPreset("everyday")}
                >
                  Setiap Hari
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => applyPreset("copy_mon")}
                >
                  Samakan jam Senin
                </button>
              </div>
              <div className="oh-list">
                {OPERATING_DAYS.map((day) => {
                  const dayCfg = schedule[day.key] ?? { isOpen: false, slots: [{ open: "08:00", close: "17:00" }] };
                  return (
                    <div
                      key={day.key}
                      className={`oh-row ${dayCfg.isOpen ? "oh-row--open" : ""}`}
                    >
                      <label className="oh-day">
                        <input
                          type="checkbox"
                          checked={dayCfg.isOpen}
                          onChange={() => toggleDay(day.key)}
                        />
                        <span>{day.label}</span>
                      </label>
                      {!dayCfg.isOpen ? (
                        <span className="oh-closed-label">Tutup</span>
                      ) : (
                        <div className="oh-slots">
                          {dayCfg.slots.map((slot, idx) => (
                            <div key={idx} className="oh-slot">
                              <select
                                className="tu-select"
                                aria-label={`${day.label} buka ${idx + 1}`}
                                value={slot.open}
                                onChange={(e) => updateSlot(day.key, idx, "open", e.target.value)}
                              >
                                {OPERATING_TIME_OPTIONS.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                              <span className="small muted">–</span>
                              <select
                                className="tu-select"
                                aria-label={`${day.label} tutup ${idx + 1}`}
                                value={slot.close}
                                onChange={(e) => updateSlot(day.key, idx, "close", e.target.value)}
                              >
                                {OPERATING_TIME_OPTIONS.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                              {dayCfg.slots.length > 1 && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => removeSlot(day.key, idx)}
                                  aria-label={`Hapus sesi ${idx + 1}`}
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {dayCfg.isOpen && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => addSlot(day.key)}
                          disabled={dayCfg.slots.length >= 6}
                        >
                          + Tambah jam
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="oh-summary">
                <strong>Ringkasan:</strong> {effectiveOpeningHours || "Belum diatur"}
              </div>
            </div>

            <div className="card card-pad">
              <h3 className="card-title">Kontak &amp; sosial media</h3>
              <p className="card-sub">
                Pastikan pelanggan mudah menghubungi Anda lewat WhatsApp atau saluran lain.
              </p>
              <div className="form-grid">
                <Field label="WhatsApp" hint="Format lokal, diawali 08 (contoh: 08123456789).">
                  <input
                    type="tel"
                    className="mono"
                    value={data.whatsapp || ""}
                    onChange={(e) => set("whatsapp", e.target.value)}
                    onBlur={(e) => {
                      const norm = normalizeLocalPhone(e.target.value);
                      if (norm && norm !== e.target.value) set("whatsapp", norm);
                    }}
                    placeholder="08123456789"
                    maxLength={30}
                    pattern="0[0-9\s\-]{7,20}"
                    title="Masukkan nomor WhatsApp format lokal diawali 0 (contoh: 08123456789)"
                  />
                </Field>
                <Field label="Telepon">
                  <input
                    type="tel"
                    className="mono"
                    value={data.phone || ""}
                    onChange={(e) => set("phone", e.target.value)}
                    onBlur={(e) => {
                      const norm = normalizeLocalPhone(e.target.value);
                      if (norm && norm !== e.target.value) set("phone", norm);
                    }}
                    placeholder="08123456789 / 0221234567"
                    maxLength={30}
                    pattern="0[0-9\s\-]{7,20}"
                    title="Masukkan nomor telepon format lokal diawali 0 (contoh: 08123456789)"
                  />
                </Field>
                <Field label="Email bisnis">
                  <input
                    type="email"
                    value={data.email || ""}
                    onChange={(e) => set("email", e.target.value)}
                    placeholder="halo@usahaanda.id"
                    maxLength={254}
                  />
                </Field>
                <Field label="Website">
                  <input
                    type="url"
                    value={data.website || ""}
                    onChange={(e) => set("website", e.target.value)}
                    placeholder="https://..."
                    maxLength={300}
                    pattern="https?://.+"
                    title="URL harus diawali http:// atau https://"
                  />
                </Field>
                <Field label="Instagram">
                  <input
                    value={data.instagram || ""}
                    onChange={(e) => set("instagram", e.target.value)}
                    placeholder="@usaha"
                    maxLength={100}
                  />
                </Field>
                <Field label="Facebook">
                  <input
                    value={data.facebook || ""}
                    onChange={(e) => set("facebook", e.target.value)}
                    placeholder="https://facebook.com/..."
                    maxLength={100}
                  />
                </Field>
                <Field label="TikTok">
                  <input
                    value={data.tiktok || ""}
                    onChange={(e) => set("tiktok", e.target.value)}
                    placeholder="@usaha"
                    maxLength={100}
                  />
                </Field>
                <Field label="LinkedIn">
                  <input
                    value={data.linkedin || ""}
                    onChange={(e) => set("linkedin", e.target.value)}
                    placeholder="https://linkedin.com/company/..."
                    maxLength={150}
                  />
                </Field>
                <Field label="Threads">
                  <input
                    value={data.threads || ""}
                    onChange={(e) => set("threads", e.target.value)}
                    placeholder="@usaha"
                    maxLength={100}
                  />
                </Field>
              </div>
              <div className="form-actions" style={{ marginTop: 18, borderTop: "1px solid var(--line)", paddingTop: 18 }}>
                <button className="btn btn-primary" disabled={busy} type="submit">
                  {busy ? "Menyimpan..." : "Simpan profil"}
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Live preview & readiness column */}
        <div className="biz-sticky">
          <div>
            <div className="spread" style={{ marginBottom: 10 }}>
              <span style={{ fontSize: 13.5, fontWeight: 800 }}>Pratinjau langsung</span>
              <span className="biz-live-pill">
                <span className="biz-live-dot" aria-hidden="true" />
                Real-time
              </span>
            </div>
            <div className="biz-preview-card">
              <div className="biz-preview-cover-wrap">
                {data.coverUrl ? (
                  <img src={data.coverUrl} alt={`Sampul ${data.name || "usaha"}`} className="biz-preview-cover" />
                ) : (
                  <div className="biz-preview-cover" />
                )}
                <span className={`biz-preview-status ${data.isPublished ? "biz-preview-status--pub" : "biz-preview-status--draft"}`}>
                  {data.isPublished ? "Terbit" : "Draft"}
                </span>
              </div>
              <div className="biz-preview-body">
                {data.logoUrl ? (
                  <img src={data.logoUrl} alt={`Logo ${data.name || "usaha"}`} className="biz-preview-logo biz-preview-logo--img" />
                ) : (
                  <div className="biz-preview-logo">{(data.name?.trim()[0] || "T").toUpperCase()}</div>
                )}
                <h3 className="biz-preview-title">
                  {data.name || "Nama usaha Anda"}
                </h3>
                {data.tagline && (
                  <p className="small muted" style={{ margin: "2px 0 8px", fontWeight: 600 }}>
                    {data.tagline}
                  </p>
                )}
                <div className="biz-preview-meta">
                  <span className="badge">{data.category || "Kategori"}</span>
                  {displayLocation && <span>{displayLocation}</span>}
                </div>
                {data.description && (
                  <p className="biz-preview-desc">
                    {data.description}
                  </p>
                )}
                <div className="biz-preview-actions">
                  {waLinkDigits && (
                    <a
                      className="btn btn-primary btn-sm"
                      style={{ flex: 1 }}
                      href={`https://wa.me/${waLinkDigits}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Chat WhatsApp
                    </a>
                  )}
                  <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} type="button" onClick={loadQr}>
                    QR Usaha
                  </button>
                </div>
                <div className="biz-preview-url mono muted">
                  {shortUrl}
                </div>
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="row" style={{ gap: 14, flexWrap: "nowrap", alignItems: "center" }}>
              <div style={{ position: "relative", width: 64, height: 64, flexShrink: 0 }}>
                <svg viewBox="0 0 72 72" style={{ width: "100%", height: "100%", transform: "rotate(-90deg)" }}>
                  <circle cx="36" cy="36" r="30" fill="none" stroke="#EEF0FF" strokeWidth="8" />
                  <circle
                    cx="36"
                    cy="36"
                    r="30"
                    fill="none"
                    stroke="url(#tuScoreGrad)"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${(score / 100) * 188.5} 188.5`}
                  />
                  <defs>
                    <linearGradient id="tuScoreGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#4F46E5" />
                      <stop offset="100%" stopColor="#7C3AED" />
                    </linearGradient>
                  </defs>
                </svg>
                <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontWeight: 800, fontSize: 15 }}>
                  {score}%
                </span>
              </div>
              <div style={{ minWidth: 0 }}>
                <h3 className="card-title" style={{ margin: 0, fontSize: 15 }}>Siap ditemukan pelanggan?</h3>
                <p className="small muted" style={{ margin: "3px 0 0", lineHeight: 1.45 }}>
                  {score === 100 ? "Profil lengkap & siap meyakinkan pelanggan." : "Lengkapi item di bawah agar makin kredibel."}
                </p>
              </div>
            </div>
            <ul className="biz-checklist">
              {checks.map((c) => (
                <li key={c.label}>
                  <span className={`biz-check-dot ${c.ok ? "biz-check-dot--ok" : "biz-check-dot--todo"}`} aria-hidden="true">
                    {c.ok ? "✓" : ""}
                  </span>
                  <span style={{ fontWeight: 600, color: c.ok ? "var(--ink)" : "var(--muted)" }}>{c.label}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card card-pad">
            <div className="spread" style={{ gap: 8 }}>
              <h3 className="card-title" style={{ margin: 0, fontSize: 14.5 }}>Cuplikan hasil pencarian</h3>
              <span className="small muted">Google</span>
            </div>
            <div className="seo-snippet">
              <div className="seo-snippet-url mono muted">
                {shortUrl}
              </div>
              <div className="seo-snippet-title">
                {data.name || "Nama usaha"} - {data.category || "Usaha lokal"} di {(displayLocation || "Indonesia").split(",")[0]} | TandaUsaha
              </div>
              <p className="seo-snippet-desc">
                {data.tagline ? `${data.tagline}. ` : ""}
                {data.description || "Profil bisnis online di TandaUsaha."}
                {effectiveOpeningHours ? ` Buka ${effectiveOpeningHours.replace(/\.$/, "")}.` : ""}
              </p>
            </div>
          </div>
        </div>
      </div>

      {qr && (
        <div
          className="qr-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="QR Code profil"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQr(null);
          }}
        >
          <div className="qr-modal rise">
            <div className="qr-modal-head">
              <h3 className="card-title" style={{ margin: 0 }}>QR Code profil</h3>
              <button className="qr-modal-close" type="button" onClick={() => setQr(null)} aria-label="Tutup QR">
                ✕
              </button>
            </div>
            <img
              className="qr-modal-img"
              src={qr.qrDataUrl}
              alt="QR profil"
            />
            <p className="small muted" style={{ margin: "0 0 8px" }}>
              Scan atau arahkan pelanggan ke:
            </p>
            <div className="qr-modal-url mono">{qr.url}</div>
            <div className="qr-modal-actions">
              <a
                className="btn btn-primary"
                href={qr.qrDataUrl}
                download={`qr-${data.slug}.${qr.qrDataUrl.startsWith("data:image/svg+xml") ? "svg" : "png"}`}
              >
                Unduh QR
              </a>
              <button className="btn btn-secondary" type="button" onClick={() => setQr(null)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CatalogPage({ ws }: { ws: Workspace }) {
  const { data, loading, error, reload } = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/catalog`),
    [ws.workspaceId],
  );
  const [form, setForm] = useState<any>({
    name: "",
    description: "",
    priceMinor: "",
    isActive: true,
  });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: form.name,
      description: form.description,
      priceMinor: form.priceMinor === "" ? null : Number(form.priceMinor),
      isActive: !!form.isActive,
    };
    const check = catalogItemSchema.safeParse(payload);
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Data item katalog tidak valid.");
      return;
    }
    try {
      await api(`/api/workspaces/${ws.workspaceId}/catalog`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setForm({ name: "", description: "", priceMinor: "", isActive: true });
      toast.success("Item ditambahkan.");
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const remove = async (id: string) => {
    if (!confirm("Hapus item ini?")) return;
    await api(`/api/workspaces/${ws.workspaceId}/catalog/${id}`, { method: "DELETE" });
    await reload();
  };
  const uploadImage = async (id: string, file: File) => {
    try {
      const optimized = await optimizeImageFile(file, "catalog");
      const fd = new FormData();
      fd.append("file", optimized);
      await api(`/api/workspaces/${ws.workspaceId}/catalog/${id}/image`, {
        method: "POST",
        body: fd,
      });
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Katalog</h2>
          <p>Produk dan layanan yang tampil di halaman publik.</p>
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Tambah item</h3>
          <form onSubmit={save}>
            <Field label="Nama">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Nama produk atau jasa"
                minLength={2}
                maxLength={120}
                required
              />
            </Field>
            <Field label="Deskripsi">
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Deskripsi singkat (opsional)"
                maxLength={1000}
              />
            </Field>
            <Field label="Harga (Rupiah, opsional)">
              <input
                type="number"
                min={0}
                max={2000000000}
                step={1}
                value={form.priceMinor}
                onChange={(e) => setForm({ ...form, priceMinor: e.target.value })}
                placeholder="Contoh: 25000"
              />
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary">Tambah</button>
            </div>
          </form>
        </div>
        <div className="card card-pad">
          <div className="spread" style={{ marginBottom: 14 }}>
            <h3 className="card-title" style={{ margin: 0 }}>Daftar item</h3>
            {!loading && !error && (data ?? []).length > 0 && (
              <span className="badge badge-gray">{(data ?? []).length} item</span>
            )}
          </div>
          {loading ? (
            <p className="muted">Memuat...</p>
          ) : error ? (
            <div className="alert alert-error">{error}</div>
          ) : (data ?? []).length === 0 ? (
            <div className="empty">
              <h3>Belum ada item</h3>
              <p className="small muted">Tambahkan produk atau layanan agar muncul di halaman publik.</p>
            </div>
          ) : (
            <ul className="list">
              {(data ?? []).map((item: any) => (
                <li key={item.id}>
                  <div className="spread">
                    <div style={{ display: "flex", gap: 12, alignItems: "center", minWidth: 0 }}>
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          style={{
                            width: 48,
                            height: 48,
                            objectFit: "cover",
                            borderRadius: 12,
                            border: "1px solid var(--line)",
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 12,
                            background: "var(--brand-soft)",
                            color: "var(--brand-dark)",
                            display: "grid",
                            placeItems: "center",
                            fontWeight: 800,
                            fontSize: 16,
                            flexShrink: 0,
                          }}
                        >
                          {(item.name?.trim()[0] || "P").toUpperCase()}
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{item.name}</div>
                        <div className="small" style={{ fontWeight: 700, color: "var(--brand-dark)", marginTop: 2 }}>
                          {item.priceMinor === null ? "Hubungi untuk harga" : formatIDR(item.priceMinor)}
                        </div>
                      </div>
                    </div>
                    <div className="btn-row" style={{ flexShrink: 0 }}>
                      <label className="btn btn-secondary btn-sm">
                        Foto
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void uploadImage(item.id, f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void remove(item.id)}
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function CustomersPage({ ws }: { ws: Workspace }) {
  const { data, loading, error, reload } = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/customers`),
    [ws.workspaceId],
  );
  const [form, setForm] = useState({ name: "", email: "", phone: "", address: "", notes: "" });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = customerSchema.safeParse(form);
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Data pelanggan tidak valid.");
      return;
    }
    try {
      await api(`/api/workspaces/${ws.workspaceId}/customers`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      setForm({ name: "", email: "", phone: "", address: "", notes: "" });
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const remove = async (id: string) => {
    if (!confirm("Hapus pelanggan?")) return;
    await api(`/api/workspaces/${ws.workspaceId}/customers/${id}`, { method: "DELETE" });
    await reload();
  };
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Pelanggan</h2>
          <p>Data pelanggan untuk invoice dan komunikasi.</p>
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Tambah pelanggan</h3>
          <form onSubmit={save}>
            <Field label="Nama">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Nama pelanggan"
                minLength={2}
                maxLength={120}
                required
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="nama@contoh.id"
                maxLength={254}
              />
            </Field>
            <Field label="Telepon">
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                onBlur={(e) => {
                  const norm = normalizeLocalPhone(e.target.value);
                  if (norm && norm !== e.target.value) setForm({ ...form, phone: norm });
                }}
                placeholder="08123456789"
                maxLength={30}
                pattern="0[0-9\s\-]{7,20}"
                title="Masukkan nomor telepon format lokal diawali 0 (contoh: 08123456789)"
              />
            </Field>
            <Field label="Alamat">
              <textarea
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Alamat pelanggan"
                maxLength={400}
              />
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary">Simpan</button>
            </div>
          </form>
        </div>
        <div className="card card-pad">
          <div className="spread" style={{ marginBottom: 14 }}>
            <h3 className="card-title" style={{ margin: 0 }}>Daftar pelanggan</h3>
            {!loading && !error && (data ?? []).length > 0 && (
              <span className="badge badge-gray">{(data ?? []).length} pelanggan</span>
            )}
          </div>
          {loading ? (
            <p className="muted">Memuat...</p>
          ) : error ? (
            <div className="alert alert-error">{error}</div>
          ) : (data ?? []).length === 0 ? (
            <div className="empty">
              <h3>Belum ada pelanggan</h3>
              <p className="small muted">Simpan data pelanggan untuk mempermudah pembuatan invoice.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Kontak</th>
                    <th style={{ textAlign: "right" }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {(data ?? []).map((c: any) => (
                    <tr key={c.id}>
                      <td style={{ verticalAlign: "middle" }}>
                        <div style={{ fontWeight: 700 }}>{c.name}</div>
                        {c.address && <div className="small muted" style={{ marginTop: 2 }}>{c.address}</div>}
                      </td>
                      <td style={{ verticalAlign: "middle" }}>
                        {c.email && <div className="small" style={{ fontWeight: 600 }}>{c.email}</div>}
                        {c.phone && <div className="small muted mono" style={{ marginTop: 2 }}>{c.phone}</div>}
                        {!c.email && !c.phone && <span className="small muted">-</span>}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap", verticalAlign: "middle" }}>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void remove(c.id)}
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function InvoicesPage({ ws }: { ws: Workspace }) {
  const { data, loading, error, reload } = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/invoices`),
    [ws.workspaceId],
  );
  const customers = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/customers`),
    [ws.workspaceId],
  );
  const business = useAsync<any>(
    () => api(`/api/workspaces/${ws.workspaceId}/business`),
    [ws.workspaceId],
  );
  const [selected, setSelected] = useState<any | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<any>({
    customerId: "",
    customerName: "",
    customerEmail: "",
    customerAddress: "",
    issueDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    discountMinor: 0,
    taxPercent: 11,
    notes: "",
    lines: [{ description: "Layanan", quantity: 1, unitPriceMinor: 0 }],
  });

  const openNew = () => {
    setSelected(null);
    setShowForm(true);
    setForm({
      customerId: "",
      customerName: "",
      customerEmail: "",
      customerAddress: "",
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      discountMinor: 0,
      taxPercent: 11,
      notes: "",
      lines: [{ description: "", quantity: 1, unitPriceMinor: 0 }],
    });
  };
  const openEdit = (inv: any) => {
    setSelected(inv);
    setShowForm(true);
    setForm({
      customerId: inv.customerId || "",
      customerName: inv.customerName,
      customerEmail: inv.customerEmail || "",
      customerAddress: inv.customerAddress || "",
      issueDate: inv.issueDate?.slice(0, 10),
      dueDate: inv.dueDate?.slice(0, 10),
      discountMinor: inv.discountMinor || 0,
      taxPercent: Number(inv.taxPercent || 0),
      notes: inv.notes || "",
      lines: inv.lines?.length
        ? inv.lines.map((l: any) => ({
            description: l.description,
            quantity: l.quantity,
            unitPriceMinor: l.unitPriceMinor,
          }))
        : [{ description: "", quantity: 1, unitPriceMinor: 0 }],
    });
  };
  const setLine = (i: number, k: string, v: any) =>
    setForm((f: any) => ({
      ...f,
      lines: f.lines.map((l: any, idx: number) => (idx === i ? { ...l, [k]: v } : l)),
    }));
  const addLine = () =>
    setForm((f: any) => ({
      ...f,
      lines: [...f.lines, { description: "", quantity: 1, unitPriceMinor: 0 }],
    }));
  const removeLine = (i: number) =>
    setForm((f: any) => ({ ...f, lines: f.lines.filter((_: any, idx: number) => idx !== i) }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...form,
      customerId: form.customerId || null,
      discountMinor: Number(form.discountMinor || 0),
      taxPercent: Number(form.taxPercent || 0),
      lines: form.lines.map((l: any) => ({
        description: l.description,
        quantity: Number(l.quantity),
        unitPriceMinor: Number(l.unitPriceMinor),
      })),
    };
    const check = invoiceSchema.safeParse(payload);
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Data invoice tidak valid.");
      return;
    }
    try {
      if (selected)
        await api(`/api/workspaces/${ws.workspaceId}/invoices/${selected.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      else
        await api(`/api/workspaces/${ws.workspaceId}/invoices`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
      setShowForm(false);
      setSelected(null);
      toast.success("Invoice disimpan.");
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };

  const act = async (id: string, action: string, body?: any) => {
    try {
      await api(`/api/workspaces/${ws.workspaceId}/invoices/${id}/${action}`, {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
      toast.success("Aksi berhasil.");
      await reload();
      if (selected?.id === id) {
        const detail = await api<any>(`/api/workspaces/${ws.workspaceId}/invoices/${id}`);
        setSelected(detail);
      }
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const view = async (id: string) => {
    try {
      setSelected(await api(`/api/workspaces/${ws.workspaceId}/invoices/${id}`));
      setShowForm(false);
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const createLink = async (id: string) => {
    try {
      const r = await api<any>(`/api/workspaces/${ws.workspaceId}/invoices/${id}/public-link`, {
        method: "POST",
      });
      toast.success(`Tautan pelanggan: ${r.url}`);
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const recordPayment = async (id: string) => {
    const amount = prompt("Jumlah bayar (Rupiah, angka saja):");
    if (!amount) return;
    try {
      await api(`/api/workspaces/${ws.workspaceId}/invoices/${id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amountMinor: Number(amount),
          paidAt: new Date().toISOString(),
          method: "transfer",
          note: "",
        }),
      });
      toast.success("Pembayaran dicatat.");
      await reload();
      if (selected?.id === id)
        setSelected(await api(`/api/workspaces/${ws.workspaceId}/invoices/${id}`));
    } catch (e) {
      toast.error(getError(e));
    }
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Invoice</h2>
          <p>Buat, terbitkan, dan lacak invoice pelanggan. Bukan faktur pajak.</p>
        </div>
        <button className="btn btn-primary" onClick={openNew}>
          Buat invoice
        </button>
      </div>

      {showForm && (
        <div className="card card-pad">
          <h3 className="card-title">{selected ? "Edit invoice" : "Invoice baru"}</h3>
          <form onSubmit={save}>
            <div className="form-grid">
              <Field label="Pelanggan (tersimpan)">
                <select
                  value={form.customerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const c = (customers.data ?? []).find((x: any) => x.id === id);
                    setForm({
                      ...form,
                      customerId: id,
                      customerName: c?.name || form.customerName,
                      customerEmail: c?.email || form.customerEmail,
                      customerAddress: c?.address || form.customerAddress,
                    });
                  }}
                >
                  <option value="">-- pilih / isi manual --</option>
                  {(customers.data ?? []).map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Nama pelanggan">
                <input
                  value={form.customerName}
                  onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                  placeholder="Nama pelanggan"
                  minLength={2}
                  maxLength={120}
                  required
                />
              </Field>
              <Field label="Email pelanggan">
                <input
                  type="email"
                  value={form.customerEmail}
                  onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                  placeholder="nama@contoh.id"
                  maxLength={254}
                />
              </Field>
              <Field label="Alamat pelanggan">
                <input
                  value={form.customerAddress}
                  onChange={(e) => setForm({ ...form, customerAddress: e.target.value })}
                  placeholder="Alamat pelanggan"
                  maxLength={400}
                />
              </Field>
              <Field label="Tanggal terbit">
                <input
                  type="date"
                  value={form.issueDate}
                  onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
                  required
                />
              </Field>
              <Field label="Jatuh tempo">
                <input
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  required
                />
              </Field>
              <Field label="Diskon (Rp)">
                <input
                  type="number"
                  min={0}
                  max={2000000000}
                  step={1}
                  value={form.discountMinor}
                  onChange={(e) => setForm({ ...form, discountMinor: e.target.value })}
                />
              </Field>
              <Field label="Pajak (%)">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={form.taxPercent}
                  onChange={(e) => setForm({ ...form, taxPercent: e.target.value })}
                />
              </Field>
            </div>
            <div className="divider" />
            <h4 style={{ margin: "0 0 10px" }}>Item</h4>
            {form.lines.map((line: any, i: number) => (
              <div key={i} className="form-grid" style={{ alignItems: "end", marginBottom: 8 }}>
                <Field label={i === 0 ? "Deskripsi" : ""}>
                  <input
                    value={line.description}
                    onChange={(e) => setLine(i, "description", e.target.value)}
                    placeholder="Nama produk atau jasa"
                    minLength={1}
                    maxLength={300}
                    required
                  />
                </Field>
                <div className="row" style={{ alignItems: "end" }}>
                  <div style={{ flex: 1 }}>
                    <Field label={i === 0 ? "Qty" : ""}>
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        step={1}
                        value={line.quantity}
                        onChange={(e) => setLine(i, "quantity", e.target.value)}
                        required
                      />
                    </Field>
                  </div>
                  <div style={{ flex: 2 }}>
                    <Field label={i === 0 ? "Harga (Rp)" : ""}>
                      <input
                        type="number"
                        min={0}
                        max={2000000000}
                        step={1}
                        value={line.unitPriceMinor}
                        onChange={(e) => setLine(i, "unitPriceMinor", e.target.value)}
                        required
                      />
                    </Field>
                  </div>
                  <div style={{ paddingBottom: 14 }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => removeLine(i)}
                      disabled={form.lines.length === 1}
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              </div>
            ))}
            <button type="button" className="btn btn-secondary btn-sm" onClick={addLine}>
              + Tambah baris
            </button>
            <Field label="Catatan">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Catatan untuk pelanggan (opsional)"
              />
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary" type="submit">
                Simpan
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowForm(false)}
              >
                Batal
              </button>
            </div>
          </form>
        </div>
      )}

      {selected && !showForm && (
        <div className="card card-pad">
          <div className="spread">
            <div>
              <h3 className="card-title">
                {selected.invoiceNumber ?? "(Draft)"} <StatusBadge status={selected.status} />
              </h3>
              <p className="card-sub">
                Untuk {selected.customerName} · Total {formatIDR(selected.totalMinor)} · Sisa{" "}
                {formatIDR(
                  Math.max(0, Number(selected.totalMinor) - Number(selected.amountPaidMinor)),
                )}
              </p>
            </div>
            <div className="btn-row">
              {selected.status === "draft" && (
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => void act(selected.id, "issue")}
                >
                  Terbitkan
                </button>
              )}
              {["issued", "partially_paid", "overdue"].includes(selected.status) && (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => void recordPayment(selected.id)}
                >
                  Catat pembayaran
                </button>
              )}
              {selected.status !== "void" && selected.status !== "paid" && (
                <button className="btn btn-secondary btn-sm" onClick={() => openEdit(selected)}>
                  Edit
                </button>
              )}
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => void act(selected.id, "duplicate")}
              >
                Duplikat
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => void createLink(selected.id)}
              >
                Buat tautan pelanggan
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={pdfBusy}
                onClick={async () => {
                  setPdfBusy(true);
                  try {
                    const { renderInvoicePdfInBrowser } = await import("./lib/invoice-pdf");
                    const bytes = await renderInvoicePdfInBrowser({
                      invoice: selected,
                      business: business.data ?? { name: ws.workspaceName },
                    });
                    const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
                    const url = URL.createObjectURL(blob);
                    const win = window.open(url, "_blank", "noopener,noreferrer");
                    if (!win) {
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `${(selected.invoiceNumber ?? "invoice-draft").replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf`;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                    }
                    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
                  } catch (e) {
                    toast.error(getError(e));
                  } finally {
                    setPdfBusy(false);
                  }
                }}
              >
                {pdfBusy ? "Membuat PDF..." : "PDF"}
              </button>
              {selected.status !== "void" && selected.status !== "draft" && (
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    const reason = prompt("Alasan void (opsional):") ?? "";
                    void act(selected.id, "void", { reason });
                  }}
                >
                  Void
                </button>
              )}
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Deskripsi</th>
                  <th>Qty</th>
                  <th>Harga</th>
                  <th>Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {(selected.lines ?? []).map((l: any) => (
                  <tr key={l.id || l.description}>
                    <td>{l.description}</td>
                    <td>{l.quantity}</td>
                    <td>{formatIDR(l.unitPriceMinor)}</td>
                    <td>{formatIDR(l.lineTotalMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }} className="small muted">
            Catatan: {selected.notes || "-"} · Ini bukan faktur pajak.
          </div>
        </div>
      )}

      <div className="card card-pad">
        <div className="spread" style={{ marginBottom: 14 }}>
          <h3 className="card-title" style={{ margin: 0 }}>Daftar invoice</h3>
          {!loading && !error && (data ?? []).length > 0 && (
            <span className="badge badge-gray">{(data ?? []).length} invoice</span>
          )}
        </div>
        {loading ? (
          <p className="muted">Memuat...</p>
        ) : error ? (
          <div className="alert alert-error">{error}</div>
        ) : (data ?? []).length === 0 ? (
          <div className="empty">
            <h3>Belum ada invoice</h3>
            <p className="small muted">Buat invoice pertama Anda untuk mulai menagih pelanggan.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nomor</th>
                  <th>Pelanggan</th>
                  <th>Jatuh tempo</th>
                  <th style={{ textAlign: "right" }}>Total</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((inv: any) => (
                  <tr key={inv.id}>
                    <td className="mono" style={{ fontWeight: 600, whiteSpace: "nowrap", verticalAlign: "middle" }}>
                      {inv.invoiceNumber ?? "(draft)"}
                    </td>
                    <td style={{ fontWeight: 600, verticalAlign: "middle" }}>
                      {inv.customerName}
                    </td>
                    <td className="muted" style={{ whiteSpace: "nowrap", verticalAlign: "middle" }}>
                      {String(inv.dueDate).slice(0, 10)}
                    </td>
                    <td
                      style={{
                        textAlign: "right",
                        fontWeight: 800,
                        fontVariantNumeric: "tabular-nums",
                        whiteSpace: "nowrap",
                        verticalAlign: "middle",
                      }}
                    >
                      {formatIDR(inv.totalMinor)}
                    </td>
                    <td style={{ whiteSpace: "nowrap", verticalAlign: "middle" }}>
                      <StatusBadge status={inv.status} />
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap", verticalAlign: "middle" }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void view(inv.id)}
                      >
                        Lihat
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function VerificationPage({ ws }: { ws: Workspace }) {
  const { data, loading, error, reload } = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/verification`),
    [ws.workspaceId],
  );
  const [form, setForm] = useState<any>({
    businessLegalName: "",
    businessType: "",
    nib: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    address: "",
    websiteOrSocial: "",
    linkedin: "",
    notes: "",
    declarationAccepted: false,
  });
  const [docFile, setDocFile] = useState<File | null>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const validateVerificationImage = (file: File) => {
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowedTypes.includes(file.type)) {
      toast.error("File harus berupa gambar (JPG, PNG, WEBP, atau GIF).");
      return false;
    }
    if (file.size <= 0 || file.size > 1 * 1024 * 1024) {
      toast.error("Ukuran file maksimal 1 MB.");
      return false;
    }
    return true;
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = verificationRequestSchema.safeParse(form);
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Data verifikasi tidak valid.");
      return;
    }
    if (docFile && !validateVerificationImage(docFile)) {
      return;
    }
    try {
      const created = await api<{ id: string }>(`/api/workspaces/${ws.workspaceId}/verification`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      if (docFile && created?.id) {
        const fd = new FormData();
        fd.append("file", docFile);
        await api(`/api/workspaces/${ws.workspaceId}/verification/${created.id}/documents`, {
          method: "POST",
          body: fd,
        });
      }
      setDocFile(null);
      if (docInputRef.current) docInputRef.current.value = "";
      toast.success("Permintaan verifikasi dikirim. Tim TandaUsaha akan meninjau.");
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const uploadDoc = async (requestId: string, file: File) => {
    if (!validateVerificationImage(file)) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      await api(`/api/workspaces/${ws.workspaceId}/verification/${requestId}/documents`, {
        method: "POST",
        body: fd,
      });
      toast.success("Dokumen diunggah.");
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const latest = (data ?? [])[0];
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Verifikasi bisnis</h2>
          <p>
            Ajukan review informasi bisnis. Ini bukan persetujuan pemerintah atau jaminan legal.
          </p>
        </div>
      </div>
      <div className="alert alert-info">
        <div style={{ fontWeight: 800, marginBottom: 6 }}>Transparansi status verifikasi</div>
        <div style={{ fontWeight: 500, marginBottom: 8 }}>
          Status yang ditampilkan memisahkan secara jelas:
        </div>
        <ol style={{ margin: "0 0 8px", paddingLeft: 20, fontWeight: 500, lineHeight: 1.6 }}>
          <li>Informasi yang dinyatakan sendiri oleh pemilik usaha</li>
          <li>Verifikasi kontak (jika tersedia)</li>
          <li>Dokumen yang ditinjau oleh TandaUsaha</li>
        </ol>
        <div className="small" style={{ fontWeight: 600 }}>
          Catatan: TandaUsaha tidak mengklaim kepatuhan hukum atau jaminan keamanan absolut.
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Ajukan verifikasi</h3>
          <form onSubmit={submit}>
            <Field label="Nama legal usaha">
              <input
                value={form.businessLegalName}
                onChange={(e) => setForm({ ...form, businessLegalName: e.target.value })}
                placeholder="cth. PT Kopi Nusantara Sejahtera"
                minLength={2}
                maxLength={160}
                required
              />
            </Field>
            <Field label="Jenis usaha">
              <select
                value={form.businessType}
                onChange={(e) => setForm({ ...form, businessType: e.target.value })}
                required
              >
                <option value="" disabled>
                  Pilih jenis usaha...
                </option>
                {BUSINESS_ENTITY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="NIB (Nomor Induk Berusaha)" hint="13 digit angka NIB dari OSS (opsional jika belum ada).">
              <input
                className="mono"
                value={form.nib}
                onChange={(e) => setForm({ ...form, nib: e.target.value.replace(/\D/g, "").slice(0, 13) })}
                placeholder="13 digit angka NIB"
                maxLength={13}
                pattern="\d{13}"
                title="NIB harus terdiri dari 13 digit angka"
              />
            </Field>
            <Field label="Nama kontak">
              <input
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                placeholder="Nama pemilik atau penanggung jawab"
                minLength={2}
                maxLength={120}
                required
              />
            </Field>
            <Field label="Email kontak">
              <input
                type="email"
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                placeholder="nama@usahaanda.id"
                maxLength={254}
                required
              />
            </Field>
            <Field label="Telepon kontak">
              <input
                type="tel"
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                onBlur={(e) => {
                  const norm = normalizeLocalPhone(e.target.value);
                  if (norm && norm !== e.target.value) setForm({ ...form, contactPhone: norm });
                }}
                placeholder="08123456789"
                minLength={6}
                maxLength={30}
                required
              />
            </Field>
            <Field label="Alamat usaha">
              <textarea
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Alamat lengkap usaha"
                minLength={5}
                maxLength={400}
                required
              />
            </Field>
            <Field label="Website (opsional)">
              <input
                value={form.websiteOrSocial}
                onChange={(e) => setForm({ ...form, websiteOrSocial: e.target.value })}
                placeholder="https://usahaanda.id"
                maxLength={200}
              />
            </Field>
            <Field label="LinkedIn (opsional)">
              <input
                value={form.linkedin}
                onChange={(e) => setForm({ ...form, linkedin: e.target.value })}
                placeholder="https://linkedin.com/company/..."
                maxLength={150}
              />
            </Field>
            <Field label="Catatan (opsional)">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Informasi tambahan untuk tim review (opsional)"
                maxLength={2000}
              />
            </Field>
            <Field
              label="Dokumen / foto pendukung (opsional)"
              hint="Format gambar (JPG, PNG, WEBP, GIF), maksimal 1 MB."
            >
              <input
                ref={docInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  if (!file) {
                    setDocFile(null);
                    return;
                  }
                  if (!validateVerificationImage(file)) {
                    e.target.value = "";
                    setDocFile(null);
                    return;
                  }
                  setDocFile(file);
                }}
              />
              {docFile && (
                <div className="small muted" style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8 }}>
                  <span>
                    {docFile.name} ({Math.max(1, Math.round(docFile.size / 1024))} KB)
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setDocFile(null);
                      if (docInputRef.current) docInputRef.current.value = "";
                    }}
                  >
                    Hapus
                  </button>
                </div>
              )}
            </Field>
            <label className="inline-check small">
              <input
                type="checkbox"
                checked={form.declarationAccepted}
                onChange={(e) => setForm({ ...form, declarationAccepted: e.target.checked })}
                required
              />
              <span>
                Saya menyatakan informasi ini benar dan saya berwenang mewakili usaha ini. Saya
                paham review TandaUsaha bukan persetujuan pemerintah.
              </span>
            </label>
            <div className="form-actions">
              <button className="btn btn-primary" type="submit">
                Kirim permintaan
              </button>
            </div>
          </form>
        </div>
        <div className="card card-pad">
          <h3 className="card-title">Riwayat permintaan</h3>
          {loading ? (
            <p>Memuat...</p>
          ) : error ? (
            <div className="alert alert-error">{error}</div>
          ) : (data ?? []).length === 0 ? (
            <div className="empty">
              <h3>Belum ada permintaan</h3>
            </div>
          ) : (
            <ul className="list">
              {(data ?? []).map((r: any) => (
                <li key={r.id}>
                  <div className="spread">
                    <div>
                      <div style={{ fontWeight: 600 }}>{r.businessLegalName}</div>
                      {r.nib && (
                        <div className="small muted mono">NIB: {r.nib}</div>
                      )}
                      <div className="small muted">
                        {new Date(r.createdAt).toLocaleString("id-ID")}
                      </div>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                  {r.reviewNote && (
                    <div className="small muted" style={{ marginTop: 6 }}>
                      Catatan review: {r.reviewNote}
                    </div>
                  )}
                  <div className="small muted" style={{ marginTop: 6 }}>
                    Dokumen: {(r.documents ?? []).length} file
                  </div>
                  {(r.status === "pending" || r.status === "draft") && (
                    <div style={{ marginTop: 8 }}>
                      <label className="btn btn-secondary btn-sm">
                        Unggah dokumen
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadDoc(r.id, f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function WhatsAppPage({ ws }: { ws: Workspace }) {
  const integ = useAsync<any>(
    () => api(`/api/workspaces/${ws.workspaceId}/whatsapp/integration`),
    [ws.workspaceId],
  );
  const convs = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/whatsapp/conversations`),
    [ws.workspaceId],
  );
  const [selected, setSelected] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [text, setText] = useState("");
  const [newConv, setNewConv] = useState({ customerName: "", customerPhone: "" });

  const loadMessages = async (conv: any) => {
    setSelected(conv);
    const data = await api<any[]>(
      `/api/workspaces/${ws.workspaceId}/whatsapp/conversations/${conv.id}/messages`,
    );
    setMessages(data);
  };
  const saveIntegration = async (provider: string) => {
    try {
      await api(`/api/workspaces/${ws.workspaceId}/whatsapp/integration`, {
        method: "PUT",
        body: JSON.stringify({
          provider,
          displayPhoneNumber: "",
          businessAccountName: ws.workspaceName,
        }),
      });
      toast.success("Pengaturan integrasi disimpan.");
      await integ.reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const createConv = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const c = await api<any>(`/api/workspaces/${ws.workspaceId}/whatsapp/conversations`, {
        method: "POST",
        body: JSON.stringify(newConv),
      });
      setNewConv({ customerName: "", customerPhone: "" });
      await convs.reload();
      await loadMessages(c);
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      await api(
        `/api/workspaces/${ws.workspaceId}/whatsapp/conversations/${selected.id}/messages`,
        { method: "POST", body: JSON.stringify({ body: text }) },
      );
      setText("");
      await loadMessages(selected);
      await convs.reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>WhatsApp</h2>
          <p>Inbox mock lokal dan batas integrasi WhatsApp Business Platform.</p>
        </div>
      </div>
      <div className="alert alert-info">
        <div style={{ fontWeight: 800, marginBottom: 6 }}>Mode pengembangan: Mock lokal</div>
        <ul style={{ margin: 0, paddingLeft: 20, fontWeight: 500, lineHeight: 1.6 }}>
          <li>
            Tautan &ldquo;chat WhatsApp&rdquo; sederhana di profil publik berbeda dari WhatsApp Business Platform API resmi.
          </li>
          <li>
            Mode default di sini adalah <strong>mock lokal</strong> (tidak mengirim pesan nyata).
          </li>
          <li>
            Koneksi API resmi membutuhkan kredensial/provider, template pesan, persetujuan Meta, dan biaya provider.
          </li>
        </ul>
      </div>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Integrasi</h3>
          <p className="card-sub">
            Status workspace: <StatusBadge status={integ.data?.status ?? "not_configured"} />
          </p>
          <div className="btn-row">
            <button className="btn btn-secondary" onClick={() => void saveIntegration("mock")}>
              Aktifkan mode mock
            </button>
            <button className="btn btn-secondary" onClick={() => void saveIntegration("meta")}>
              Tandai butuh Meta API
            </button>
          </div>
          <div className="divider" />
          <h4 style={{ margin: "0 0 8px" }}>Percakapan baru</h4>
          <form onSubmit={createConv}>
            <Field label="Nama pelanggan">
              <input
                value={newConv.customerName}
                onChange={(e) => setNewConv({ ...newConv, customerName: e.target.value })}
                placeholder="Nama pelanggan (opsional)"
                maxLength={120}
              />
            </Field>
            <Field label="Nomor WhatsApp">
              <input
                type="tel"
                value={newConv.customerPhone}
                onChange={(e) => setNewConv({ ...newConv, customerPhone: e.target.value })}
                onBlur={(e) => {
                  const norm = normalizeLocalPhone(e.target.value);
                  if (norm && norm !== e.target.value) setNewConv({ ...newConv, customerPhone: norm });
                }}
                placeholder="08123456789"
                minLength={8}
                maxLength={30}
                pattern="0[0-9\s\-]{7,20}"
                title="Masukkan nomor WhatsApp format lokal diawali 0 (contoh: 08123456789)"
                required
              />
            </Field>
            <button className="btn btn-primary btn-sm">Buat percakapan</button>
          </form>
          <div className="divider" />
          <h4 style={{ margin: "0 0 10px" }}>Daftar percakapan</h4>
          {(convs.data ?? []).length === 0 ? (
            <div className="empty" style={{ padding: "20px 16px" }}>
              <h3>Belum ada percakapan</h3>
              <p>Buat percakapan baru di atas untuk mulai mengirim pesan.</p>
            </div>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {(convs.data ?? []).map((c: any) => (
                <button
                  key={c.id}
                  type="button"
                  className={`conv-item ${selected?.id === c.id ? "conv-item--active" : ""}`}
                  onClick={() => void loadMessages(c)}
                >
                  <div style={{ fontWeight: 700 }}>{c.customerName || c.customerPhone}</div>
                  <div className="small muted mono">{c.customerPhone}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="card card-pad">
          <h3 className="card-title">Inbox</h3>
          {!selected ? (
            <div className="empty">
              <h3>Pilih percakapan</h3>
              <p>Klik salah satu percakapan di sebelah kiri untuk melihat riwayat pesan.</p>
            </div>
          ) : (
            <>
              <p className="card-sub">
                {selected.customerName || selected.customerPhone} ({selected.customerPhone})
              </p>
              <div
                style={{
                  minHeight: 220,
                  maxHeight: 360,
                  overflow: "auto",
                  padding: 8,
                  background: "var(--surface-alt)",
                  borderRadius: 10,
                }}
              >
                {messages.map((m: any) => (
                  <div
                    key={m.id}
                    style={{
                      marginBottom: 10,
                      textAlign: m.direction === "outbound" ? "right" : "left",
                    }}
                  >
                    <div
                      style={{
                        display: "inline-block",
                        maxWidth: "85%",
                        padding: "10px 12px",
                        borderRadius: 12,
                        background: m.direction === "outbound" ? "#dff1e7" : "white",
                        border: "1px solid var(--line)",
                      }}
                    >
                      <div className="small muted" style={{ marginBottom: 4 }}>
                        {m.direction} · {m.status}
                      </div>
                      <div>{m.body}</div>
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={send} style={{ marginTop: 12 }} className="row">
                <input
                  style={{ flex: 1, padding: 10, border: "1px solid var(--line)", borderRadius: 12 }}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Tulis pesan (mock)..."
                  minLength={1}
                  maxLength={2000}
                  required
                />
                <button className="btn btn-primary" type="submit">Kirim</button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TeamPage({ ws, me }: { ws: Workspace; me: Me }) {
  const { data, loading, error, reload } = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/members`),
    [ws.workspaceId],
  );
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [busy, setBusy] = useState(false);

  const canManage = ws.role === "owner" || ws.role === "admin";
  const canChangeRole = ws.role === "owner";

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/workspaces/${ws.workspaceId}/members`, {
        method: "POST",
        body: JSON.stringify({ email, role }),
      });
      setEmail("");
      setRole("member");
      toast.success("Anggota berhasil ditambahkan/diperbarui.");
      await reload();
    } catch (e) {
      toast.error(getError(e));
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (userId: string, nextRole: string) => {
    try {
      await api(`/api/workspaces/${ws.workspaceId}/members/${userId}`, {
        method: "PATCH",
        body: JSON.stringify({ role: nextRole }),
      });
      toast.success("Peran anggota diperbarui.");
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };

  const removeMember = async (userId: string, label: string) => {
    const ok = window.confirm(`Hapus ${label} dari workspace ini?`);
    if (!ok) return;
    try {
      await api(`/api/workspaces/${ws.workspaceId}/members/${userId}`, { method: "DELETE" });
      toast.success("Anggota dihapus dari workspace.");
      await reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };

  const roleLabel = (r: string) => (r === "owner" ? "Owner" : r === "admin" ? "Admin" : "Anggota");

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Tim & akses</h2>
          <p>Kelola anggota workspace dan hak akses berdasarkan peran.</p>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Tambah anggota</h3>
          <p className="card-sub">Undang pengguna yang sudah terdaftar dengan email.</p>
          {!canManage && (
            <div className="alert alert-info">Hanya owner/admin yang dapat menambah anggota.</div>
          )}
          <form onSubmit={addMember}>
            <Field label="Email anggota">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@contoh.id"
                maxLength={254}
                required
                disabled={!canManage || busy}
              />
            </Field>
            <Field label="Peran">
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as "admin" | "member")}
                disabled={!canManage || busy}
              >
                <option value="member">Anggota</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary" type="submit" disabled={!canManage || busy}>
                {busy ? "Menyimpan..." : "Tambah anggota"}
              </button>
            </div>
          </form>
        </div>

        <div className="card card-pad">
          <h3 className="card-title">Hak akses peran</h3>
          <ul className="small" style={{ paddingLeft: 18, color: "var(--muted)", lineHeight: 1.8, margin: 0 }}>
            <li><strong>Owner</strong>: akses penuh, kelola tim/peran, hapus workspace.</li>
            <li><strong>Admin</strong>: kelola data bisnis operasional dan tambah anggota (tanpa ubah peran owner).</li>
            <li><strong>Anggota</strong>: akses operasional workspace sesuai izin fitur yang tersedia.</li>
          </ul>
          <p className="small muted" style={{ marginTop: 12 }}>
            Batas anggota mengikuti paket workspace saat ini.
          </p>
        </div>
      </div>

      <div className="card card-pad">
        <h3 className="card-title">Daftar anggota</h3>
        {loading ? (
          <p>Memuat...</p>
        ) : error ? (
          <div className="alert alert-error">{error}</div>
        ) : (data ?? []).length === 0 ? (
          <div className="empty"><h3>Belum ada anggota</h3></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Email</th>
                  <th>Peran</th>
                  <th>Bergabung</th>
                  <th style={{ textAlign: "right" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((m: any) => {
                  const isSelf = m.id === me.user.id;
                  const ownerCount = (data ?? []).filter((x: any) => x.role === "owner").length;
                  const isLastOwner = m.role === "owner" && ownerCount <= 1;
                  const canRemoveThis =
                    canManage && !(m.role === "owner" && ws.role !== "owner") && !isLastOwner;
                  return (
                    <tr key={m.id}>
                      <td style={{ fontWeight: 600, verticalAlign: "middle" }}>
                        {m.name || "-"}{" "}
                        {isSelf && <span className="small muted">(Anda)</span>}
                      </td>
                      <td className="muted" style={{ verticalAlign: "middle" }}>{m.email}</td>
                      <td style={{ verticalAlign: "middle" }}>
                        {canChangeRole ? (
                          <select
                            className="tu-select"
                            value={m.role}
                            onChange={(e) => void changeRole(m.id, e.target.value)}
                            disabled={isLastOwner}
                            aria-label={`Peran ${m.email}`}
                            style={{ minWidth: 120 }}
                          >
                            <option value="owner">Owner</option>
                            <option value="admin">Admin</option>
                            <option value="member">Anggota</option>
                          </select>
                        ) : (
                          <StatusBadge status={m.role} />
                        )}
                      </td>
                      <td className="muted" style={{ whiteSpace: "nowrap", verticalAlign: "middle" }}>
                        {m.joinedAt ? new Date(m.joinedAt).toLocaleDateString("id-ID") : "-"}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap", verticalAlign: "middle" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={!canRemoveThis}
                          onClick={() => void removeMember(m.id, m.name || m.email)}
                          title={!canManage ? "Hanya owner/admin" : isLastOwner ? "Owner terakhir tidak bisa dihapus" : undefined}
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function BillingPage({ ws }: { ws: Workspace; reloadMe: () => Promise<void> }) {
  const { data, loading, error } = useAsync<any>(
    () => api(`/api/workspaces/${ws.workspaceId}/billing`),
    [ws.workspaceId],
  );
  const plans = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/billing/plans`),
    [ws.workspaceId],
  );
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Langganan</h2>
          <p>Saat ini seluruh fitur TandaUsaha tersedia pada paket Gratis.</p>
        </div>
      </div>
      <div className="card card-pad">
        <div className="spread">
          <div>
            <h3 className="card-title" style={{ marginBottom: 8 }}>Paket saat ini</h3>
            {loading ? (
              <p className="muted">Memuat...</p>
            ) : error ? (
              <div className="alert alert-error">{error}</div>
            ) : (
              <div className="row" style={{ gap: 10 }}>
                <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.02em" }}>
                  {data?.plan?.name ?? "Gratis"}
                </span>
                <StatusBadge status={data?.subscription?.status ?? "active"} />
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="grid grid-3">
        {(plans.data ?? []).map((p: any) => (
          <div
            className="card card-pad"
            key={p.id}
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              borderColor: "var(--brand)",
              boxShadow: "0 0 0 1px var(--brand)",
            }}
          >
            <div>
              <div className="spread" style={{ gap: 8 }}>
                <h3 className="card-title" style={{ margin: 0 }}>{p.name}</h3>
                <span className="badge badge-green">Paket aktif</span>
              </div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: "10px 0 6px", fontVariantNumeric: "tabular-nums" }}>
                Rp0
                <span className="small muted" style={{ fontWeight: 500 }}>
                  /bulan
                </span>
              </div>
              <p className="small muted">{p.description}</p>
              <ul className="small" style={{ paddingLeft: 18, color: "var(--muted)", lineHeight: 1.7 }}>
                <li>{p.limits.maxWorkspaces >= 999999 ? "Tanpa batas" : (p.limits.maxWorkspaces ?? 3)} workspace</li>
                <li>{p.limits.maxMembers >= 999999 ? "Tanpa batas" : p.limits.maxMembers} anggota untuk seluruh workspace</li>
                <li>{p.limits.maxCatalogItems >= 999999 ? "Tanpa batas" : p.limits.maxCatalogItems} item katalog per workspace</li>
                <li>{p.limits.maxInvoicesPerMonth >= 999999 ? "Tanpa batas" : p.limits.maxInvoicesPerMonth} invoice/bulan</li>
                {WHATSAPP_FEATURE_ENABLED && (
                  <li>{p.limits.maxWhatsappMessagesPerMonth >= 999999 ? "Tanpa batas" : p.limits.maxWhatsappMessagesPerMonth} pesan WhatsApp keluar/bulan</li>
                )}
                <li>PDF invoice: {p.limits.invoicePdf ? "Ya" : "Tidak"}</li>
              </ul>
            </div>
            <div style={{ marginTop: 16 }}>
              <button className="btn btn-secondary" style={{ width: "100%" }} disabled>
                Paket aktif
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MyProfilePage({
  me,
  ws,
  reloadMe,
}: {
  me: Me;
  ws: Workspace;
  reloadMe: () => Promise<void>;
}) {
  const [name, setName] = useState(me.user.name || "");
  const [profileBusy, setProfileBusy] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passBusy, setPassBusy] = useState(false);
  const [wsName, setWsName] = useState(ws.workspaceName || "");
  const [wsRenameBusy, setWsRenameBusy] = useState(false);
  const [wsDeleteBusy, setWsDeleteBusy] = useState(false);
  const canRenameWorkspace = ws.role === "owner" || ws.role === "admin";
  const canDeleteWorkspace = me.workspaces.length > 1 && ws.role === "owner";

  useEffect(() => {
    setName(me.user.name || "");
  }, [me.user.name]);

  useEffect(() => {
    setWsName(ws.workspaceName || "");
  }, [ws.workspaceId, ws.workspaceName]);


  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = updateMyProfileSchema.safeParse({ name });
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Nama tidak valid.");
      return;
    }
    setProfileBusy(true);
    try {
      if (supabase) {
        const { error } = await supabase.auth.updateUser({ data: { name: check.data.name } });
        if (error) throw error;
      }
      await api("/api/auth/me", {
        method: "PUT",
        body: JSON.stringify({ name: check.data.name }),
      });
      await reloadMe();
      toast.success("Data profil Anda berhasil diperbarui.");
    } catch (e) {
      toast.error(getError(e));
    } finally {
      setProfileBusy(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = passwordSchema.safeParse(newPassword);
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Kata sandi tidak valid.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Konfirmasi kata sandi tidak cocok.");
      return;
    }
    if (!supabase) {
      toast.error("Pengubahan kata sandi memerlukan konfigurasi Supabase Auth.");
      return;
    }
    setPassBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Kata sandi berhasil diperbarui.");
    } catch (e) {
      toast.error(getError(e));
    } finally {
      setPassBusy(false);
    }
  };

  const renameWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRenameWorkspace) return;
    const check = updateWorkspaceSchema.safeParse({ name: wsName });
    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? "Nama workspace tidak valid.");
      return;
    }
    setWsRenameBusy(true);
    try {
      await api(`/api/workspaces/${ws.workspaceId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: check.data.name }),
      });
      await reloadMe();
      toast.success("Nama workspace berhasil diperbarui.");
    } catch (e) {
      toast.error(getError(e));
    } finally {
      setWsRenameBusy(false);
    }
  };

  const deleteWorkspace = async () => {
    if (!canDeleteWorkspace) return;
    const label = ws.workspaceName || "workspace ini";
    const ok = window.confirm(
      `Hapus workspace "${label}"? Workspace akan dinonaktifkan dan tidak bisa diakses lagi.`,
    );
    if (!ok) return;
    const typed = window.prompt(`Ketik nama workspace untuk konfirmasi penghapusan:\n${label}`);
    if (typed !== label) {
      toast.error("Nama workspace tidak cocok. Penghapusan dibatalkan.");
      return;
    }
    setWsDeleteBusy(true);
    try {
      await api(`/api/workspaces/${ws.workspaceId}`, { method: "DELETE" });
      if (localStorage.getItem("tu_ws") === ws.workspaceId) {
        localStorage.removeItem("tu_ws");
      }
      await reloadMe();
      toast.success("Workspace berhasil dihapus.");
    } catch (e) {
      toast.error(getError(e));
    } finally {
      setWsDeleteBusy(false);
    }
  };

  return (
    <div className="stack rise">
      <div className="page-header">
        <div>
          <h2>Profil saya</h2>
          <p>Kelola informasi akun dan kata sandi Anda.</p>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Data pengguna</h3>
          <p className="card-sub">Perbarui nama tampilan akun TandaUsaha Anda.</p>
          <form onSubmit={saveProfile} className="stack" style={{ gap: 14 }}>
            <Field label="Nama lengkap">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                maxLength={100}
                required
              />
            </Field>
            <Field
              label="Email"
              hint={me.user.emailVerifiedAt ? "Email terverifikasi." : "Email belum diverifikasi."}
            >
              <input type="email" value={me.user.email} disabled />
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary" type="submit" disabled={profileBusy}>
                {profileBusy ? "Menyimpan..." : "Simpan profil"}
              </button>
            </div>
          </form>
        </div>

        <div className="card card-pad">
          <h3 className="card-title">Ubah kata sandi</h3>
          <p className="card-sub">Gunakan minimal 8 karakter dengan kombinasi huruf dan angka.</p>
          <form onSubmit={savePassword} className="stack" style={{ gap: 14 }}>
            <Field label="Kata sandi baru">
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                required
              />
            </Field>
            <Field label="Konfirmasi kata sandi baru">
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                required
              />
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary" type="submit" disabled={passBusy}>
                {passBusy ? "Memperbarui..." : "Perbarui kata sandi"}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="card card-pad">
        <h3 className="card-title">Workspace</h3>
        <p className="card-sub">
          Workspace aktif: <strong>{ws.workspaceName}</strong> ({ws.role})
        </p>
        <form onSubmit={renameWorkspace} className="stack" style={{ gap: 14, marginBottom: 20 }}>
          <Field label="Nama workspace">
            <input
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              minLength={2}
              maxLength={100}
              disabled={!canRenameWorkspace || wsRenameBusy}
              required
            />
          </Field>
          {!canRenameWorkspace && (
            <div className="alert alert-info">
              Hanya owner atau admin yang dapat mengubah nama workspace ini.
            </div>
          )}
          <div className="form-actions">
            <button
              className="btn btn-primary"
              type="submit"
              disabled={!canRenameWorkspace || wsRenameBusy || wsName.trim() === ws.workspaceName}
            >
              {wsRenameBusy ? "Menyimpan..." : "Simpan nama workspace"}
            </button>
          </div>
        </form>
        <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "0 0 16px" }} />
        {!canDeleteWorkspace && (
          <div className="alert alert-info" style={{ marginBottom: 12 }}>
            {me.workspaces.length <= 1
              ? "Workspace terakhir tidak dapat dihapus."
              : "Hanya owner yang dapat menghapus workspace ini."}
          </div>
        )}
        <div className="form-actions">
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => void deleteWorkspace()}
            disabled={!canDeleteWorkspace || wsDeleteBusy}
            style={{ borderColor: "var(--danger, #dc2626)", color: "var(--danger, #dc2626)" }}
          >
            {wsDeleteBusy ? "Menghapus..." : "Hapus workspace"}
          </button>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          Menghapus workspace akan menonaktifkan akses ke workspace ini. Jika Anda hanya memiliki 1 workspace, penghapusan tidak tersedia.
        </p>
      </div>
    </div>
  );
}

function ClaimBusinessPage() {
  const { slug = "" } = useParams();
  const [profile, setProfile] = useState<any>(null);
  const [myClaims, setMyClaims] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    requesterName: "",
    requesterRole: "",
    requesterEmail: "",
    requesterPhone: "",
    proofMethod: "manual_review",
    proofNote: "",
    websiteAdminProof: "",
    declarationAccepted: false,
  });

  const load = async () => {
    setLoading(true);
    try {
      const p = await api<any>(`/api/public/business/${encodeURIComponent(slug)}`);
      setProfile(p ?? null);
    } catch { setProfile(null); }
    try {
      const mine = await api<any[]>(`/api/claims/business/${encodeURIComponent(slug)}/mine`);
      setMyClaims(mine ?? []);
    } catch { setMyClaims([]); }
    setLoading(false);
  };
  useEffect(() => { void load(); }, [slug]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.declarationAccepted) { toast.error("Anda harus menyatakan kewenangan mewakili usaha."); return; }
    setBusy(true);
    try {
      await api(`/api/claims/business/${encodeURIComponent(slug)}`, { method: "POST", body: JSON.stringify(form) });
      toast.success("Permohonan klaim dikirim. TandaUsaha akan meninjau permohonan Anda.");
      await load();
    } catch (e) { toast.error(getError(e)); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="card card-pad">Memuat...</div>;
  if (!profile) return <div className="card card-pad"><h2>Profil tidak ditemukan</h2><p className="muted">Profil bisnis tidak tersedia atau sudah disembunyikan.</p></div>;

  const pending = myClaims.find((c) => c.status === "pending");
  const approved = myClaims.find((c) => c.status === "approved");

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Klaim bisnis</h2>
          <p>Ajukan klaim kepemilikan untuk <strong>{profile.name}</strong>.</p>
        </div>
      </div>

      <div className="card card-pad">
        <h3 className="card-title">Status profil</h3>
        <p><strong>Status klaim:</strong> {profile.claimStatus === "unclaimed" ? "Belum diklaim" : profile.claimStatus === "claimed" ? "Sudah diklaim" : profile.claimStatus}</p>
        {profile.claimStatus === "unclaimed" && (
          <p className="small muted">Profil ini bersumber dari data publik dan belum dikelola oleh pemilik. TandaUsaha akan meninjau permohonan sebelum memberikan akses.</p>
        )}
      </div>

      {myClaims.length > 0 && (
        <div className="card card-pad">
          <h3 className="card-title">Riwayat permohonan Anda</h3>
          <div className="table-wrap">
            <table><thead><tr><th>Tanggal</th><th>Status</th><th>Catatan review</th></tr></thead>
              <tbody>
                {myClaims.map((c) => (
                  <tr key={c.id}>
                    <td className="small">{new Date(c.createdAt).toLocaleString("id-ID")}</td>
                    <td><StatusBadge status={c.status} /></td>
                    <td className="small muted">{c.reviewNote || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {profile.claimStatus === "unclaimed" && !pending && !approved && (
        <form className="card card-pad stack" onSubmit={submit}>
          <h3 className="card-title">Form permohonan klaim</h3>
          <div className="alert alert-info">Kami akan memeriksa permohonan ini secara manual. Saat review menunggu, Anda belum dapat mengubah profil.</div>
          <label className="field"><span>Nama lengkap</span><input className="input" value={form.requesterName} onChange={(e) => setForm({ ...form, requesterName: e.target.value })} required minLength={2} maxLength={120} /></label>
          <label className="field"><span>Peran dalam usaha</span><input className="input" value={form.requesterRole} onChange={(e) => setForm({ ...form, requesterRole: e.target.value })} placeholder="Contoh: pemilik, admin operasional, staf resmi" required minLength={2} maxLength={120} /></label>
          <label className="field"><span>Email bisnis (opsional)</span><input className="input" type="email" value={form.requesterEmail} onChange={(e) => setForm({ ...form, requesterEmail: e.target.value })} placeholder="nama@usahaanda.com" /></label>
          <label className="field"><span>Nomor WhatsApp/telepon bisnis</span><input className="input" value={form.requesterPhone} onChange={(e) => setForm({ ...form, requesterPhone: e.target.value })} placeholder="08xxxxxxxxxx" /></label>
          <label className="field"><span>Metode bukti</span>
            <select className="input" value={form.proofMethod} onChange={(e) => setForm({ ...form, proofMethod: e.target.value })}>
              <option value="manual_review">Review manual oleh admin (default)</option>
              <option value="official_website_admin">Saya dapat membuktikan kendali website/akun resmi</option>
              <option value="business_email_domain">Saya memiliki email pada domain resmi usaha</option>
            </select>
          </label>
          <label className="field"><span>Penjelasan hubungan dengan usaha</span><textarea className="input" rows={4} value={form.proofNote} onChange={(e) => setForm({ ...form, proofNote: e.target.value })} required minLength={10} maxLength={2000} placeholder="Jelaskan peran Anda dan bukti yang dapat ditinjau." /></label>
          <label className="field"><span>Bukti tambahan (opsional)</span><textarea className="input" rows={3} value={form.websiteAdminProof} onChange={(e) => setForm({ ...form, websiteAdminProof: e.target.value })} maxLength={2000} placeholder="Contoh: URL halaman kontak resmi, akun sosial resmi, atau penjelasan akses admin. Jangan kirim kata sandi/OTP." /></label>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
            <input type="checkbox" checked={form.declarationAccepted} onChange={(e) => setForm({ ...form, declarationAccepted: e.target.checked })} />
            <span className="small">Saya menyatakan bahwa saya berwenang mewakili usaha ini dan informasi yang saya kirim benar.</span>
          </label>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Mengirim..." : "Kirim permohonan klaim"}</button>
          </div>
        </form>
      )}

      {pending && <div className="alert alert-info">Permohonan klaim Anda sedang menunggu review admin.</div>}
      {approved && <div className="alert alert-success">Klaim Anda disetujui. Jika akses belum muncul, muat ulang dashboard.</div>}
    </div>
  );
}

function AdminPage() {
  const stats = useAsync<any>(() => api("/api/admin/stats"), []);
  const businesses = useAsync<any[]>(() => api("/api/admin/businesses"), []);
  const verifications = useAsync<any[]>(() => api("/api/admin/verification-requests"), []);
  const reports = useAsync<any[]>(() => api("/api/admin/reports"), []);
  const claims = useAsync<any[]>(() => api("/api/admin/claims"), []);
  const reviewClaim = async (id: string, action: "approve" | "reject" | "revoke") => {
    const note = prompt(action === "approve" ? "Catatan persetujuan (opsional):" : action === "revoke" ? "Alasan pencabutan:" : "Alasan penolakan:") ?? "";
    if ((action === "reject" || action === "revoke") && note.trim().length < 3) { toast.error("Berikan alasan."); return; }
    try {
      await api(`/api/admin/claims/${id}/review`, { method: "POST", body: JSON.stringify({ action, note }) });
      toast.success(action === "approve" ? "Klaim disetujui." : action === "revoke" ? "Klaim dicabut." : "Klaim ditolak.");
      await Promise.all([claims.reload(), businesses.reload(), stats.reload()]);
    } catch (e) { toast.error(getError(e)); }
  };
  const review = async (id: string, action: string) => {
    const note = prompt("Catatan review:") ?? "";
    try {
      await api(`/api/admin/verification-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ action, note }),
      });
      toast.success("Review disimpan.");
      await verifications.reload();
      await businesses.reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const suspend = async (workspaceId: string) => {
    const reason = prompt("Alasan suspend:") ?? "Pelanggaran kebijakan";
    try {
      await api(`/api/admin/workspaces/${workspaceId}/suspend`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      await businesses.reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const restore = async (workspaceId: string) => {
    try {
      await api(`/api/admin/workspaces/${workspaceId}/restore`, { method: "POST" });
      await businesses.reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  const resolveReport = async (id: string, status: string) => {
    const note = prompt("Catatan:") ?? "";
    try {
      await api(`/api/admin/reports/${id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ status, note }),
      });
      await reports.reload();
    } catch (e) {
      toast.error(getError(e));
    }
  };
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Admin platform</h2>
          <p>Review verifikasi, laporan, dan status workspace.</p>
        </div>
      </div>
      <div className="grid grid-4">
        {[
          ["Pengguna", stats.data?.users],
          ["Workspace", stats.data?.workspaces],
          ["Bisnis terbit", stats.data?.publishedBusinesses],
          ["Invoice", stats.data?.invoices],
          ["Verifikasi pending", stats.data?.pendingVerifications],
          ["Laporan terbuka", stats.data?.openReports],
          ["Klaim pending", stats.data?.pendingClaims],
          ["Profil belum diklaim", stats.data?.unclaimedProfiles],
        ].map(([label, val]) => (
          <div className="card stat" key={String(label)}>
            <div className="stat-label">{label}</div>
            <div className="stat-value">{val ?? "-"}</div>
          </div>
        ))}
      </div>

      <div className="card card-pad">
        <h3 className="card-title">Permintaan klaim profil</h3>
        <p className="small muted" style={{ marginTop: -4, marginBottom: 12 }}>Review manual klaim kepemilikan profil direktori yang belum diklaim.</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bisnis</th>
                <th>Pemohon</th>
                <th>Bukti / Catatan</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {(claims.data ?? []).map((r: any) => (
                <tr key={r.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.businessName}</div>
                    <div className="small muted">/{r.businessSlug}</div>
                  </td>
                  <td>
                    <div className="small">{r.requesterName} <span className="muted">({r.requesterRole})</span></div>
                    <div className="small muted">{r.requesterAccountEmail}</div>
                    {r.requesterEmail && r.requesterEmail !== r.requesterAccountEmail && <div className="small muted">Kontak: {r.requesterEmail}</div>}
                    {r.requesterPhone && <div className="small muted">{r.requesterPhone}</div>}
                  </td>
                  <td>
                    <div className="small"><strong>Metode:</strong> {r.proofMethod}</div>
                    <div className="small muted" style={{ whiteSpace: "pre-wrap" }}>{r.proofNote}</div>
                    {r.websiteAdminProof && <div className="small muted" style={{ whiteSpace: "pre-wrap" }}>Bukti admin web: {r.websiteAdminProof}</div>}
                    {r.reviewNote && <div className="small" style={{ marginTop: 6 }}><strong>Catatan review:</strong> {r.reviewNote}</div>}
                  </td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>
                    {r.status === "pending" && (
                      <div className="row">
                        <button className="btn btn-primary btn-sm" onClick={() => void reviewClaim(r.id, "approve")}>Setujui</button>
                        <button className="btn btn-secondary btn-sm" onClick={() => void reviewClaim(r.id, "reject")}>Tolak</button>
                      </div>
                    )}
                    {r.status === "approved" && (
                      <button className="btn btn-secondary btn-sm" onClick={() => void reviewClaim(r.id, "revoke")}>Cabut</button>
                    )}
                  </td>
                </tr>
              ))}
              {(claims.data ?? []).length === 0 && (
                <tr><td colSpan={5} className="muted small">Belum ada permintaan klaim.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card card-pad">
        <h3 className="card-title">Permintaan verifikasi</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bisnis</th>
                <th>Kontak</th>
                <th>Status</th>
                <th>Dokumen</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {(verifications.data ?? []).map((v: any) => (
                <tr key={v.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{v.businessName || v.businessLegalName}</div>
                    <div className="small muted">{v.businessSlug}</div>
                    {v.nib && <div className="small muted mono">NIB: {v.nib}</div>}
                  </td>
                  <td>
                    <div className="small">{v.contactName}</div>
                    <div className="small muted">{v.contactEmail}</div>
                  </td>
                  <td>
                    <StatusBadge status={v.status} />
                  </td>
                  <td>
                    {(v.documents ?? []).map((d: any) => (
                      <div key={d.id}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            try {
                              await openApiBlob(
                                `/api/admin/verification-documents/${d.id}/download`,
                                d.originalName,
                              );
                            } catch (e) {
                              toast.error(getError(e));
                            }
                          }}
                        >
                          {d.originalName}
                        </button>
                      </div>
                    ))}
                  </td>
                  <td className="btn-row">
                    {v.status === "pending" && (
                      <>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => void review(v.id, "approve")}
                        >
                          Setujui
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => void review(v.id, "reject")}
                        >
                          Tolak
                        </button>
                      </>
                    )}
                    {v.status === "approved" && (
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => void review(v.id, "revoke")}
                      >
                        Cabut
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card card-pad">
        <h3 className="card-title">Laporan profil bisnis</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bisnis</th>
                <th>Alasan</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {(reports.data ?? []).map((r: any) => (
                <tr key={r.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.businessName}</div>
                    <div className="small muted">/{r.businessSlug}</div>
                  </td>
                  <td className="small">{r.reason}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="btn-row">
                    {r.status !== "resolved" && (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => void resolveReport(r.id, "resolved")}
                      >
                        Selesaikan
                      </button>
                    )}
                    {r.status !== "dismissed" && (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => void resolveReport(r.id, "dismissed")}
                      >
                        Tolak
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card card-pad">
        <h3 className="card-title">Workspace / bisnis</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Workspace</th>
                <th>Slug</th>
                <th>Paket</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {(businesses.data ?? []).map((b: any) => (
                <tr key={b.workspaceId}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{b.workspaceName}</div>
                    <div className="small muted">{b.name}</div>
                  </td>
                  <td className="mono">{b.slug}</td>
                  <td>{b.planId}</td>
                  <td>
                    {b.suspendedAt ? (
                      <span className="badge badge-red">suspended</span>
                    ) : (
                      <span className="badge badge-green">active</span>
                    )}{" "}
                    {b.isPublished ? (
                      <span className="badge badge-blue">published</span>
                    ) : (
                      <span className="badge badge-gray">draft</span>
                    )}
                  </td>
                  <td className="btn-row">
                    {!b.suspendedAt ? (
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => void suspend(b.workspaceId)}
                      >
                        Suspend
                      </button>
                    ) : (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => void restore(b.workspaceId)}
                      >
                        Restore
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
