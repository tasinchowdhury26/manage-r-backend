import { Injectable } from '@nestjs/common';
import { project, project_highlight } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { BaseRepository } from '../../database/repositories/base.repository';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { IPaginatedResult } from '../../common/interfaces/pagination.interface';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateHighlightDto } from './dto/create-highlight.dto';
import { UpdateHighlightDto } from './dto/update-highlight.dto';

/**
 * ProjectRepository — persistence for project records and their highlights.
 *
 * The repository only retrieves and stores data. It never decides which entry
 * a user may read or change; that ownership policy lives in ProjectService.
 *
 * Project methods scope their query to `profile.user_id` (the unique owner of
 * the profile a project row hangs off), so the database itself enforces that a
 * client can only ever touch its own rows — even with a foreign `projectId`.
 *
 * Highlight methods are scoped to a `projectId` that ProjectService has already
 * resolved (and verified as owned) via `findOwnedProjectId`. A project_highlight
 * row is keyed by the composite primary key `[project_id, display_order]`, so a
 * highlight can only ever belong to one project and a `displayOrder` that does
 * not exist under that project simply matches nothing (no cross-project IDOR).
 */
@Injectable()
export class ProjectRepository extends BaseRepository<project> {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  /**
   * Resolves the profile id of the authenticated user (BIGINT as a native
   * `bigint`). Returns `null` when the account has no profile yet — a profile
   * must exist before project rows can be created (they hang off `profile_id`).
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
   * Lists every project belonging to the authenticated user's profile. The
   * `profile.user_id` filter makes the query safe even when the user has no
   * profile yet (it simply matches nothing). Ordered newest entry first — the
   * `project` table has no `created_at` column, so `project_id` (auto-increment)
   * is the insertion order.
   */
  findAllByUserId(userId: string): Promise<project[]> {
    return this.prisma.project.findMany({
      where: { profile: { user_id: BigInt(userId) } },
      orderBy: { project_id: 'desc' },
    });
  }

  /**
   * Finds a single project that both exists AND belongs to the authenticated
   * user's profile. Used to return the updated row after an `updateMany` (which
   * yields no row) — and, by construction, can never leak another user's
   * project (no IDOR).
   */
  findOwnedById(userId: string, projectId: string): Promise<project | null> {
    return this.prisma.project.findFirst({
      where: {
        project_id: BigInt(projectId),
        profile: { user_id: BigInt(userId) },
      },
    });
  }

  /**
   * Creates a project owned by the authenticated user's profile.
   * `profile_id` is resolved from the verified JWT identity (passed as
   * `profileId`), never from client input — the DTO has no owner field and the
   * validation pipe rejects any unknown property.
   */
  createProject(profileId: bigint, dto: CreateProjectDto): Promise<project> {
    return this.prisma.project.create({
      data: {
        profile_id: profileId,
        project_name: dto.projectName,
        tech_stack: dto.techStack,
        live_url: dto.liveUrl,
        github_url: dto.githubUrl,
        description: dto.description,
      },
    });
  }

  /**
   * Partially updates a project that both exists AND belongs to the
   * authenticated user's profile. Returns the number of rows changed (0 or 1),
   * never throwing — the service turns a `0` into a 404. The ownership filter
   * means a foreign `projectId` simply updates nothing (no IDOR).
   *
   * PATCH semantics are preserved by Prisma: an `undefined` field is ignored,
   * an explicit `null` clears it.
   */
  updateOwnedProject(userId: string, projectId: string, dto: UpdateProjectDto): Promise<number> {
    return this.prisma.project
      .updateMany({
        where: {
          project_id: BigInt(projectId),
          profile: { user_id: BigInt(userId) },
        },
        data: {
          project_name: dto.projectName,
          tech_stack: dto.techStack,
          live_url: dto.liveUrl,
          github_url: dto.githubUrl,
          description: dto.description,
        },
      })
      .then((result) => result.count);
  }

  /**
   * Deletes a project that both exists AND belongs to the authenticated user's
   * profile. Returns the number of rows deleted (0 or 1); the service turns a
   * `0` into a 404. A foreign `projectId` deletes nothing (no IDOR). The
   * deleted row is never returned. Child `project_highlight[]` and
   * `resume_project[]` rows cascade at the database level (both FKs are
   * `ON DELETE CASCADE`), so no manual cleanup is needed.
   */
  deleteOwnedProject(userId: string, projectId: string): Promise<number> {
    return this.prisma.project
      .deleteMany({
        where: {
          project_id: BigInt(projectId),
          profile: { user_id: BigInt(userId) },
        },
      })
      .then((result) => result.count);
  }

