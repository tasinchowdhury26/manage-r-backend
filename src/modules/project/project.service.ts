import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma, project_highlight } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from './project.repository';
import {
  DeleteProjectResponse,
  ProjectResponse,
  toProjectResponse,
} from './mappers/project.mapper';
import {
  DeleteProjectHighlightResponse,
  ProjectHighlightResponse,
  toProjectHighlightResponse,
} from './mappers/project-highlight.mapper';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateHighlightDto } from './dto/create-highlight.dto';
import { UpdateHighlightDto } from './dto/update-highlight.dto';
import { BadRequestException, NotFoundException } from '../../common/exceptions';
import { ERROR_MESSAGES, SUCCESS_MESSAGES } from '../../common/constants';
import { IAuthenticatedUser } from '../../common/interfaces';

/**
 * How many times a highlight create may retry after a display-order collision
 * (two concurrent creates racing for the same next order). Bounded — a
 * persistent collision is surfaced as a 409.
 */
const MAX_DISPLAY_ORDER_ATTEMPTS = 5;

/**
 * ProjectService — project and project highlight business logic.
 *
 * Ownership model: every project row hangs off a profile, which hangs off
 * exactly one `sec_user` (`profile.user_id` is unique). The identity therefore
 * comes from the verified access token (`@CurrentUser()`), and every project
 * repository call is scoped by `profile.user_id`. No `profileId`/`projectId` is
 * ever accepted from the body, so a client can only ever reach its own rows —
 * even with a foreign `:projectId` path param (it simply matches nothing).
 *
 * Highlights are children of a project, so ownership is checked one level up:
 * the service first resolves the project and verifies it belongs to the
 * authenticated user (`findOwnedProjectId`), then every highlight query is
 * scoped by that owned project id. Because a highlight is keyed by the
 * composite `[project_id, display_order]`, a highlight can only ever belong to
 * one project — a `displayOrder` that does not exist under that project matches
 * nothing (no cross-project IDOR). A project that does not exist or is owned by
 * someone else yields the same 404 (never 403, mirroring the other modules).
 *
 * List flow (project):     scope by the authenticated user's profile → map each
 *                          row. A user without a profile gets an empty list.
 *
 * Create flow (project):   1) resolve the profile id → 404 when the account has
 *                          no profile yet. 2) create the row. A concurrent
 *                          profile deletion is caught and converted to the same
 *                          404 via the foreign-key constraint (P2003).
 *
 * Update flow (project):   1) reject an empty PATCH body (400). 2) `updateMany`
 *                          scoped by `profile.user_id` + `:projectId`; count 0
 *                          → 404. 3) re-fetch the owned row and map it.
 *
 * Delete flow (project):   `deleteMany` scoped the same way; count 0 → 404.
 *                          Child `project_highlight[]`/`resume_project[]` rows
 *                          cascade at the database level.
 *
 * Highlight list flow:     resolve the owned project id → 404 when absent;
 *                          list the project's highlights in display order.
 *
 * Highlight create flow:   resolve the owned project id → 404 when absent;
 *                          assign the next free display order server-side (the
 *                          `display_order` is never client-supplied) and insert.
 *                          Two concurrent creates can race for the same order —
 *                          the composite PK rejects the loser (P2002), which
 *                          retries with a fresh order, bounded. A concurrent
 *                          project deletion surfaces as P2003 → 404.
 *
 * Highlight update flow:   reject an empty body (400); resolve the owned
 *                          project id (404); update scoped by
 *                          `[owned project id, :highlightId]`; count 0 → 404.
 *                          `display_order` is the identity, never updatable, so
 *                          ordering can never be corrupted by a PATCH.
 *
 * Highlight delete flow:   resolve the owned project id; delete scoped by
 *                          `[owned project id, :highlightId]`; count 0 → 404.
 *                          Gaps in display order are harmless (ordering is by
 *                          stored value, never by a contiguous index).
 */
