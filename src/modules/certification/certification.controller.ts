import { Body, Controller, Delete, Get, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CertificationService } from './certification.service';
import { CertificationResponse, DeleteCertificationResponse } from './mappers/certification.mapper';
import { CreateCertificationDto } from './dto/create-certification.dto';
import { UpdateCertificationDto } from './dto/update-certification.dto';
import { ApiStandardResponse, CurrentUser } from '../../common/decorators';
import { ParseBigIntPipe } from '../../common/pipes';
import { IAuthenticatedUser } from '../../common/interfaces';
import { SUCCESS_MESSAGES } from '../../common/constants';

/**
 * CertificationController — certification routes, nested under the profile
 * resource.
 *
 * Every route is protected by the global JwtAuthGuard and identifies the owner
 * via `@CurrentUser()` → verified access token. Certification rows hang off a
 * profile, so ownership is always scoped to the authenticated user's profile;
 * `:certificationId` only addresses rows the user already owns (a foreign id
 * simply matches nothing → 404). No body/query field is ever trusted for
 * ownership.
 */
@ApiTags('Certification')
@Controller('profile/certification')
export class CertificationController {
  constructor(private readonly certificationService: CertificationService) {}

  /**
   * GET /api/v1/profile/certification
   *
   * Lists every certification belonging to the authenticated user's profile.
   * No identifiers are accepted from the request (query/body are ignored), so a
   * client can only ever read its own entries. A user without a profile or
   * without entries receives an empty list.
   */
  @Get()
  @ApiOperation({ summary: "List the authenticated user's certifications" })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.LISTED('Certification'))
  listCertification(@CurrentUser() user: IAuthenticatedUser): Promise<CertificationResponse[]> {
    return this.certificationService.listCertification(user);
  }

  /**
   * POST /api/v1/profile/certification
   *
   * Adds a certification to the authenticated user's profile. The DTO has no
   * `profileId`/`certificationId`/`userId`, and the validation pipe rejects
   * them (400). 404 when the account has no profile yet (a profile must exist
   * to own certifications). Thin: the ownership resolution and the safe mapping
   * live in CertificationService.
   */
  @Post()
  @ApiOperation({ summary: "Add a certification to the authenticated user's profile" })
  @ApiStandardResponse(HttpStatus.CREATED, SUCCESS_MESSAGES.CREATED('Certification'))
  createCertification(
    @CurrentUser() user: IAuthenticatedUser,
    @Body() dto: CreateCertificationDto,
  ): Promise<CertificationResponse> {
    return this.certificationService.createCertification(user, dto);
  }

  /**
   * PATCH /api/v1/profile/certification/:certificationId
   *
   * Updates one of the authenticated user's certifications. `:certificationId`
   * is validated by `ParseBigIntPipe` (400 for anything that is not a BIGINT
   * id string) and only addresses rows the user owns — a foreign id is a 404,
   * never an update. PATCH semantics: only the supplied fields change. 400 for
   * an empty body. Thin: the empty-body check, the 404, and the safe mapping
   * live in CertificationService.
   */
  @Patch(':certificationId')
  @ApiOperation({ summary: "Update one of the authenticated user's certifications" })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.UPDATED('Certification'))
  updateCertification(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('certificationId', ParseBigIntPipe) certificationId: string,
    @Body() dto: UpdateCertificationDto,
  ): Promise<CertificationResponse> {
    return this.certificationService.updateCertification(user, certificationId, dto);
  }

  /**
   * DELETE /api/v1/profile/certification/:certificationId
   *
   * Deletes one of the authenticated user's certifications. `:certificationId`
   * is validated by `ParseBigIntPipe` and only addresses rows the user owns — a
   * foreign id is a 404, never a delete (no IDOR). The deleted row is never
   * returned. Thin: the ownership resolution and the success-only response live
   * in CertificationService.
   */
  @Delete(':certificationId')
  @ApiOperation({ summary: "Delete one of the authenticated user's certifications" })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.DELETED('Certification'))
  deleteCertification(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('certificationId', ParseBigIntPipe) certificationId: string,
  ): Promise<DeleteCertificationResponse> {
    return this.certificationService.deleteCertification(user, certificationId);
  }
}