  /**
   * Resolves the id of a single project that both exists AND belongs to the
   * authenticated user's profile. ProjectService calls this before every
   * highlight operation to verify BOTH: (1) the parent project belongs to the
   * authenticated user, and (2) the highlight being read/written belongs to
   * that project (a highlight is bound to its project by the composite PK; the
   * owned id is then passed to every highlight query). Returns `null` when the
   * project does not exist or is owned by someone else.
   */
  findOwnedProjectId(userId: string, projectId: string): Promise<bigint | null> {
    return this.prisma.project
      .findFirst({
        where: {
          project_id: BigInt(projectId),
          profile: { user_id: BigInt(userId) },
        },
        select: { project_id: true },
      })
      .then((project) => project?.project_id ?? null);
  }

  /**
   * Lists every highlight of a project, in display order. `display_order` is
   * unique per project (composite PK), so `display_order asc` is fully
   * deterministic — no secondary sort column is needed.
   */
  listHighlights(projectId: bigint): Promise<project_highlight[]> {
    return this.prisma.project_highlight.findMany({
      where: { project_id: projectId },
      orderBy: { display_order: 'asc' },
    });
  }

  /**
   * Computes the next display order for a project's new highlight (max + 1).
   * There is no highlighting/reordering API, so gap-free contiguous numbering
   * is never promised — the next free order just keeps new highlights sorted at
   * the end. Returns 1 when the project has no highlights yet.
   */
  nextDisplayOrder(projectId: bigint): Promise<number> {
    return this.prisma.project_highlight
      .findFirst({
        where: { project_id: projectId },
        orderBy: { display_order: 'desc' },
        select: { display_order: true },
      })
      .then((highlight) => (highlight ? highlight.display_order + 1 : 1));
  }

  /**
   * Creates a highlight under an owned project. The `display_order` is assigned
   * by the repository (via `nextDisplayOrder`), never supplied by the client —
   * the DTO has no order field and the validation pipe rejects any unknown
   * property.
   */
  createHighlight(
    projectId: bigint,
    displayOrder: number,
    dto: CreateHighlightDto,
  ): Promise<project_highlight> {
    return this.prisma.project_highlight.create({
      data: {
        project_id: projectId,
        display_order: displayOrder,
        highlight: dto.highlight,
      },
    });
  }

  /**
   * Finds a single highlight that exists under a given (already owned) project.
   * The composite `[project_id, display_order]` filter can never match a
   * highlight belonging to a different project.
   */
  findHighlight(projectId: bigint, displayOrder: number): Promise<project_highlight | null> {
    return this.prisma.project_highlight.findFirst({
      where: { project_id: projectId, display_order: displayOrder },
    });
  }

  /**
   * Updates the text of a highlight under a given (already owned) project.
   * Returns the number of rows changed (0 or 1). `display_order` — the identity
   * itself — is deliberately not updatable, so ordering can never be corrupted
   * by a PATCH. The composite filter means a foreign `displayOrder` matches
   * nothing (no IDOR).
   */
  updateOwnedHighlight(
    projectId: bigint,
    displayOrder: number,
    dto: UpdateHighlightDto,
  ): Promise<number> {
    return this.prisma.project_highlight
      .updateMany({
        where: { project_id: projectId, display_order: displayOrder },
        data: { highlight: dto.highlight },
      })
      .then((result) => result.count);
  }

  /**
   * Deletes a highlight that exists under a given (already owned) project.
   * Returns the number of rows deleted (0 or 1). Deleting a highlight may leave
   * gaps in the display order; those gaps are harmless because ordering is by
   * the stored value, never by a contiguous index. The deleted row is never
   * returned.
   */
  deleteOwnedHighlight(projectId: bigint, displayOrder: number): Promise<number> {
    return this.prisma.project_highlight
      .deleteMany({
        where: { project_id: projectId, display_order: displayOrder },
      })
      .then((result) => result.count);
  }

  findById(_id: string): Promise<project | null> {
    return Promise.resolve(null);
  }

  findAll(_pagination: PaginationQueryDto): Promise<IPaginatedResult<project>> {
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

  create(_data: Partial<project>): Promise<project> {
    return Promise.resolve(null as unknown as project);
  }

  update(_id: string, _data: Partial<project>): Promise<project> {
    return Promise.resolve(null as unknown as project);
  }

  delete(_id: string): Promise<void> {
    return Promise.resolve();
  }
}
