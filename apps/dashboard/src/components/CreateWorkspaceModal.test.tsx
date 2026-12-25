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
