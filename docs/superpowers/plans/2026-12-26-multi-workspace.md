# Multi-Workspace Per Account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one account create and switch between many workspaces, each with exactly one business profile.

**Architecture:** Reuse the existing transactional `POST /api/workspaces` endpoint and dashboard workspace state. Add a focused modal component, wire it into the sidebar and mobile bar, and pin the database invariant with a DB integration test.

**Tech Stack:** React 19, TypeScript, Vite, Vitest, Hono, PostgreSQL, Zod, Bun workspaces.

**Spec:** `docs/superpowers/specs/2026-12-26-multi-workspace-design.md`

## Global Constraints

- Store money as integer minor units; not touched by this work.
- Use `createWorkspaceSchema` from `@tandausaha/shared` for dashboard input validation.
- Never expose or log secrets or `.env` values.
- Dashboard copy is Indonesian, matching existing UI.
- No em dash (U+2014) in user-visible text.
- Build `@tandausaha/shared` before downstream checks if it changes; it does not change in this plan.

## Review Focus

- Created workspace is selected immediately after `/api/auth/me` reloads, not after a stale localStorage selection wins.
- API or validation failure keeps the modal open, displays the error, and allows retry.
- Duplicate workspace names still produce distinct business profile slugs.
- Modal is keyboard accessible: labelled input, Escape closes, backdrop click closes, initial focus lands on input.
- Database rejects a second business profile for the same workspace.

---

### Task 1: Prove multi-workspace and one-profile invariants in API integration tests

**Files:**
- Modify: `apps/api/test/integration.db.test.ts` (append a test inside the existing `describe` block)

**Interfaces:**
- Consumes: existing `register(name, email, workspaceName)` helper returning `{ token, body }`, existing `authed(token, workspaceId)` helper, existing `app`, `pool`, and `json(response)`.
- Produces: integration test named `"one account can own multiple workspaces with exactly one business profile each"`.

- [ ] **Step 1: Add the integration test**

Append inside the final `describe` block, before its closing `});`:

```ts
it("one account can own multiple workspaces with exactly one business profile each", async () => {
  const account = await register("Owner Multi", "owner-multi@example.test", "Toko Utama");
  expect(account.res.status).toBe(201);
  const ws1 = account.body.data.workspace.id as string;

  const createWs = async (name: string) =>
    app.request("/api/workspaces", {
      method: "POST",
      headers: { ...(await authed(account.token)), "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });

  const secondRes = await createWs("Cabang Dua");
  const secondBody = await json(secondRes);
  expect(secondRes.status).toBe(201);
  const ws2 = secondBody.data.id as string;
  expect(ws2).not.toBe(ws1);

  const duplicateNameRes = await createWs("Toko Utama");
  const duplicateNameBody = await json(duplicateNameRes);
  expect(duplicateNameRes.status).toBe(201);
  const ws3 = duplicateNameBody.data.id as string;

  const me = await app.request("/api/auth/me", { headers: await authed(account.token) });
  const meBody = await json(me);
  const mine = meBody.data.workspaces.filter((w: any) => [ws1, ws2, ws3].includes(w.workspaceId));
  expect(mine).toHaveLength(3);
  expect(mine.every((w: any) => w.businessName && w.businessSlug)).toBe(true);

  const counts = await pool.query(
    `SELECT workspace_id, COUNT(*)::int AS count
     FROM business_profiles
     WHERE workspace_id = ANY($1::uuid[])
     GROUP BY workspace_id`,
    [[ws1, ws2, ws3]],
  );
  expect(counts.rows).toHaveLength(3);
  expect(counts.rows.every((row: any) => row.count === 1)).toBe(true);

  const slugs = await pool.query(
    `SELECT workspace_id, slug FROM business_profiles WHERE workspace_id = ANY($1::uuid[])`,
    [[ws1, ws2, ws3]],
  );
  expect(new Set(slugs.rows.map((row: any) => row.slug)).size).toBe(3);

  await expect(
    pool.query(
      `INSERT INTO business_profiles (workspace_id, name, slug) VALUES ($1, $2, $3)`,
      [ws2, "Profil Kedua", "profil-kedua-tidak-boleh-ada"],
    ),
  ).rejects.toMatchObject({ code: "23505" });
});
```

