import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

/**
 * DTO for adding a highlight to an owned project.
 *
 * The `display_order` is deliberately NOT part of this DTO — the repository
 * assigns the next available order (max + 1), so callers never control where a
 * highlight lands. Ownership is resolved from the verified JWT (`@CurrentUser().id`)
 * + the `:projectId` path param, and the `highlight` column is required in the
 * schema, so the highlight text itself is required here. The global
 * `ValidationPipe` (whitelist + forbidNonWhitelisted) rejects any undeclared
 * property (e.g. a smuggled `projectId`, `displayOrder`, or `userId`).
 */
export class CreateHighlightDto {
  @ApiProperty({ example: 'Reduced page load time by 40%', description: 'Highlight text' })
  @IsString()
  highlight: string;
}
