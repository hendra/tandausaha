import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  passwordSchema,
} from "@tandausaha/shared";
import { api, PUBLIC_APP_URL } from "../api";
import { requireSupabase } from "../lib/supabase";
import { LogoMark } from "./LogoMark";
import { TURNSTILE_SITE_KEY, TurnstileWidget } from "./TurnstileWidget";
import "../auth.css";

function getError(err: unknown) {
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string") return err.message;
  return "Terjadi kesalahan";
}

function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="tu-auth-logo">
      <LogoMark className="tu-auth-logo-mark" size={38} light={light} />
      <span
        className={`tu-auth-logo-text${light ? " tu-auth-logo-text--light" : ""}`}
      >
        TandaUsaha
      </span>
    </span>
  );
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return open ? (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <path d="m2 2 20 20" />
    </svg>
  ) : (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  placeholder = "Masukkan kata sandi",
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="tu-auth-input-wrap">
      <input
        id={id}
        type={show ? "text" : "password"}
        className="tu-auth-input tu-auth-input--pw"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required
        minLength={8}
        maxLength={72}
      />
      <button
        type="button"
        className="tu-auth-pw-toggle"
        aria-label={show ? "Sembunyikan kata sandi" : "Lihat kata sandi"}
        onClick={() => setShow((prev) => !prev)}
      >
        <EyeIcon open={show} />
      </button>
    </div>
  );
}