- [ ] **Step 2: Run the API integration test against a dedicated local test database**

Run: `TEST_DATABASE_URL=<dedicated-local-test-db-url> bun run --filter @tandausaha/api test -- test/integration.db.test.ts`
Expected: PASS. This test guards existing backend behavior; if it fails, fix the root cause in `apps/api/src/routes/workspaces.ts` or the schema without weakening the assertion.

- [ ] **Step 3: Commit**

```bash
git add apps/api/test/integration.db.test.ts
git commit -m "test: verify multi-workspace account with one business profile each"
```

### Task 2: Add create-workspace modal and dashboard wiring

**Files:**
- Create: `apps/dashboard/src/components/CreateWorkspaceModal.tsx`
- Create: `apps/dashboard/src/components/CreateWorkspaceModal.test.tsx`
- Modify: `apps/dashboard/src/App.tsx:13-31` (imports), `apps/dashboard/src/App.tsx:141-232` (loadMe and route wiring), `apps/dashboard/src/App.tsx:234-342` (shell props/sidebar), `apps/dashboard/src/App.tsx:344-367` (mobile bar)
- Modify: `apps/dashboard/src/styles.css` around `.ws-box` / `.ws-select`

**Interfaces:**
- Consumes: `api` from `../api`, `getError` from `../api`, `createWorkspaceSchema` from `@tandausaha/shared`, `POST /api/workspaces` returning `{ id: string; name: string; planId: string }`.
- Produces: `export function CreateWorkspaceModal(props: { open: boolean; onClose: () => void; onCreated: (workspaceId: string) => Promise<void> | void })`; `App` `loadMe(preferredWorkspaceId?: string)`; `DashboardShell` prop `onWorkspaceCreated: (workspaceId: string) => Promise<void>`.

- [ ] **Step 1: Write the failing component test**

Create `apps/dashboard/src/components/CreateWorkspaceModal.test.tsx`:

```tsx
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CreateWorkspaceModal } from "./CreateWorkspaceModal";

const baseProps = {
  onClose: () => {},
  onCreated: () => {},
};

describe("CreateWorkspaceModal", () => {
  it("renders nothing when closed", () => {
    expect(renderToStaticMarkup(<CreateWorkspaceModal open={false} {...baseProps} />)).toBe("");
  });

  it("renders an accessible form when open", () => {
    const html = renderToStaticMarkup(<CreateWorkspaceModal open {...baseProps} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('for="create-workspace-name"');
    expect(html).toContain('id="create-workspace-name"');
    expect(html).toContain("Tambah workspace");
    expect(html).toContain("Buat workspace");
  });
});
```

- [ ] **Step 2: Run the dashboard test to verify it fails**

Run: `bun run --filter @tandausaha/dashboard test`
Expected: FAIL because `./CreateWorkspaceModal` does not exist.

- [ ] **Step 3: Create `CreateWorkspaceModal.tsx`**

Implement the modal with:
- Props `{ open: boolean; onClose: () => void; onCreated: (workspaceId: string) => Promise<void> | void }`.
- Return `null` when `!open`.
- State: `name` (starts `""`), `error`, `busy`.
- Effect on `open`: when true, reset `name`/`error` and focus the input; register a `keydown` listener that calls `onClose()` on Escape and clean up on unmount/close.
- Backdrop click closes only when `event.target === event.currentTarget`.
- Markup uses existing classes `qr-modal-backdrop` and `qr-modal`, `role="dialog"`, `aria-modal="true"`, `aria-labelledby="create-workspace-title"`, an `h3` with id `create-workspace-title` and text `Tambah workspace`, close button labelled `Tutup`, a `form`, `.field` label `for="create-workspace-name"` and text `Nama usaha / workspace`, required input `id="create-workspace-name"` with `minLength={2}` and `maxLength={100}` and placeholder `Contoh: Kopi Nusantara Cabang 2`, hint `Setiap workspace memiliki satu profil bisnis. Profil default akan dibuat otomatis.`, inline `.alert.alert-error` for `error` with `role="alert"`, and action buttons `Batal` / `Buat workspace` with busy label `Membuat...`.
- Submit handler: `createWorkspaceSchema.safeParse({ name })`; on failure set first issue message or fallback `Nama workspace tidak valid.`; on success call `api<{ id: string }>("/api/workspaces", { method: "POST", body: JSON.stringify({ name: parsed.data.name }) })`, await `onCreated(created.id)`, then `onClose()`; on catch set `getError(err)`; always clear busy in `finally`.

