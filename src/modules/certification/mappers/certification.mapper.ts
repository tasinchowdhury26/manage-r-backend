import type { certification } from '@prisma/client';

/**
 * API-safe shape returned by the certification endpoints.
 *
 * One certification entry belonging to the currently authenticated user's
 * profile, explicitly whitelisted. BIGINT ids are serialized as strings
 * (JSON.stringify cannot serialize JavaScript `bigint`). Only the entry's own
 * user-facing fields are exposed — no sec_user internals, no internal relation
 * objects. The `certification` table has no `created_at`/`updated_at` columns,
 * so no timestamps are exposed.
 */
export interface CertificationResponse {
  certificationId: string;
  profileId: string | null;
  certificationName: string | null;
  issuingOrganization: string | null;
  issueDate: Date | null;
  expiryDate: Date | null;
  credentialUrl: string | null;
}

/**
 * Maps a persisted `certification` row into the API-safe certification
 * response.
 */
export function toCertificationResponse(certification: certification): CertificationResponse {
  return {
    certificationId: certification.certification_id.toString(),
    profileId: certification.profile_id ? certification.profile_id.toString() : null,
    certificationName: certification.certification_name,
    issuingOrganization: certification.issuing_organization,
    issueDate: certification.issue_date,
    expiryDate: certification.expiry_date,
    credentialUrl: certification.credential_url,
  };
}

/**
 * API-safe shape returned by a successful certification deletion.
 *
 * The deleted row is never returned (no certification data, no internal ids).
 * The standard response interceptor wraps `{ message, data: null }` into the
 * usual `{ success, message, data: null }` envelope — same convention as
 * education delete, experience delete, profile delete, and auth logout.
 */
export interface DeleteCertificationResponse {
  message: string;
  data: null;
}
