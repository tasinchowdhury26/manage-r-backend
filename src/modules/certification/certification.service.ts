import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { CertificationRepository } from './certification.repository';
import {
  CertificationResponse,
  DeleteCertificationResponse,
  toCertificationResponse,
} from './mappers/certification.mapper';
import { CreateCertificationDto } from './dto/create-certification.dto';
import { UpdateCertificationDto } from './dto/update-certification.dto';
import { BadRequestException, NotFoundException } from '../../common/exceptions';
import { ERROR_MESSAGES, SUCCESS_MESSAGES } from '../../common/constants';
import { IAuthenticatedUser } from '../../common/interfaces';

/**
 * CertificationService — certification business logic.
 *
 * Ownership model: every certification row hangs off a profile, which hangs off
 * exactly one `sec_user` (`profile.user_id` is unique). The identity therefore
 * comes from the verified access token (`@CurrentUser()`), and every repository
 * call is scoped by `profile.user_id`. No `profileId`/`certificationId` is ever
 * accepted from the body, so a client can only ever reach its own rows — even
 * with a foreign `:certificationId` path param (it simply matches nothing).
 *
 * List flow:     scope by the authenticated user's profile → map each row.
 *                A user without a profile gets an empty list (200).
 *
 * Create flow:   1) resolve the profile id from the JWT identity → 404 when the
 *                account has no profile (a profile must exist to own
 *                certifications). 2) create the row. A concurrent profile
 *                deletion surfaces as a foreign-key violation (P2003) →
 *                converted to the same 404.
 *
 * Update flow:   1) reject an empty PATCH body (nothing to update) with 400.
 *                2) `updateMany` scoped by `profile.user_id` +
 *                   `:certificationId`; count 0 means not owned or not found →
 *                   404. Never creates. 3) re-fetch the owned row and map it
 *                   (never leaks another user's entry).
 *
 * Delete flow:   `deleteMany` scoped the same way; count 0 → 404. Returns a
 *                success-only response (the deleted row is never exposed).
 */
@Injectable()
export class CertificationService {
  constructor(
    private readonly certificationRepository: CertificationRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CertificationService.name);
  }

  /**
   * List flow: every certification belonging to the authenticated user's
   * profile, mapped to the safe response shape. The query is scoped by
   * `profile.user_id`, so a user without a profile (or with no entries) gets an
   * empty array rather than an error.
   */
  async listCertification(user: IAuthenticatedUser): Promise<CertificationResponse[]> {
    const rows = await this.certificationRepository.findAllByUserId(user.id);
    return rows.map(toCertificationResponse);
  }

  /**
   * Create flow:
   *   1. Ownership comes from the verified access token (`@CurrentUser()`) —
   *      the DTO cannot carry a profile/user id (validation pipe rejects
   *      unknown fields).
   *   2. Resolve the profile id; 404 when the account has no profile yet.
   *   3. Create the entry. A concurrent profile deletion is caught and
   *      converted to the same 404 via the foreign-key constraint (P2003).
   */
  async createCertification(
    user: IAuthenticatedUser,
    dto: CreateCertificationDto,
  ): Promise<CertificationResponse> {
    const profileId = await this.certificationRepository.findProfileIdByUserId(user.id);

    if (profileId === null) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Profile'));
    }

    try {
      const certification = await this.certificationRepository.createCertification(profileId, dto);

      this.logger.info(
        {
          event: 'certification_created',
          userId: user.id,
          certificationId: certification.certification_id.toString(),
        },
        'Certification created',
      );

      return toCertificationResponse(certification);
    } catch (error) {
      if (this.isForeignKeyViolation(error)) {
        throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Profile'));
      }
      throw error;
    }
  }

  /**
   * Update flow:
   *   1. An empty body is a client error (400) — a PATCH with no fields would
   *      be a meaningless write.
   *   2. `updateMany` is scoped by the JWT identity + `:certificationId`, so a
   *      count of 0 means "not yours or doesn't exist" → 404 (never creates,
   *      never touches another user's row).
   *   3. Re-fetch the owned row and return the safe mapping.
   */
  async updateCertification(
    user: IAuthenticatedUser,
    certificationId: string,
    dto: UpdateCertificationDto,
  ): Promise<CertificationResponse> {
    if (this.isDtoEmpty(dto)) {
      throw new BadRequestException(ERROR_MESSAGES.NOTHING_TO_UPDATE);
    }

    const updated = await this.certificationRepository.updateOwnedCertification(
      user.id,
      certificationId,
      dto,
    );

    if (updated === 0) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Certification'));
    }

    const certification = await this.certificationRepository.findOwnedById(
      user.id,
      certificationId,
    );

    if (!certification) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Certification'));
    }

    this.logger.info(
      { event: 'certification_updated', userId: user.id, certificationId },
      'Certification updated',
    );

    return toCertificationResponse(certification);
  }

  /**
   * Delete flow:
   *   1. `deleteMany` is scoped by the JWT identity + `:certificationId`; a
   *      count of 0 → 404 (not owned or not found).
   *   2. Return a success-only response — the deleted row is never exposed.
   *      Child `resume_certification` rows cascade at the database level.
   */
  async deleteCertification(
    user: IAuthenticatedUser,
    certificationId: string,
  ): Promise<DeleteCertificationResponse> {
    const deleted = await this.certificationRepository.deleteOwnedCertification(
      user.id,
      certificationId,
    );

    if (deleted === 0) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Certification'));
    }

    this.logger.info(
      { event: 'certification_deleted', userId: user.id, certificationId },
      'Certification deleted',
    );

    return { message: SUCCESS_MESSAGES.DELETED('Certification'), data: null };
  }

  /**
   * True when the client supplied no field at all (an empty `{}` body). An
   * explicit `null` is a legitimate "clear this field", so it is not "empty".
   */
  private isDtoEmpty(dto: UpdateCertificationDto): boolean {
    return Object.values(dto ?? {}).every((value) => value === undefined);
  }

  private isForeignKeyViolation(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
  }
}
