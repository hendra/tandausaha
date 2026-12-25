import { useEffect, useMemo, useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { api, getError } from "./api";
import { supabase, requireSupabase } from "./lib/supabase";
import { formatIDR } from "@tandausaha/shared";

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
  };
  return <span className={`badge ${map[status] ?? "badge-gray"}`}>{status}</span>;
}

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [workspaceId, setWorkspaceId] = useState<string>(() => localStorage.getItem("tu_ws") ?? "");
  const navigate = useNavigate();
  const location = useLocation();

  const loadMe = async () => {
    try {
      // If we have a Supabase session but no local workspace yet, bootstrap.
      if (supabase) {
        const { data: sess } = await supabase.auth.getSession();
        if (sess.session) {
          try { await api("/api/auth/bootstrap", { method: "POST", body: JSON.stringify({}) }); } catch { /* ignore if already exists */ }
        }
      }
      const data = await api<Me>("/api/auth/me");
      setMe(data);
      const ws = data.workspaces.find((w) => w.workspaceId === workspaceId) ?? data.workspaces[0];
      if (ws) {
        setWorkspaceId(ws.workspaceId);
        localStorage.setItem("tu_ws", ws.workspaceId);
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

  if (loading)
    return (
      <div className="auth-wrap">
        <div className="card card-pad">Memuat...</div>
      </div>
    );

  const authProps = {
    onAuthed: async () => {
      await loadMe();
      navigate("/");
    },
  };

  return (
    <Routes>
      <Route
        path="/masuk"
        element={me ? <Navigate to="/" /> : <AuthPage mode="login" {...authProps} />}
      />
      <Route
        path="/daftar"
        element={me ? <Navigate to="/" /> : <AuthPage mode="register" {...authProps} />}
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
            />
          ) : (
            <Navigate to="/masuk" state={{ from: location.pathname }} />
          )
        }
      />
    </Routes>
  );
}