- [ ] **Step 4: Add workspace-create button and modal wiring in `App.tsx`**

In `App.tsx`:
- Import `CreateWorkspaceModal`.
- Change `loadMe` to `const loadMe = async (preferredWorkspaceId?: string) => { ... }`. When choosing workspace after `/api/auth/me`, use:
  `const targetId = preferredWorkspaceId ?? workspaceId;`
  `const ws = data.workspaces.find((w) => w.workspaceId === targetId) ?? data.workspaces[0];`
- Pass a new `onWorkspaceCreated` prop to `DashboardShell`:
  ```tsx
  onWorkspaceCreated={async (id) => {
    setWorkspaceId(id);
    localStorage.setItem("tu_ws", id);
    await loadMe(id);
    navigate("/profil-bisnis");
  }}
  ```
- Update `DashboardShell` prop types to accept `onWorkspaceCreated: (workspaceId: string) => Promise<void>`.
- Add `const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);` inside `DashboardShell`.
- In `.ws-box`, after the select, render a full-width secondary button with text `+ Tambah workspace` and `onClick={() => setCreateWorkspaceOpen(true)}`.
- In `.mobile-bar`, after the mobile select, render a small secondary button with `aria-label="Tambah workspace"` and text `+`, opening the same modal.
- Render `<CreateWorkspaceModal open={createWorkspaceOpen} onClose={() => setCreateWorkspaceOpen(false)} onCreated={onWorkspaceCreated} />` inside `DashboardShell` (before closing shell root).
- In `styles.css`, add `.ws-add` and `.mobile-ws-add` styles near `.ws-select` and `.mobile-bar-ws`: high-contrast text, bordered translucent background matching the sidebar/mobile bar, minimum 36px touch height, cursor pointer, `:disabled` opacity, and focus-visible outline.

- [ ] **Step 5: Run component test and dashboard checks**

Run: `bun run --filter @tandausaha/dashboard test`
Expected: PASS for both modal tests.
Run: `bun run --filter @tandausaha/dashboard typecheck`
Expected: PASS with no TypeScript errors.
Run: `bun run --filter @tandausaha/dashboard build`
Expected: PASS and Vite build completes.

- [ ] **Step 6: Commit**

```bash
git add apps/dashboard/src/components/CreateWorkspaceModal.tsx apps/dashboard/src/components/CreateWorkspaceModal.test.tsx apps/dashboard/src/App.tsx apps/dashboard/src/styles.css
git commit -m "feat(dashboard): allow creating additional workspaces"
```

### Task 3: Full verification and documentation check

**Files:**
- Verify only; no new production edits expected beyond fixes from failed checks.

- [ ] **Step 1: Run repository-wide checks**

Run: `bun run typecheck`
Expected: PASS for all workspaces.
Run: `bun run test`
Expected: PASS for existing unit tests and new modal tests. Integration DB test runs only when its environment is configured per existing repo behavior.

- [ ] **Step 2: Confirm diff scope and status**

Run: `git status --short` and `git diff --stat`
Expected: only spec, plan, test, modal, dashboard App, and dashboard styles changes; no `.env`, secrets, or build artifacts.

- [ ] **Step 3: Commit any verification fixes**

If verification required changes, commit with:
```bash
git add <fixed-files>
git commit -m "fix: address multi-workspace verification findings"
```
