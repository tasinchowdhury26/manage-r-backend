import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * DTO for adding a certification to the authenticated user's profile.
 *
 * Every certification column is nullable in the schema (except the identity and
 * the `profile_id` owner), so all fields are optional. Ownership is deliberately
 * NOT part of this DTO — the entry is attached to the profile resolved from the
 * verified JWT (`@CurrentUser().id`). There is no `certificationId`,
 * `profileId`, or `userId` field, and the global `ValidationPipe` (whitelist +
 * forbidNonWhitelisted) rejects any undeclared property.
 */
export class CreateCertificationDto {
  @ApiPropertyOptional({
    example: 'AWS Certified Solutions Architect',
    description: 'Certification name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  certificationName?: string;

  @ApiPropertyOptional({ example: 'Amazon Web Services', description: 'Issuing organization' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  issuingOrganization?: string;

  @ApiPropertyOptional({ example: '2023-08-15', description: 'Issue date (ISO-8601)' })
  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @ApiPropertyOptional({ example: '2026-08-15', description: 'Expiry date (ISO-8601)' })
  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @ApiPropertyOptional({
    example: 'https://www.credly.com/badges/abc123',
    description: 'Credential verification URL',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  credentialUrl?: string;
}
