import type { project_highlight } from '@prisma/client';

/**
 * API-safe shape returned by the project highlight endpoints.
 *
 * A `project_highlight` row is keyed by the composite primary key
 * `[project_id, display_order]` — there is no standalone id column, so
 * `displayOrder` is the identity (and the `:highlightId` route param). BIGINT
 * ids are serialized as strings. Only the highlighted text and its position
 * are exposed — no sec_user internals, no parent project object. The table has
 * no `created_at`/`updated_at` columns, so no timestamps are exposed.
 */
export interface ProjectHighlightResponse {
  projectId: string;
  displayOrder: number;
  highlight: string;
}

/**
 * Maps a persisted `project_highlight` row into the API-safe highlight
 * response.
 */
export function toProjectHighlightResponse(highlight: project_highlight): ProjectHighlightResponse {
  return {
    projectId: highlight.project_id.toString(),
    displayOrder: highlight.display_order,
    highlight: highlight.highlight,
  };
}

/**
 * API-safe shape returned by a successful project highlight deletion.
 *
 * The deleted row is never returned. The standard response interceptor wraps
 * `{ message, data: null }` into the usual `{ success, message, data: null }`
 * envelope — same convention as every other delete endpoint.
 */
export interface DeleteProjectHighlightResponse {
  message: string;
  data: null;
}