function AuthPage({
  mode,
  onAuthed,
}: {
  mode: "login" | "register";
  onAuthed: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const sb = requireSupabase();
      if (mode === "register") {
        const { error: err } = await sb.auth.signUp({
          email,
          password,
          options: {
            data: { name },
            emailRedirectTo: `${window.location.origin}/verifikasi-email`,
          },
        });
        if (err) throw err;
        // If email confirmation is enabled, session may be null until verified.
        const { data: sess } = await sb.auth.getSession();
        if (sess.session) {
          await api("/api/auth/bootstrap", { method: "POST", body: JSON.stringify({ workspaceName: workspaceName || undefined, name }) });
          await onAuthed();
        } else {
          setError("");
          alert("Cek email Anda untuk verifikasi, lalu masuk.");
        }
      } else {
        const { error: err } = await sb.auth.signInWithPassword({ email, password });
        if (err) throw err;
        await api("/api/auth/bootstrap", { method: "POST", body: JSON.stringify({}) });
        await onAuthed();
      }
    } catch (err) {
      setError(getError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-wrap">
      <div className="card card-pad auth-card">
        <div className="auth-brand">
          <div className="brand-mark" style={{ margin: "0 auto" }}>
            T
          </div>
          <h1>TandaUsaha</h1>
          <p>Identitas digital untuk usaha Anda.</p>
        </div>
        <h2 style={{ marginTop: 0 }}>{mode === "login" ? "Masuk" : "Buat akun"}</h2>
        {error && <div className="alert alert-error">{error}</div>}
        <form onSubmit={submit}>
          {mode === "register" && (
            <Field label="Nama lengkap">
              <input value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
          )}
          {mode === "register" && (
            <Field label="Nama usaha / workspace" hint="Bisa diubah nanti.">
              <input
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder="Contoh: Kopi Nusantara"
              />
            </Field>
          )}
          <Field label="Email">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Kata sandi">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
            />
          </Field>
          <div className="form-actions">
            <button className="btn btn-primary" disabled={busy} type="submit">
              {busy ? "Memproses..." : mode === "login" ? "Masuk" : "Daftar"}
            </button>
          </div>
        </form>
        <p className="small muted" style={{ marginTop: 16 }}>
          {mode === "login" ? (
            <>
              Belum punya akun? <Link to="/daftar">Daftar</Link> ·{" "}
              <Link to="/lupa-password">Lupa kata sandi</Link>
            </>
          ) : (
            <>
              Sudah punya akun? <Link to="/masuk">Masuk</Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="auth-wrap">
      <div className="card card-pad auth-card">
        <h2 style={{ marginTop: 0 }}>Lupa kata sandi</h2>
        {msg && <div className="alert alert-success">{msg}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              const sb = requireSupabase();
              const { error: err } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
              if (err) throw err;
              setMsg("Jika email terdaftar, tautan reset telah dikirim.");
            } catch (err) {
              setError(getError(err));
            }
          }}
        >
          <Field label="Email">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <div className="form-actions">
            <button className="btn btn-primary">Kirim tautan reset</button>
            <Link className="btn btn-secondary" to="/masuk">
              Kembali
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}

function ResetPasswordPage() {
  const [sp] = useSearchParams();
  const token = sp.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="auth-wrap">
      <div className="card card-pad auth-card">
        <h2 style={{ marginTop: 0 }}>Reset kata sandi</h2>
        {msg && (
          <div className="alert alert-success">
            {msg} <Link to="/masuk">Masuk</Link>
          </div>
        )}
        {error && <div className="alert alert-error">{error}</div>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              const sb = requireSupabase();
              // Supabase recovery flow sets session from URL; then we update password.
              const { error: err } = await sb.auth.updateUser({ password });
              if (err) throw err;
              setMsg("Kata sandi berhasil diubah.");
            } catch (err) {
              setError(getError(err));
            }
          }}
        >
          <Field label="Kata sandi baru">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
            />
          </Field>
          <div className="form-actions">
            <button className="btn btn-primary">Simpan kata sandi</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function VerifyEmailPage({ onDone }: { onDone: () => Promise<void> }) {
  const [msg, setMsg] = useState("Memproses verifikasi...");
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      try {
        const sb = requireSupabase();
        // Supabase handles the confirmation token/code from URL (detectSessionInUrl).
        const { data } = await sb.auth.getSession();
        if (!data.session) {
          // Try exchanging code (PKCE) if present
          const url = new URL(window.location.href);
          const code = url.searchParams.get("code");
          if (code) {
            const { error: err } = await sb.auth.exchangeCodeForSession(code);
            if (err) throw err;
          }
        }
        await api("/api/auth/bootstrap", { method: "POST", body: JSON.stringify({}) });
        setMsg("Email berhasil diverifikasi. Anda bisa masuk ke dashboard.");
        await onDone();
      } catch (e) {
        setError(getError(e));
        setMsg("");
      }
    })();
  }, []);
  return (
    <div className="auth-wrap">
      <div className="card card-pad auth-card">
        <h2 style={{ marginTop: 0 }}>Verifikasi email</h2>
        {msg && <div className="alert alert-success">{msg}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        <Link className="btn btn-secondary" to="/">
          Ke dashboard
        </Link>
      </div>
    </div>
  );
}

