import type { project } from '@prisma/client';

/**
 * API-safe shape returned by the project endpoints.
 *
 * One project belonging to the currently authenticated user's profile,
 * explicitly whitelisted. BIGINT ids are serialized as strings (JSON.stringify
 * cannot serialize JavaScript `bigint`). Only the project's own user-facing
 * fields are exposed — no sec_user internals, no internal relation objects
 * (e.g. `project_highlight[]`), no separate `highlight` list. The `project`
 * table has no `created_at`/`updated_at` columns, so no timestamps are exposed.
 */
export interface ProjectResponse {
  projectId: string;
  profileId: string | null;
  projectName: string | null;
  techStack: string | null;
  liveUrl: string | null;
  githubUrl: string | null;
  description: string | null;
}

/**
 * Maps a persisted `project` row into the API-safe project response.
 */
export function toProjectResponse(project: project): ProjectResponse {
  return {
    projectId: project.project_id.toString(),
    profileId: project.profile_id ? project.profile_id.toString() : null,
    projectName: project.project_name,
    techStack: project.tech_stack,
    liveUrl: project.live_url,
    githubUrl: project.github_url,
    description: project.description,
  };
}

/**
 * API-safe shape returned by a successful project deletion.
 *
 * The deleted row is never returned (no project data, no internal ids). The
 * standard response interceptor wraps `{ message, data: null }` into the usual
 * `{ success, message, data: null }` envelope — same convention as education
 * delete, experience delete, certification delete, profile delete, and auth
 * logout.
 */
export interface DeleteProjectResponse {
  message: string;
  data: null;
}