@Injectable()
export class ProjectService {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ProjectService.name);
  }

  /**
   * List flow: every project belonging to the authenticated user's profile,
   * mapped to the safe response shape. The query is scoped by `profile.user_id`,
   * so a user without a profile (or with no projects) gets an empty array
   * rather than an error.
   */
  async listProject(user: IAuthenticatedUser): Promise<ProjectResponse[]> {
    const rows = await this.projectRepository.findAllByUserId(user.id);
    return rows.map(toProjectResponse);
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
  async createProject(user: IAuthenticatedUser, dto: CreateProjectDto): Promise<ProjectResponse> {
    const profileId = await this.projectRepository.findProfileIdByUserId(user.id);

    if (profileId === null) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Profile'));
    }

    try {
      const project = await this.projectRepository.createProject(profileId, dto);

      this.logger.info(
        {
          event: 'project_created',
          userId: user.id,
          projectId: project.project_id.toString(),
        },
        'Project created',
      );

      return toProjectResponse(project);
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
   *   2. `updateMany` is scoped by the JWT identity + `:projectId`, so a count
   *      of 0 means "not yours or doesn't exist" → 404 (never creates, never
   *      touches another user's row).
   *   3. Re-fetch the owned row and return the safe mapping.
   */
  async updateProject(
    user: IAuthenticatedUser,
    projectId: string,
    dto: UpdateProjectDto,
  ): Promise<ProjectResponse> {
    if (this.isDtoEmpty(dto)) {
      throw new BadRequestException(ERROR_MESSAGES.NOTHING_TO_UPDATE);
    }

    const updated = await this.projectRepository.updateOwnedProject(user.id, projectId, dto);

    if (updated === 0) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
    }

    const project = await this.projectRepository.findOwnedById(user.id, projectId);

    if (!project) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
    }

    this.logger.info({ event: 'project_updated', userId: user.id, projectId }, 'Project updated');

    return toProjectResponse(project);
  }

  /**
   * Delete flow:
   *   1. `deleteMany` is scoped by the JWT identity + `:projectId`; a count of
   *      0 → 404 (not owned or not found).
   *   2. Return a success-only response — the deleted row is never exposed.
   *      Child `project_highlight[]` and `resume_project[]` rows cascade at the
   *      database level.
   */
  async deleteProject(user: IAuthenticatedUser, projectId: string): Promise<DeleteProjectResponse> {
    const deleted = await this.projectRepository.deleteOwnedProject(user.id, projectId);

    if (deleted === 0) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
    }

    this.logger.info({ event: 'project_deleted', userId: user.id, projectId }, 'Project deleted');

    return { message: SUCCESS_MESSAGES.DELETED('Project'), data: null };
  }

  /**
   * Highlight list flow:
   *   1. Resolve the project under the authenticated user's profile; 404 when
   *      it does not exist or belongs to someone else (same 404 either way).
   *   2. List the project's highlights in display order.
   */
  async listHighlights(
    user: IAuthenticatedUser,
    projectId: string,
  ): Promise<ProjectHighlightResponse[]> {
    const ownedProjectId = await this.projectRepository.findOwnedProjectId(user.id, projectId);

    if (ownedProjectId === null) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
    }

    const highlights = await this.projectRepository.listHighlights(ownedProjectId);
    return highlights.map(toProjectHighlightResponse);
  }

  /**
   * Highlight create flow:
   *   1. Ownership is verified in two steps — the parent `projectId` is
   *      resolved and must belong to the authenticated user (404 otherwise). A
   *      highlight is then bound to that owned project by the composite PK, so
   *      it can never be attached anywhere else.
   *   2. The display order is assigned by the repository (max + 1) — never
   *      client-supplied.
   */
  async createHighlight(
    user: IAuthenticatedUser,
    projectId: string,
    dto: CreateHighlightDto,
  ): Promise<ProjectHighlightResponse> {
    const ownedProjectId = await this.projectRepository.findOwnedProjectId(user.id, projectId);

    if (ownedProjectId === null) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
    }

    const highlight = await this.createHighlightWithOrder(ownedProjectId, dto);

    this.logger.info(
      {
        event: 'project_highlight_created',
        userId: user.id,
        projectId: highlight.project_id.toString(),
        displayOrder: highlight.display_order,
      },
      'Project highlight created',
    );

    return toProjectHighlightResponse(highlight);
  }

  /**
   * Highlight update flow:
   *   1. Reject an empty body (400).
   *   2. Resolve the owned project id (404 when the parent does not exist or
   *      belongs to someone else).
   *   3. Update only the highlight text, scoped by the owned project +
   *      `:highlightId` (= its `display_order`). A count of 0 → 404 — covers
   *      both a missing highlight and an order that (even if it exists under a
   *      different project) is not under this one.
   *   4. Re-fetch and map. `display_order` is the identity and is never
   *      updatable, so ordering can never be corrupted by a PATCH.
   */
  async updateHighlight(
    user: IAuthenticatedUser,
    projectId: string,
    highlightId: number,
    dto: UpdateHighlightDto,
  ): Promise<ProjectHighlightResponse> {
    if (this.isDtoEmpty(dto)) {
      throw new BadRequestException(ERROR_MESSAGES.NOTHING_TO_UPDATE);
    }

    const ownedProjectId = await this.projectRepository.findOwnedProjectId(user.id, projectId);

    if (ownedProjectId === null) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
    }

    const updated = await this.projectRepository.updateOwnedHighlight(
      ownedProjectId,
      highlightId,
      dto,
    );

    if (updated === 0) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project highlight'));
    }

    const highlight = await this.projectRepository.findHighlight(ownedProjectId, highlightId);

    if (!highlight) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project highlight'));
    }

    this.logger.info(
      {
        event: 'project_highlight_updated',
        userId: user.id,
        projectId: highlight.project_id.toString(),
        displayOrder: highlight.display_order,
      },
      'Project highlight updated',
    );

    return toProjectHighlightResponse(highlight);
  }

  /**
   * Highlight delete flow:
   *   1. Resolve the owned project id (404 when the parent does not exist or
   *      belongs to someone else).
   *   2. Delete scoped by the owned project + `:highlightId`; a count of 0 →
   *      404. Gaps left in display order are harmless (ordering is by stored
   *      value). The deleted row is never returned.
   */
  async deleteHighlight(
    user: IAuthenticatedUser,
    projectId: string,
    highlightId: number,
  ): Promise<DeleteProjectHighlightResponse> {
    const ownedProjectId = await this.projectRepository.findOwnedProjectId(user.id, projectId);

    if (ownedProjectId === null) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
    }

    const deleted = await this.projectRepository.deleteOwnedHighlight(ownedProjectId, highlightId);

    if (deleted === 0) {
      throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project highlight'));
    }

    this.logger.info(
      { event: 'project_highlight_deleted', userId: user.id, projectId, displayOrder: highlightId },
      'Project highlight deleted',
    );

    return { message: SUCCESS_MESSAGES.DELETED('Project highlight'), data: null };
  }

  /**
   * Inserts a highlight with the next free display order, retrying with a
   * fresh order when two concurrent creates collide on the composite PK
   * (P2002). The retry is bounded, so a persistent collision surfaces as a
   * 409 rather than an infinite loop. A concurrent project deletion between
   * the ownership check and the insert surfaces as P2003 → 404.
   */
  private async createHighlightWithOrder(
    projectId: bigint,
    dto: CreateHighlightDto,
  ): Promise<project_highlight> {
    for (let attempt = 0; attempt < MAX_DISPLAY_ORDER_ATTEMPTS; attempt += 1) {
      const displayOrder = await this.projectRepository.nextDisplayOrder(projectId);

      try {
        return await this.projectRepository.createHighlight(projectId, displayOrder, dto);
      } catch (error) {
        if (this.isForeignKeyViolation(error)) {
          throw new NotFoundException(ERROR_MESSAGES.NOT_FOUND('Project'));
        }
        if (!this.isUniqueConstraintViolation(error)) {
          throw error;
        }
      }
    }

    throw new ConflictException(ERROR_MESSAGES.ALREADY_EXISTS('Project highlight'));
  }

  /**
   * True when the client supplied no field at all (an empty `{}` body). An
   * explicit `null` is a legitimate "clear this field", so it is not "empty".
   */
  private isDtoEmpty(dto: UpdateProjectDto | UpdateHighlightDto): boolean {
    return Object.values(dto ?? {}).every((value) => value === undefined);
  }

  private isForeignKeyViolation(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
  }

  private isUniqueConstraintViolation(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}
