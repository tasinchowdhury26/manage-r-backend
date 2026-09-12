import { Injectable } from '@nestjs/common';
import { certification } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { BaseRepository } from '../../database/repositories/base.repository';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { IPaginatedResult } from '../../common/interfaces/pagination.interface';
import { CreateCertificationDto } from './dto/create-certification.dto';
import { UpdateCertificationDto } from './dto/update-certification.dto';

/**
 * CertificationRepository — persistence for certification records.
 *
 * The repository only retrieves and stores data. It never decides which entry
 * a user may read or change; that ownership policy lives in
 * CertificationService. Every method scopes its query to `profile.user_id`
 * (the unique owner of the profile a certification row hangs off), so the
 * database itself enforces that a client can only ever touch its own rows —
 * even with a foreign `certificationId`.
 */
@Injectable()
export class CertificationRepository extends BaseRepository<certification> {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  /**
   * Resolves the profile id of the authenticated user (BIGINT as a native
   * `bigint`). Returns `null` when the account has no profile yet — a profile
   * must exist before certification rows can be created (they hang off
   * `profile_id`).
   */
  findProfileIdByUserId(userId: string): Promise<bigint | null> {
    return this.prisma.profile
      .findUnique({
        where: { user_id: BigInt(userId) },
        select: { profile_id: true },
      })
      .then((profile) => profile?.profile_id ?? null);
  }

  /**
   * Lists every certification belonging to the authenticated user's profile.
   * The `profile.user_id` filter makes the query safe even when the user has no
   * profile yet (it simply matches nothing). Ordered most-recent issue date
   * first, newest entry first as a tiebreaker.
   */
  findAllByUserId(userId: string): Promise<certification[]> {
    return this.prisma.certification.findMany({
      where: { profile: { user_id: BigInt(userId) } },
      orderBy: [{ issue_date: { sort: 'desc', nulls: 'last' } }, { certification_id: 'desc' }],
    });
  }

  /**
   * Finds a single certification that both exists AND belongs to the
   * authenticated user's profile. Used to return the updated row after an
   * `updateMany` (which yields no row) — and, by construction, can never leak
   * another user's entry (no IDOR).
   */
  findOwnedById(userId: string, certificationId: string): Promise<certification | null> {
    return this.prisma.certification.findFirst({
      where: {
        certification_id: BigInt(certificationId),
        profile: { user_id: BigInt(userId) },
      },
    });
  }

  /**
   * Creates a certification owned by the authenticated user's profile.
   * `profile_id` is resolved from the verified JWT identity (passed as
   * `profileId`), never from client input — the DTO has no owner field and the
   * validation pipe rejects any unknown property. `issue_date`/`expiry_date`
   * arrive as ISO date strings and are converted to `Date` (Prisma's DateTime
   * parser rejects a bare date such as "2023-08-15").
   */
  createCertification(profileId: bigint, dto: CreateCertificationDto): Promise<certification> {
    return this.prisma.certification.create({
      data: {
        profile_id: profileId,
        certification_name: dto.certificationName,
        issuing_organization: dto.issuingOrganization,
        issue_date: dto.issueDate ? new Date(dto.issueDate) : undefined,
        expiry_date: dto.expiryDate ? new Date(dto.expiryDate) : undefined,
        credential_url: dto.credentialUrl,
      },
    });
  }

  /**
   * Partially updates a certification that both exists AND belongs to the
   * authenticated user's profile. Returns the number of rows changed (0 or 1),
   * never throwing — the service turns a `0` into a 404. The ownership filter
   * means a foreign `certificationId` simply updates nothing (no IDOR).
   *
   * PATCH semantics are preserved by Prisma: an `undefined` field is ignored,
   * an explicit `null` clears it. Dates convert the same way as create.
   */
  updateOwnedCertification(
    userId: string,
    certificationId: string,
    dto: UpdateCertificationDto,
  ): Promise<number> {
    return this.prisma.certification
      .updateMany({
        where: {
          certification_id: BigInt(certificationId),
          profile: { user_id: BigInt(userId) },
        },
        data: {
          certification_name: dto.certificationName,
          issuing_organization: dto.issuingOrganization,
          issue_date: typeof dto.issueDate === 'string' ? new Date(dto.issueDate) : dto.issueDate,
          expiry_date:
            typeof dto.expiryDate === 'string' ? new Date(dto.expiryDate) : dto.expiryDate,
          credential_url: dto.credentialUrl,
        },
      })
      .then((result) => result.count);
  }

  /**
   * Deletes a certification that both exists AND belongs to the authenticated
   * user's profile. Returns the number of rows deleted (0 or 1); the service
   * turns a `0` into a 404. A foreign `certificationId` deletes nothing
   * (no IDOR). The deleted row is never returned. Child `resume_certification`
   * rows cascade at the database level (the table's FK is `ON DELETE CASCADE`),
   * so no manual cleanup is needed.
   */
  deleteOwnedCertification(userId: string, certificationId: string): Promise<number> {
    return this.prisma.certification
      .deleteMany({
        where: {
          certification_id: BigInt(certificationId),
          profile: { user_id: BigInt(userId) },
        },
      })
      .then((result) => result.count);
  }

  findById(_id: string): Promise<certification | null> {
    return Promise.resolve(null);
  }

  findAll(_pagination: PaginationQueryDto): Promise<IPaginatedResult<certification>> {
    return Promise.resolve({
      items: [],
      meta: {
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  }

  create(_data: Partial<certification>): Promise<certification> {
    return Promise.resolve(null as unknown as certification);
  }

  update(_id: string, _data: Partial<certification>): Promise<certification> {
    return Promise.resolve(null as unknown as certification);
  }

  delete(_id: string): Promise<void> {
    return Promise.resolve();
  }
}