function DashboardShell({
  me,
  ws,
  setWorkspaceId,
  onLogout,
  reloadMe,
}: {
  me: Me;
  ws: Workspace;
  setWorkspaceId: (id: string) => void;
  onLogout: () => void;
  reloadMe: () => Promise<void>;
}) {
  const nav = [
    { to: "/", label: "Ringkasan" },
    { to: "/profil-bisnis", label: "Profil bisnis" },
    { to: "/katalog", label: "Katalog" },
    { to: "/pelanggan", label: "Pelanggan" },
    { to: "/invoice", label: "Invoice" },
    { to: "/verifikasi", label: "Verifikasi" },
    { to: "/whatsapp", label: "WhatsApp" },
    { to: "/billing", label: "Langganan" },
  ];
  const loc = useLocation();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">T</div>
          <div>
            <div className="brand-name">TandaUsaha</div>
            <span className="brand-tag">Dashboard usaha</span>
          </div>
        </div>
        <div style={{ padding: "0 8px 8px" }}>
          <div className="small" style={{ color: "#a8b8ae", marginBottom: 6 }}>
            Workspace aktif
          </div>
          <select
            className="ws-select"
            value={ws.workspaceId}
            onChange={(e) => setWorkspaceId(e.target.value)}
            style={{ width: "100%" }}
          >
            {me.workspaces.map((w) => (
              <option key={w.workspaceId} value={w.workspaceId}>
                {w.workspaceName}
              </option>
            ))}
          </select>
        </div>
        <div className="nav-group">Menu</div>
        {nav.map((n) => (
          <Link
            key={n.to}
            to={n.to}
            className={`nav-item ${loc.pathname === n.to || (n.to !== "/" && loc.pathname.startsWith(n.to)) ? "active" : ""}`}
          >
            {n.label}
          </Link>
        ))}
        {me.user.isPlatformAdmin && (
          <>
            <div className="nav-group">Platform</div>
            <Link
              to="/admin"
              className={`nav-item ${loc.pathname.startsWith("/admin") ? "active" : ""}`}
            >
              Admin platform
            </Link>
          </>
        )}
        <div className="sidebar-footer">
          <div style={{ fontWeight: 600, color: "#e8efe9" }}>{me.user.name}</div>
          <div className="small">{me.user.email}</div>
          {!me.user.emailVerifiedAt && (
            <div className="small" style={{ color: "#f2c98a", marginTop: 8 }}>
              Email belum diverifikasi.
            </div>
          )}
          <button className="nav-item" onClick={onLogout} style={{ marginTop: 10, paddingLeft: 0 }}>
            Keluar
          </button>
        </div>
      </aside>
      <main className="main">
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
                href={`${import.meta.env.VITE_APP_URL ?? "http://localhost:4321"}/${ws.businessSlug}`}
                target="_blank"
                rel="noreferrer"
              >
                Lihat halaman publik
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
            <Route path="/whatsapp" element={<WhatsAppPage ws={ws} />} />
            <Route path="/billing" element={<BillingPage ws={ws} reloadMe={reloadMe} />} />
            <Route
              path="/admin"
              element={me.user.isPlatformAdmin ? <AdminPage /> : <Navigate to="/" />}
            />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </div>
      </main>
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
            {biz.data?.isPublished ? "Terbit" : "Draft"}
          </div>
          <div className="stat-note">Slug: {biz.data?.slug ?? "-"}</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Pelanggan</div>
          <div className="stat-value">{customers.data?.length ?? 0}</div>
          <div className="stat-note">Total pelanggan tersimpan</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Invoice lunas</div>
          <div className="stat-value" style={{ fontSize: 22 }}>
            {formatIDR(totalPaid)}
          </div>
          <div className="stat-note">Akumulasi nominal lunas</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Sisa tagihan</div>
          <div className="stat-value" style={{ fontSize: 22 }}>
            {formatIDR(outstanding)}
          </div>
          <div className="stat-note">Belum dibayar/parsial</div>
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Langkah cepat</h3>
          <p className="card-sub">Mulai dari fondasi yang paling penting.</p>
          <div className="stack" style={{ gap: 10 }}>
            <Link className="btn btn-secondary" to="/profil-bisnis">
              Lengkapi profil bisnis
            </Link>
            <Link className="btn btn-secondary" to="/katalog">
              Tambah produk/layanan
            </Link>
            <Link className="btn btn-secondary" to="/invoice">
              Buat invoice pertama
            </Link>
            <Link className="btn btn-secondary" to="/verifikasi">
              Ajukan verifikasi bisnis
            </Link>
          </div>
        </div>
        <div className="card card-pad">
          <h3 className="card-title">Invoice terbaru</h3>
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
                  <div>
                    <div style={{ fontWeight: 600 }}>
                      {i.invoiceNumber ?? "(draft)"} - {i.customerName}
                    </div>
                    <div className="small muted">{formatIDR(i.totalMinor)}</div>
                  </div>
                  <StatusBadge status={i.status} />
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
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<{ url: string; qrDataUrl: string } | null>(null);
  const set = (k: string, v: any) => setData((d: any) => ({ ...d, [k]: v }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const saved = await api(`/api/workspaces/${ws.workspaceId}/business`, {
        method: "PUT",
        body: JSON.stringify(data),
      });
      setData(saved);
      setMsg("Profil bisnis disimpan.");
    } catch (e) {
      setErr(getError(e));
    } finally {
      setBusy(false);
    }
  };
  const upload = async (kind: "logo" | "cover", file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    setErr("");
    setMsg("");
    try {
      const saved = await api(`/api/workspaces/${ws.workspaceId}/business/${kind}`, {
        method: "POST",
        body: fd,
      });
      setData(saved);
      setMsg(`${kind === "logo" ? "Logo" : "Cover"} diperbarui.`);
    } catch (e) {
      setErr(getError(e));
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
      setErr(getError(e));
    }
  };
  const loadQr = async () => {
    try {
      setQr(await api(`/api/workspaces/${ws.workspaceId}/business/qr`));
    } catch (e) {
      setErr(getError(e));
    }
  };

  if (loading) return <p>Memuat profil...</p>;
  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return null;
  const publicUrl = `${import.meta.env.VITE_APP_URL ?? "http://localhost:4321"}/${data.slug}`;
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Profil bisnis</h2>
          <p>Kelola identitas publik usaha Anda.</p>
        </div>
        <div className="btn-row">
          <button className="btn btn-secondary" onClick={togglePublish}>
            {data.isPublished ? "Jadikan draft" : "Terbitkan"}
          </button>
          <button className="btn btn-secondary" onClick={loadQr}>
            Lihat QR
          </button>
          <a className="btn btn-secondary" href={publicUrl} target="_blank" rel="noreferrer">
            Preview publik
          </a>
        </div>
      </div>
      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}
      <form onSubmit={save} className="stack">
        <div className="card card-pad">
          <h3 className="card-title">Informasi utama</h3>
          <div className="form-grid">
            <Field label="Nama bisnis">
              <input
                value={data.name || ""}
                onChange={(e) => set("name", e.target.value)}
                required
              />
            </Field>
            <Field label="Slug URL" hint={`URL publik: ${publicUrl}`}>
              <input
                value={data.slug || ""}
                onChange={(e) => set("slug", e.target.value)}
                required
              />
            </Field>
            <Field label="Kategori">
              <input
                value={data.category || ""}
                onChange={(e) => set("category", e.target.value)}
                placeholder="Contoh: Kuliner"
              />
            </Field>
            <Field label="Lokasi">
              <input
                value={data.location || ""}
                onChange={(e) => set("location", e.target.value)}
                placeholder="Kota, Provinsi"
              />
            </Field>
          </div>
          <Field label="Deskripsi">
            <textarea
              value={data.description || ""}
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
          <Field label="Alamat">
            <textarea value={data.address || ""} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <div className="form-grid">
            <Field label="Jam operasional">
              <input
                value={data.openingHours || ""}
                onChange={(e) => set("openingHours", e.target.value)}
                placeholder="Senin-Jumat 09.00-17.00"
              />
            </Field>
            <Field label="WhatsApp">
              <input
                value={data.whatsapp || ""}
                onChange={(e) => set("whatsapp", e.target.value)}
                placeholder="628xxxxxxxxxx"
              />
            </Field>
            <Field label="Telepon">
              <input value={data.phone || ""} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label="Email bisnis">
              <input value={data.email || ""} onChange={(e) => set("email", e.target.value)} />
            </Field>
            <Field label="Website">
              <input
                value={data.website || ""}
                onChange={(e) => set("website", e.target.value)}
                placeholder="https://..."
              />
            </Field>
            <Field label="Instagram">
              <input
                value={data.instagram || ""}
                onChange={(e) => set("instagram", e.target.value)}
                placeholder="@usaha"
              />
            </Field>
            <Field label="Facebook">
              <input
                value={data.facebook || ""}
                onChange={(e) => set("facebook", e.target.value)}
              />
            </Field>
            <Field label="TikTok">
              <input value={data.tiktok || ""} onChange={(e) => set("tiktok", e.target.value)} />
            </Field>
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" disabled={busy} type="submit">
              {busy ? "Menyimpan..." : "Simpan profil"}
            </button>
          </div>
        </div>
      </form>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Logo</h3>
          <p className="card-sub">JPG/PNG/WEBP, maks 5MB.</p>
          {data.logoUrl && (
            <img
              src={data.logoUrl}
              alt="Logo"
              style={{
                width: 96,
                height: 96,
                objectFit: "cover",
                borderRadius: 12,
                marginBottom: 12,
              }}
            />
          )}
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload("logo", f);
            }}
          />
        </div>
        <div className="card card-pad">
          <h3 className="card-title">Cover</h3>
          <p className="card-sub">Gambar sampul halaman publik.</p>
          {data.coverUrl && (
            <img
              src={data.coverUrl}
              alt="Cover"
              style={{
                width: "100%",
                maxHeight: 180,
                objectFit: "cover",
                borderRadius: 12,
                marginBottom: 12,
              }}
            />
          )}
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload("cover", f);
            }}
          />
        </div>
      </div>
      {qr && (
        <div className="card card-pad">
          <h3 className="card-title">QR Code profil</h3>
          <p className="card-sub">Arahkan pelanggan ke {qr.url}</p>
          <img src={qr.qrDataUrl} alt="QR profil" style={{ width: 220, height: 220 }} />
          <div style={{ marginTop: 10 }}>
            <a className="btn btn-secondary" href={qr.qrDataUrl} download={`qr-${data.slug}.png`}>
              Unduh QR
            </a>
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
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      await api(`/api/workspaces/${ws.workspaceId}/catalog`, {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          description: form.description,
          priceMinor: form.priceMinor === "" ? null : Number(form.priceMinor),
          isActive: !!form.isActive,
        }),
      });
      setForm({ name: "", description: "", priceMinor: "", isActive: true });
      setMsg("Item ditambahkan.");
      await reload();
    } catch (e) {
      setErr(getError(e));
    }
  };
  const remove = async (id: string) => {
    if (!confirm("Hapus item ini?")) return;
    await api(`/api/workspaces/${ws.workspaceId}/catalog/${id}`, { method: "DELETE" });
    await reload();
  };
  const uploadImage = async (id: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    await api(`/api/workspaces/${ws.workspaceId}/catalog/${id}/image`, {
      method: "POST",
      body: fd,
    });
    await reload();
  };
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Katalog</h2>
          <p>Produk dan layanan yang tampil di halaman publik.</p>
        </div>
      </div>
      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Tambah item</h3>
          <form onSubmit={save}>
            <Field label="Nama">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </Field>
            <Field label="Deskripsi">
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <Field label="Harga (Rupiah, opsional)">
              <input
                type="number"
                min="0"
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
          <h3 className="card-title">Daftar item</h3>
          {loading ? (
            <p>Memuat...</p>
          ) : error ? (
            <div className="alert alert-error">{error}</div>
          ) : (data ?? []).length === 0 ? (
            <div className="empty">
              <h3>Belum ada item</h3>
            </div>
          ) : (
            <ul className="list">
              {(data ?? []).map((item: any) => (
                <li key={item.id}>
                  <div className="spread">
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      {item.imageUrl && (
                        <img
                          src={item.imageUrl}
                          alt=""
                          style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8 }}
                        />
                      )}
                      <div>
                        <div style={{ fontWeight: 600 }}>{item.name}</div>
                        <div className="small muted">
                          {item.priceMinor === null
                            ? "Harga hubungi"
                            : "Rp " + Number(item.priceMinor).toLocaleString("id-ID")}
                        </div>
                      </div>
                    </div>
                    <div className="btn-row">
                      <label className="btn btn-secondary btn-sm">
                        Foto
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadImage(item.id, f);
                          }}
                        />
                      </label>
                      <button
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
  const [err, setErr] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await api(`/api/workspaces/${ws.workspaceId}/customers`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      setForm({ name: "", email: "", phone: "", address: "", notes: "" });
      await reload();
    } catch (e) {
      setErr(getError(e));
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
      {err && <div className="alert alert-error">{err}</div>}
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Tambah pelanggan</h3>
          <form onSubmit={save}>
            <Field label="Nama">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </Field>
            <Field label="Email">
              <input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </Field>
            <Field label="Telepon">
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </Field>
            <Field label="Alamat">
              <textarea
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary">Simpan</button>
            </div>
          </form>
        </div>
        <div className="card card-pad">
          <h3 className="card-title">Daftar pelanggan</h3>
          {loading ? (
            <p>Memuat...</p>
          ) : error ? (
            <div className="alert alert-error">{error}</div>
          ) : (data ?? []).length === 0 ? (
            <div className="empty">
              <h3>Belum ada pelanggan</h3>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Kontak</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {(data ?? []).map((c: any) => (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.name}</div>
                        <div className="small muted">{c.address}</div>
                      </td>
                      <td>
                        <div className="small">{c.email}</div>
                        <div className="small">{c.phone}</div>
                      </td>
                      <td>
                        <button className="btn btn-danger btn-sm" onClick={() => void remove(c.id)}>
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
  const [selected, setSelected] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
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
    setErr("");
    setMsg("");
    const payload = {
      ...form,
      discountMinor: Number(form.discountMinor || 0),
      taxPercent: Number(form.taxPercent || 0),
      lines: form.lines.map((l: any) => ({
        description: l.description,
        quantity: Number(l.quantity),
        unitPriceMinor: Number(l.unitPriceMinor),
      })),
    };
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
      setMsg("Invoice disimpan.");
      await reload();
    } catch (e) {
      setErr(getError(e));
    }
  };

  const act = async (id: string, action: string, body?: any) => {
    setErr("");
    setMsg("");
    try {
      await api(`/api/workspaces/${ws.workspaceId}/invoices/${id}/${action}`, {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
      setMsg("Aksi berhasil.");
      await reload();
      if (selected?.id === id) {
        const detail = await api<any>(`/api/workspaces/${ws.workspaceId}/invoices/${id}`);
        setSelected(detail);
      }
    } catch (e) {
      setErr(getError(e));
    }
  };
  const view = async (id: string) => {
    try {
      setSelected(await api(`/api/workspaces/${ws.workspaceId}/invoices/${id}`));
      setShowForm(false);
    } catch (e) {
      setErr(getError(e));
    }
  };
  const createLink = async (id: string) => {
    try {
      const r = await api<any>(`/api/workspaces/${ws.workspaceId}/invoices/${id}/public-link`, {
        method: "POST",
      });
      setMsg(`Tautan pelanggan: ${r.url}`);
    } catch (e) {
      setErr(getError(e));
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
      setMsg("Pembayaran dicatat.");
      await reload();
      if (selected?.id === id)
        setSelected(await api(`/api/workspaces/${ws.workspaceId}/invoices/${id}`));
    } catch (e) {
      setErr(getError(e));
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
      {msg && (
        <div className="alert alert-success" style={{ whiteSpace: "pre-wrap" }}>
          {msg}
        </div>
      )}
      {err && <div className="alert alert-error">{err}</div>}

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
                  required
                />
              </Field>
              <Field label="Email pelanggan">
                <input
                  value={form.customerEmail}
                  onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                />
              </Field>
              <Field label="Alamat pelanggan">
                <input
                  value={form.customerAddress}
                  onChange={(e) => setForm({ ...form, customerAddress: e.target.value })}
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
                  min="0"
                  value={form.discountMinor}
                  onChange={(e) => setForm({ ...form, discountMinor: e.target.value })}
                />
              </Field>
              <Field label="Pajak (%)">
                <input
                  type="number"
                  min="0"
                  max="100"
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
                    required
                  />
                </Field>
                <div className="row" style={{ alignItems: "end" }}>
                  <div style={{ flex: 1 }}>
                    <Field label={i === 0 ? "Qty" : ""}>
                      <input
                        type="number"
                        min="1"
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
                        min="0"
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
              <a
                className="btn btn-secondary btn-sm"
                href={`/api/workspaces/${ws.workspaceId}/invoices/${selected.id}/pdf`}
                target="_blank"
                rel="noreferrer"
              >
                PDF
              </a>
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
        <h3 className="card-title">Daftar invoice</h3>
        {loading ? (
          <p>Memuat...</p>
        ) : error ? (
          <div className="alert alert-error">{error}</div>
        ) : (data ?? []).length === 0 ? (
          <div className="empty">
            <h3>Belum ada invoice</h3>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nomor</th>
                  <th>Pelanggan</th>
                  <th>Jatuh tempo</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((inv: any) => (
                  <tr key={inv.id}>
                    <td className="mono">{inv.invoiceNumber ?? "(draft)"}</td>
                    <td>{inv.customerName}</td>
                    <td>{String(inv.dueDate).slice(0, 10)}</td>
                    <td>{formatIDR(inv.totalMinor)}</td>
                    <td>
                      <StatusBadge status={inv.status} />
                    </td>
                    <td>
                      <button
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
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    address: "",
    websiteOrSocial: "",
    notes: "",
    declarationAccepted: false,
  });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      await api(`/api/workspaces/${ws.workspaceId}/verification`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      setMsg("Permintaan verifikasi dikirim. Tim TandaUsaha akan meninjau.");
      await reload();
    } catch (e) {
      setErr(getError(e));
    }
  };
  const uploadDoc = async (requestId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    try {
      await api(`/api/workspaces/${ws.workspaceId}/verification/${requestId}/documents`, {
        method: "POST",
        body: fd,
      });
      setMsg("Dokumen diunggah.");
      await reload();
    } catch (e) {
      setErr(getError(e));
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
      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}
      <div className="alert alert-info">
        Status yang ditampilkan memisahkan: (1) informasi yang dinyatakan sendiri, (2) verifikasi
        kontak jika ada, (3) dokumen yang ditinjau TandaUsaha. Kami tidak mengklaim kepatuhan hukum
        atau keamanan absolut.
      </div>
      <div className="grid grid-2">
        <div className="card card-pad">
          <h3 className="card-title">Ajukan verifikasi</h3>
          <form onSubmit={submit}>
            <Field label="Nama legal usaha">
              <input
                value={form.businessLegalName}
                onChange={(e) => setForm({ ...form, businessLegalName: e.target.value })}
                required
              />
            </Field>
            <Field label="Jenis usaha">
              <input
                value={form.businessType}
                onChange={(e) => setForm({ ...form, businessType: e.target.value })}
                placeholder="UMKM / CV / PT / Perseorangan"
                required
              />
            </Field>
            <Field label="Nama kontak">
              <input
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                required
              />
            </Field>
            <Field label="Email kontak">
              <input
                type="email"
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                required
              />
            </Field>
            <Field label="Telepon kontak">
              <input
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                required
              />
            </Field>
            <Field label="Alamat usaha">
              <textarea
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                required
              />
            </Field>
            <Field label="Website/sosial media (opsional)">
              <input
                value={form.websiteOrSocial}
                onChange={(e) => setForm({ ...form, websiteOrSocial: e.target.value })}
              />
            </Field>
            <Field label="Catatan (opsional)">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </Field>
            <label className="inline-check small">
              <input
                type="checkbox"
                checked={form.declarationAccepted}
                onChange={(e) => setForm({ ...form, declarationAccepted: e.target.checked })}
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
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadDoc(r.id, f);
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
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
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
      setMsg("Pengaturan integrasi disimpan.");
      await integ.reload();
    } catch (e) {
      setErr(getError(e));
    }
  };
  const createConv = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const c = await api<any>(`/api/workspaces/${ws.workspaceId}/whatsapp/conversations`, {
        method: "POST",
        body: JSON.stringify(newConv),
      });
      setNewConv({ customerName: "", customerPhone: "" });
      await convs.reload();
      await loadMessages(c);
    } catch (e) {
      setErr(getError(e));
    }
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setErr("");
    try {
      await api(
        `/api/workspaces/${ws.workspaceId}/whatsapp/conversations/${selected.id}/messages`,
        { method: "POST", body: JSON.stringify({ body: text }) },
      );
      setText("");
      await loadMessages(selected);
      await convs.reload();
    } catch (e) {
      setErr(getError(e));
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
      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}
      <div className="alert alert-info">
        Tautan "chat WhatsApp" sederhana berbeda dari WhatsApp Business Platform API resmi. Mode
        default di sini adalah <strong>mock lokal</strong> (tidak mengirim pesan nyata). Koneksi API
        resmi butuh kredensial/provider, template pesan, persetujuan Meta, dan biaya provider.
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
              />
            </Field>
            <Field label="Nomor WhatsApp">
              <input
                value={newConv.customerPhone}
                onChange={(e) => setNewConv({ ...newConv, customerPhone: e.target.value })}
                placeholder="628..."
                required
              />
            </Field>
            <button className="btn btn-primary btn-sm">Buat percakapan</button>
          </form>
          <div className="divider" />
          <h4 style={{ margin: "0 0 8px" }}>Daftar percakapan</h4>
          <ul className="list">
            {(convs.data ?? []).map((c: any) => (
              <li key={c.id}>
                <button
                  className="nav-item"
                  style={{ color: "var(--ink)", paddingLeft: 0 }}
                  onClick={() => void loadMessages(c)}
                >
                  <strong>{c.customerName || c.customerPhone}</strong>
                  <div className="small muted">{c.customerPhone}</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="card card-pad">
          <h3 className="card-title">Inbox</h3>
          {!selected ? (
            <div className="empty">
              <h3>Pilih percakapan</h3>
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
                  style={{ flex: 1, padding: 10, border: "1px solid #ccd8d1", borderRadius: 10 }}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Tulis pesan (mock)..."
                />
                <button className="btn btn-primary">Kirim</button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function BillingPage({ ws, reloadMe }: { ws: Workspace; reloadMe: () => Promise<void> }) {
  const { data, loading, error, reload } = useAsync<any>(
    () => api(`/api/workspaces/${ws.workspaceId}/billing`),
    [ws.workspaceId],
  );
  const plans = useAsync<any[]>(
    () => api(`/api/workspaces/${ws.workspaceId}/billing/plans`),
    [ws.workspaceId],
  );
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const changePlan = async (planId: string) => {
    setErr("");
    setMsg("");
    try {
      const r = await api<any>(`/api/workspaces/${ws.workspaceId}/billing/checkout`, {
        method: "POST",
        body: JSON.stringify({ planId }),
      });
      setMsg(r.message || "Paket diperbarui.");
      await reload();
      await reloadMe();
    } catch (e) {
      setErr(getError(e));
    }
  };
  const cancel = async () => {
    setErr("");
    setMsg("");
    try {
      await api(`/api/workspaces/${ws.workspaceId}/billing/cancel`, { method: "POST" });
      setMsg("Paket dikembalikan ke Gratis.");
      await reload();
      await reloadMe();
    } catch (e) {
      setErr(getError(e));
    }
  };
  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h2>Langganan</h2>
          <p>
            Paket dan batas fitur workspace. Harga berlabel "contoh" adalah placeholder yang bisa
            dikonfigurasi.
          </p>
        </div>
      </div>
      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}
      <div className="alert alert-warn">
        Pembayaran nyata belum aktif. Checkout di lingkungan ini menggunakan provider mock (tanpa
        tagihan nyata). Integrasi payment gateway Indonesia perlu konfigurasi, verifikasi, dan
        kepatuhan yang sesuai.
      </div>
      <div className="card card-pad">
        <h3 className="card-title">Paket saat ini</h3>
        {loading ? (
          <p>Memuat...</p>
        ) : error ? (
          <div className="alert alert-error">{error}</div>
        ) : (
          <div className="row">
            <StatusBadge status={data?.subscription?.status ?? "active"} />
            <strong>{data?.plan?.name}</strong>
            <span className="muted">({data?.planId})</span>
          </div>
        )}
        {ws.role === "owner" && (
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => void cancel()}>
              Kembali ke Gratis
            </button>
          </div>
        )}
      </div>
      <div className="grid grid-3">
        {(plans.data ?? []).map((p: any) => (
          <div
            className="card card-pad"
            key={p.id}
            style={{ borderColor: p.id === ws.planId ? "var(--brand)" : undefined }}
          >
            <h3 className="card-title">{p.name}</h3>
            <div style={{ fontSize: 28, fontWeight: 800, margin: "8px 0" }}>
              {p.priceIdrMonthly === 0
                ? "Rp0"
                : `Rp${Number(p.priceIdrMonthly).toLocaleString("id-ID")}`}
              <span className="small muted" style={{ fontWeight: 500 }}>
                /bulan
              </span>
            </div>
            <p className="small muted">{p.description}</p>
            <ul className="small" style={{ paddingLeft: 18, color: "var(--muted)" }}>
              <li>{p.limits.maxMembers} anggota</li>
              <li>{p.limits.maxCatalogItems} item katalog</li>
              <li>{p.limits.maxInvoicesPerMonth} invoice/bulan</li>
              <li>{p.limits.maxWhatsappMessagesPerMonth} pesan WhatsApp keluar/bulan</li>
              <li>PDF invoice: {p.limits.invoicePdf ? "Ya" : "Tidak"}</li>
            </ul>
            {ws.role === "owner" && p.id !== ws.planId && p.id !== "free" && (
              <button className="btn btn-primary" onClick={() => void changePlan(p.id)}>
                Pilih (mock)
              </button>
            )}
            {p.id === ws.planId && <span className="badge badge-green">Paket aktif</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function AdminPage() {
  const stats = useAsync<any>(() => api("/api/admin/stats"), []);
  const businesses = useAsync<any[]>(() => api("/api/admin/businesses"), []);
  const verifications = useAsync<any[]>(() => api("/api/admin/verification-requests"), []);
  const reports = useAsync<any[]>(() => api("/api/admin/reports"), []);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const review = async (id: string, action: string) => {
    const note = prompt("Catatan review:") ?? "";
    try {
      await api(`/api/admin/verification-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ action, note }),
      });
      setMsg("Review disimpan.");
      await verifications.reload();
      await businesses.reload();
    } catch (e) {
      setErr(getError(e));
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
      setErr(getError(e));
    }
  };
  const restore = async (workspaceId: string) => {
    try {
      await api(`/api/admin/workspaces/${workspaceId}/restore`, { method: "POST" });
      await businesses.reload();
    } catch (e) {
      setErr(getError(e));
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
      setErr(getError(e));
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
      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}
      <div className="grid grid-4">
        {[
          ["Pengguna", stats.data?.users],
          ["Workspace", stats.data?.workspaces],
          ["Bisnis terbit", stats.data?.publishedBusinesses],
          ["Invoice", stats.data?.invoices],
          ["Verifikasi pending", stats.data?.pendingVerifications],
          ["Laporan terbuka", stats.data?.openReports],
        ].map(([label, val]) => (
          <div className="card stat" key={String(label)}>
            <div className="stat-label">{label}</div>
            <div className="stat-value">{val ?? "-"}</div>
          </div>
        ))}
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
                        <a
                          href={`/api/admin/verification-documents/${d.id}/download`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {d.originalName}
                        </a>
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
