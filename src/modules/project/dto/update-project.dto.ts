import { PartialType } from '@nestjs/swagger';
import { CreateProjectDto } from './create-project.dto';

/**
 * DTO for updating one of the authenticated user's projects.
 *
 * Extends the create DTO, so the same optional fields and validation rules
 * apply. PATCH semantics: only the supplied fields change (an `undefined`
 * field is ignored by Prisma); an explicit `null` clears the field. Ownership
 * is resolved from the verified JWT + the `:projectId` path param — never from
 * the body — and the global `ValidationPipe` rejects any undeclared property
 * (e.g. a smuggled `profileId`/`userId`).
 */
export class UpdateProjectDto extends PartialType(CreateProjectDto) {}
