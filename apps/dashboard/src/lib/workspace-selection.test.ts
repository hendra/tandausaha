import { describe, expect, it } from "vitest";
import { pickWorkspaceId } from "./workspace-selection";

const workspaces = [{ workspaceId: "ws-a" }, { workspaceId: "ws-b" }];

describe("pickWorkspaceId", () => {
  it("prefers the newly created workspace over a stale stored id", () => {
    expect(pickWorkspaceId(workspaces, "ws-b", "ws-a")).toBe("ws-b");
  });

  it("uses the stored workspace when no preferred id is given", () => {
    expect(pickWorkspaceId(workspaces, undefined, "ws-b")).toBe("ws-b");
  });

  it("falls back to the first workspace when preferred and stored ids are unknown", () => {
    expect(pickWorkspaceId(workspaces, "missing", "also-missing")).toBe("ws-a");
  });

  it("returns undefined when there are no workspaces", () => {
    expect(pickWorkspaceId([], "ws-b", "ws-a")).toBeUndefined();
  });
});
