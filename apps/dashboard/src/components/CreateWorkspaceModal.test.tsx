// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateWorkspaceModal } from "./CreateWorkspaceModal";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));

vi.mock("../api", () => ({
  api: mocks.api,
  getError: (err: unknown) => (err instanceof Error ? err.message : "Terjadi kesalahan."),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mocks.api.mockReset();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
});

async function renderModal(open: boolean, onClose = vi.fn(), onCreated = vi.fn()) {
  await act(async () => {
    root.render(<CreateWorkspaceModal open={open} onClose={onClose} onCreated={onCreated} />);
  });
  return { onClose, onCreated };
}

async function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit(form: HTMLFormElement) {
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("CreateWorkspaceModal", () => {
  it("renders nothing when closed", async () => {
    await renderModal(false);
    expect(container.innerHTML).toBe("");
  });

  it("focuses the name input and labels the dialog when open", async () => {
    await renderModal(true);
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBe("create-workspace-title");
    const input = container.querySelector<HTMLInputElement>("#create-workspace-name")!;
    expect(input.labels?.[0]?.textContent).toBe("Nama usaha / workspace");
    expect(document.activeElement).toBe(input);
  });

  it("closes on Escape and backdrop click, but not inner clicks", async () => {
    const { onClose } = await renderModal(true);
    const backdrop = container.querySelector<HTMLElement>(".qr-modal-backdrop")!;
    const modal = container.querySelector<HTMLElement>(".qr-modal")!;

    await act(async () => {
      modal.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("keeps the modal open and shows a validation error for an invalid name", async () => {
    const { onClose } = await renderModal(true);
    const form = container.querySelector<HTMLFormElement>("form")!;

    await submit(form);

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("minimal 2 karakter");
    expect(mocks.api).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps the modal open on API failure and retries successfully", async () => {
    mocks.api
      .mockRejectedValueOnce(new Error("Gagal membuat workspace."))
      .mockResolvedValueOnce({ id: "ws-baru" });
    const { onClose, onCreated } = await renderModal(true);
    const input = container.querySelector<HTMLInputElement>("#create-workspace-name")!;
    const form = container.querySelector<HTMLFormElement>("form")!;

    await typeInto(input, "Cabang Dua");
    await submit(form);

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Gagal membuat workspace.");
    expect(onCreated).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.api).toHaveBeenNthCalledWith(1, "/api/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Cabang Dua" }),
    });

    await submit(form);

    expect(mocks.api).toHaveBeenCalledTimes(2);
    expect(onCreated).toHaveBeenCalledWith("ws-baru");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
