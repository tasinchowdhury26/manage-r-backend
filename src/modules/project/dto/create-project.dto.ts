import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * DTO for adding a project to the authenticated user's profile.
 *
 * Every project column is nullable in the schema (except the identity and the
 * `profile_id` owner), so all fields are optional. Ownership is deliberately
 * NOT part of this DTO — the project is attached to the profile resolved from
 * the verified JWT (`@CurrentUser().id`). There is no `projectId`,
 * `profileId`, or `userId` field, and the global `ValidationPipe` (whitelist +
 * forbidNonWhitelisted) rejects any undeclared property.
 */
export class CreateProjectDto {
  @ApiPropertyOptional({ example: 'Portfolio Website', description: 'Project name' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  projectName?: string;

  @ApiPropertyOptional({
    example: 'React, TypeScript, Node.js',
    description: 'Technologies used (free-form text)',
  })
  @IsOptional()
  @IsString()
  techStack?: string;

  @ApiPropertyOptional({ example: 'https://example.com', description: 'Live deployment URL' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  liveUrl?: string;

  @ApiPropertyOptional({
    example: 'https://github.com/example/portfolio',
    description: 'Source repository URL',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  githubUrl?: string;

  @ApiPropertyOptional({
    example: 'A showcase of my best work',
    description: 'Project description',
  })
  @IsOptional()
  @IsString()
  description?: string;
}
