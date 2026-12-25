# Multi-Workspace Per Account Design

## Intent

One TandaUsaha account can own or join many workspaces. Every workspace represents one business and must have exactly one business profile.

## Why

Business owners often run more than one usaha (for example, a main shop and a branch). They should be able to keep each business's public profile, catalog, customers, invoices, verification, and WhatsApp inbox separate under one login.

## Current State

- `workspace_memberships` already allows one user to belong to many workspaces with roles.
- `business_profiles.workspace_id` is unique, so a workspace cannot have more than one business profile.
- `POST /api/workspaces` already creates a workspace, owner membership, free subscription, and default business profile in one transaction, and generates a collision-safe slug.
- The dashboard workspace selector can switch between workspaces, but has no UI to create another workspace.

## Goals

- Let an authenticated account create additional workspaces from the dashboard.
- Give each new workspace one default business profile immediately, then switch to it and open Profil bisnis so the user can complete the profile.
- Preserve tenant isolation and the one-profile-per-workspace invariant.

## Non-Goals

- Renaming, deleting, or leaving workspaces.
- Moving data between workspaces.
- Changing workspace roles or billing entitlements.
- Changing public profile URLs or verification behavior.

## Approaches Considered

1. Dashboard modal beside the workspace selector (chosen). Smallest surface that closes the usability gap and reuses the existing API and validation schema.
2. Dedicated workspace management page. More discoverable for future rename/delete features, but unnecessary now and adds navigation and CRUD scope.
3. New composite API endpoint that creates workspace and profile together. The existing `POST /api/workspaces` already does this atomically, so another endpoint would duplicate behavior.

## Design

- Add a "Tambah workspace" button in the sidebar workspace box and mobile bar.
- Open an accessible modal with a required "Nama usaha / workspace" field.
- Validate with `createWorkspaceSchema`, submit to `POST /api/workspaces`, and show server or validation errors inline without closing the modal.
- On success, reload `/api/auth/me`, select the new workspace, close the modal, and navigate to `/profil-bisnis`.
- Modal supports Escape, backdrop click, an explicit close button, and focuses the name field when opened.
- Backend behavior needs no production change; add an integration test proving one account can own multiple workspaces, each with exactly one business profile, unique slugs, and a rejected duplicate profile insert at the database level.

## Success Criteria

- An account can create a second workspace and switch between both.
- Each workspace exposes its own business profile and workspace-scoped data.
- Creating a workspace with a name that yields an existing slug still succeeds with a unique slug.
- Validation and API failures are shown in the modal and can be retried.
