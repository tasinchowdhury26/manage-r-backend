import { PartialType } from '@nestjs/swagger';
import { CreateHighlightDto } from './create-highlight.dto';

/**
 * DTO for updating one of an owned project's highlights.
 *
 * Extends the create DTO, so the same validation rules apply. PATCH semantics:
 * only the supplied field changes. The `:highlightId` path param — a display
 * order bound to the owning project — is the identity, never anything from the
 * body. `display_order` is NOT modifiable through this DTO, so reordering
 * remains invalid by construction. An entirely empty body is handled by the
 * service (HTTP 400), matching the other modules.
 */
export class UpdateHighlightDto extends PartialType(CreateHighlightDto) {}
