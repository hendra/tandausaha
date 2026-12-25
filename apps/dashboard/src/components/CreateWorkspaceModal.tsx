import { useEffect, useRef, useState, type FormEvent } from "react";
import { createWorkspaceSchema } from "@tandausaha/shared";
import { api, getError } from "../api";

export function CreateWorkspaceModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (workspaceId: string) => Promise<void> | void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    setName("");
    setError("");
    inputRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const parsed = createWorkspaceSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Nama workspace tidak valid.");
      return;
    }
    setBusy(true);
    try {
      const created = await api<{ id: string }>("/api/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: parsed.data.name }),
      });
      await onCreated(created.id);
      onClose();
    } catch (err) {
      setError(getError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="qr-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-workspace-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="qr-modal rise" style={{ textAlign: "left" }}>
        <div className="spread" style={{ alignItems: "flex-start" }}>
          <div>
            <h3 className="card-title" id="create-workspace-title">
              Tambah workspace
            </h3>
            <p className="small muted" style={{ margin: 0 }}>
              Buat workspace baru untuk usaha lain.
            </p>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Tutup"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginTop: 14 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ marginTop: 16 }}>
          <div className="field">
            <label htmlFor="create-workspace-name">Nama usaha / workspace</label>
            <input
              ref={inputRef}
              id="create-workspace-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              minLength={2}
              maxLength={100}
              placeholder="Contoh: Kopi Nusantara Cabang 2"
              disabled={busy}
              autoComplete="off"
            />
            <div className="field-hint">
              Setiap workspace memiliki satu profil bisnis. Profil default akan dibuat otomatis.
            </div>
          </div>
          <div className="form-actions" style={{ justifyContent: "flex-end" }}>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={onClose}
              disabled={busy}
            >
              Batal
            </button>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? "Membuat..." : "Buat workspace"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
