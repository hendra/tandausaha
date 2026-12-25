export function pickWorkspaceId(
  workspaces: { workspaceId: string }[],
  preferredId?: string,
  storedId?: string,
): string | undefined {
  const targetId = preferredId ?? storedId;
  return (
    workspaces.find((workspace) => workspace.workspaceId === targetId)?.workspaceId ??
    workspaces[0]?.workspaceId
  );
}