const HIGHLIGHTS = [
  "Profil publik & katalog dengan tautan tandausaha.id/nama-usaha",
  "Invoice digital UMKM dengan tautan aman untuk pelanggan",
  "Tombol WhatsApp langsung & QR code usaha siap cetak",
];

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="tu-auth-shell">
      <aside className="tu-auth-aside">
        <div aria-hidden="true" className="tu-auth-glow-tr" />
        <div aria-hidden="true" className="tu-auth-glow-bl" />

        <a href={PUBLIC_APP_URL} className="tu-auth-logo">
          <Logo light />
        </a>

        <div className="tu-auth-aside-body">
          <span className="tu-auth-eyebrow">Platform identitas digital UMKM</span>
          <h2 className="tu-auth-aside-title">Satu tautan untuk usaha yang lebih dipercaya.</h2>
          <p className="tu-auth-aside-sub">
            Kelola halaman bisnis online, katalog produk, invoice digital, dan kontak WhatsApp pelanggan dari satu workspace.
          </p>
          <ul className="tu-auth-points">
            {HIGHLIGHTS.map((item) => (
              <li key={item}>
                <span className="tu-auth-check">
                  <CheckIcon />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="tu-auth-preview-card" aria-hidden="true">
          <div className="tu-auth-preview-top">
            <div>
              <div className="tu-auth-preview-name">Kopi Nusantara · Bandung</div>
              <div className="tu-auth-preview-slug">tandausaha.id/kopi-nusantara</div>
            </div>
            <span className="tu-auth-preview-badge">Profil aktif</span>
          </div>
        </div>
      </aside>

      <main className="tu-auth-main">
        <div className="tu-auth-mobile-bar">
          <a href={PUBLIC_APP_URL} className="tu-auth-logo tu-auth-mobile-logo">
            <Logo />
          </a>
          <a href={PUBLIC_APP_URL} className="tu-auth-home-link">
            ← Beranda
          </a>
        </div>
        <div className="tu-auth-card">{children}</div>
      </main>
    </div>
  );
}

export function AuthLoading() {
  return (
    <AuthShell>
      <p className="tu-auth-sub" style={{ margin: 0, textAlign: "center" }}>
        Memuat workspace Anda...
      </p>
    </AuthShell>
  );
}

export function AuthPage({
  mode,
  onAuthed,
  nextPath,
}: {
  mode: "login" | "register";
  onAuthed: () => Promise<void>;
  nextPath?: string;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  useEffect(() => {
    setCaptchaToken("");
    setError("");
    setInfoMsg("");
  }, [mode]);

  const previewSlug = slugify(workspaceName) || "nama-usaha-anda";

  const signInWithGoogle = async () => {
    setError("");
    setInfoMsg("");
    setOauthBusy(true);
    try {
      const sb = requireSupabase();
      const target = nextPath && nextPath.startsWith("/") ? nextPath : "/";
      const { error: err } = await sb.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}${target}`,
        },
      });
      if (err) throw err;
    } catch (err) {
      setError(getError(err));
      setOauthBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfoMsg("");

    if (mode === "register") {
      const check = registerSchema.safeParse({
        name,
        email,
        password,
        workspaceName: workspaceName.trim() || undefined,
      });
      if (!check.success) {
        setError(check.error.issues[0]?.message ?? "Data pendaftaran tidak valid.");
        return;
      }
    } else {
      const check = loginSchema.safeParse({ email, password });
      if (!check.success) {
        setError(check.error.issues[0]?.message ?? "Email atau kata sandi tidak valid.");
        return;
      }
    }

    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setError("Selesaikan verifikasi keamanan terlebih dahulu.");
      return;
    }

    setBusy(true);
    try {
      const sb = requireSupabase();
      if (mode === "register") {
        const { error: err } = await sb.auth.signUp({
          email,
          password,
          options: {
            data: { name },
            emailRedirectTo: `${window.location.origin}/verifikasi-email`,
            captchaToken: TURNSTILE_SITE_KEY ? captchaToken : undefined,
          },
        });
        if (err) throw err;
        const { data: sess } = await sb.auth.getSession();
        if (sess.session) {
          await api("/api/auth/bootstrap", {
            method: "POST",
            body: JSON.stringify({ workspaceName: workspaceName || undefined, name }),
          });
          await onAuthed();
        } else {
          setInfoMsg("Pendaftaran berhasil. Cek email Anda untuk tautan verifikasi, lalu masuk.");
        }
      } else {
        const { error: err } = await sb.auth.signInWithPassword({
          email,
          password,
          options: {
            captchaToken: TURNSTILE_SITE_KEY ? captchaToken : undefined,
          },
        });
        if (err) throw err;
        await api("/api/auth/bootstrap", { method: "POST", body: JSON.stringify({}) });
        await onAuthed();
      }
    } catch (err) {
      setError(getError(err));
    } finally {
      if (TURNSTILE_SITE_KEY) {
        setCaptchaToken("");
        setCaptchaResetKey((k) => k + 1);
      }
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <div className="tu-auth-tabs" role="tablist" aria-label="Pilih mode autentikasi">
        <Link to={nextPath ? `/masuk?next=${encodeURIComponent(nextPath)}` : "/masuk"} className={`tu-auth-tab ${mode === "login" ? "tu-auth-tab--active" : ""}`}>
          Masuk
        </Link>
        <Link to={nextPath ? `/daftar?next=${encodeURIComponent(nextPath)}` : "/daftar"} className={`tu-auth-tab ${mode === "register" ? "tu-auth-tab--active" : ""}`}>
          Daftar gratis
        </Link>
      </div>

      <h1 className="tu-auth-title">
        {mode === "login" ? "Masuk ke workspace Anda" : "Buat akun & profil usaha"}
      </h1>
      <p className="tu-auth-sub">
        {mode === "login"
          ? "Kelola profil bisnis, katalog, invoice digital, dan pesan pelanggan."
          : "Mulai gratis dalam hitungan menit, tanpa domain atau hosting sendiri."}
      </p>

      {error && <div className="tu-auth-alert tu-auth-alert--error">{error}</div>}
      {infoMsg && <div className="tu-auth-alert tu-auth-alert--success">{infoMsg}</div>}

      <button
        type="button"
        className="tu-auth-google-btn"
        disabled={busy || oauthBusy}
        onClick={signInWithGoogle}
      >
        <GoogleIcon />
        <span>
          {oauthBusy
            ? "Mengarahkan ke Google..."
            : mode === "login"
              ? "Masuk dengan Google"
              : "Daftar dengan Google"}
        </span>
      </button>

      <div className="tu-auth-divider" aria-hidden="true">
        <span>atau dengan email</span>
      </div>

      <form onSubmit={submit}>
        {mode === "register" && (
          <div className="tu-auth-field">
            <div className="tu-auth-row-2">
              <div>
                <label htmlFor="auth-name" className="tu-auth-label">
                  Nama lengkap
                </label>
                <input
                  id="auth-name"
                  className="tu-auth-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="cth. Budi Santoso"
                  autoComplete="name"
                  minLength={2}
                  maxLength={100}
                  required
                />
              </div>
              <div>
                <label htmlFor="auth-workspace" className="tu-auth-label">
                  Nama usaha <span className="tu-auth-opt">(opsional)</span>
                </label>
                <input
                  id="auth-workspace"
                  className="tu-auth-input"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="cth. Kopi Nusantara"
                  minLength={2}
                  maxLength={100}
                />
              </div>
            </div>
            <div className="tu-auth-hint">
              Pratinjau tautan: <span className="tu-auth-slug-hint">tandausaha.id/{previewSlug}</span>
            </div>
          </div>
        )}

        <div className="tu-auth-field">
          <label htmlFor="auth-email" className="tu-auth-label">
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            className="tu-auth-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@usahaanda.com"
            autoComplete="email"
            maxLength={254}
            required
          />
        </div>

        <div className="tu-auth-field">
          <div className="tu-auth-label-row">
            <label htmlFor="auth-password" className="tu-auth-label">
              Kata sandi
            </label>
            {mode === "login" && (
              <Link to="/lupa-password" className="tu-auth-forgot">
                Lupa kata sandi?
              </Link>
            )}
          </div>
          <PasswordInput
            id="auth-password"
            value={password}
            onChange={setPassword}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
          {mode === "register" && <div className="tu-auth-hint">Minimal 8 karakter.</div>}
        </div>

        <TurnstileWidget
          action={mode === "login" ? "login" : "signup"}
          resetKey={captchaResetKey}
          onToken={setCaptchaToken}
        />

        <button className="tu-auth-submit" disabled={busy || oauthBusy} type="submit">
          {busy ? "Memproses..." : mode === "login" ? "Masuk ke dashboard" : "Buat akun gratis"}
        </button>
      </form>

      <p className="tu-auth-footer">
        {mode === "login" ? (
          <>
            Belum punya akun? <Link to="/daftar">Daftar gratis sekarang</Link>
          </>
        ) : (
          <>
            Sudah punya akun? <Link to="/masuk">Masuk di sini</Link>
          </>
        )}
      </p>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMsg("");
    const check = forgotPasswordSchema.safeParse({ email });
    if (!check.success) {
      setError(check.error.issues[0]?.message ?? "Format email tidak valid.");
      return;
    }
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setError("Selesaikan verifikasi keamanan terlebih dahulu.");
      return;
    }
    setBusy(true);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
        captchaToken: TURNSTILE_SITE_KEY ? captchaToken : undefined,
      });
      if (err) throw err;
      setMsg("Jika email terdaftar, tautan untuk mengatur ulang kata sandi telah dikirim ke kotak masuk Anda.");
    } catch (err) {
      setError(getError(err));
    } finally {
      if (TURNSTILE_SITE_KEY) {
        setCaptchaToken("");
        setCaptchaResetKey((k) => k + 1);
      }
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <Link to="/masuk" className="tu-auth-back">
        ← Kembali ke halaman masuk
      </Link>
      <h1 className="tu-auth-title">Lupa kata sandi?</h1>
      <p className="tu-auth-sub">
        Masukkan alamat email akun Anda. Kami akan mengirimkan tautan aman untuk membuat kata sandi baru.
      </p>

      {msg && <div className="tu-auth-alert tu-auth-alert--success">{msg}</div>}
      {error && <div className="tu-auth-alert tu-auth-alert--error">{error}</div>}

      <form onSubmit={submit}>
        <div className="tu-auth-field">
          <label htmlFor="forgot-email" className="tu-auth-label" style={{ marginBottom: "0.375rem" }}>
            Email terdaftar
          </label>
          <input
            id="forgot-email"
            type="email"
            className="tu-auth-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@usahaanda.com"
            autoComplete="email"
            maxLength={254}
            required
          />
        </div>
        <TurnstileWidget
          action="forgot_password"
          resetKey={captchaResetKey}
          onToken={setCaptchaToken}
        />
        <button className="tu-auth-submit" disabled={busy} type="submit">
          {busy ? "Mengirim tautan..." : "Kirim tautan reset"}
        </button>
        <Link className="tu-auth-secondary-btn" to="/masuk">
          Kembali ke Masuk
        </Link>
      </form>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMsg("");
    const check = passwordSchema.safeParse(password);
    if (!check.success) {
      setError(check.error.issues[0]?.message ?? "Kata sandi tidak valid.");
      return;
    }
    setBusy(true);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.auth.updateUser({ password });
      if (err) throw err;
      setMsg("Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.");
    } catch (err) {
      setError(getError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <h1 className="tu-auth-title">Atur kata sandi baru</h1>
      <p className="tu-auth-sub">Buat kata sandi baru minimal 8 karakter untuk mengamankan akun Anda.</p>

      {msg && (
        <div className="tu-auth-alert tu-auth-alert--success">
          {msg}{" "}
          <Link to="/masuk" style={{ fontWeight: 800, color: "inherit", textDecoration: "underline" }}>
            Masuk sekarang
          </Link>
        </div>
      )}
      {error && <div className="tu-auth-alert tu-auth-alert--error">{error}</div>}

      <form onSubmit={submit}>
        <div className="tu-auth-field">
          <label htmlFor="reset-password" className="tu-auth-label" style={{ marginBottom: "0.375rem" }}>
            Kata sandi baru
          </label>
          <PasswordInput
            id="reset-password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
          />
          <div className="tu-auth-hint">Minimal 8 karakter.</div>
        </div>
        <button className="tu-auth-submit" disabled={busy} type="submit">
          {busy ? "Menyimpan..." : "Simpan kata sandi"}
        </button>
      </form>
    </AuthShell>
  );
}

export function VerifyEmailPage({ onDone }: { onDone: () => Promise<void> }) {
  const [msg, setMsg] = useState("Memproses verifikasi email...");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const sb = requireSupabase();
        const { data } = await sb.auth.getSession();
        if (!data.session) {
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
    <AuthShell>
      <h1 className="tu-auth-title">Verifikasi email</h1>
      <p className="tu-auth-sub">Menyiapkan akun dan workspace TandaUsaha Anda.</p>
      {msg && <div className="tu-auth-alert tu-auth-alert--success">{msg}</div>}
      {error && <div className="tu-auth-alert tu-auth-alert--error">{error}</div>}
      <Link className="tu-auth-secondary-btn" to="/">
        Ke dashboard
      </Link>
    </AuthShell>
  );
}
