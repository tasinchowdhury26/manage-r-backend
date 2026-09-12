import { Body, Controller, Delete, Get, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProjectService } from './project.service';
import { DeleteProjectResponse, ProjectResponse } from './mappers/project.mapper';
import {
  DeleteProjectHighlightResponse,
  ProjectHighlightResponse,
} from './mappers/project-highlight.mapper';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateHighlightDto } from './dto/create-highlight.dto';
import { UpdateHighlightDto } from './dto/update-highlight.dto';
import { ApiStandardResponse, CurrentUser } from '../../common/decorators';
import { ParseBigIntPipe, ParseDisplayOrderPipe } from '../../common/pipes';
import { IAuthenticatedUser } from '../../common/interfaces';
import { SUCCESS_MESSAGES } from '../../common/constants';

/**
 * ProjectController — project and project highlight routes, nested under the
 * profile resource (a project lives under `/profile/project`, and its
 * highlights under `/profile/project/:projectId/highlight`).
 *
 * Every route is protected by the global JwtAuthGuard and identifies the owner
 * via `@CurrentUser()` → verified access token. Projects hang off a profile, so
 * ownership is always scoped to the authenticated user's profile;
 * `:projectId` only addresses rows the user already owns (a foreign id simply
 * matches nothing → 404). Highlight routes are nested under the owning project
 * and addressed by `:highlightId` — the highlight's `display_order` — which is
 * only ever matched against that owned project. No body/query field is ever
 * trusted for ownership.
 */
@ApiTags('Project')
@Controller('profile/project')
export class ProjectController {
  constructor(private readonly projectService: ProjectService) {}

  /**
   * GET /api/v1/profile/project
   *
   * Lists every project belonging to the authenticated user's profile. No
   * identifiers are accepted from the request (query/body are ignored), so a
   * client can only ever read its own entries. A user without a profile or
   * without projects receives an empty list.
   */
  @Get()
  @ApiOperation({ summary: "List the authenticated user's projects" })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.LISTED('Project'))
  listProject(@CurrentUser() user: IAuthenticatedUser): Promise<ProjectResponse[]> {
    return this.projectService.listProject(user);
  }

  /**
   * POST /api/v1/profile/project
   *
   * Adds a project to the authenticated user's profile. The DTO has no
   * `projectId`/`profileId`/`userId`, and the validation pipe rejects them
   * (400). 404 when the account has no profile yet (a profile must exist to own
   * projects). Thin: the ownership resolution and the safe mapping live in
   * ProjectService.
   */
  @Post()
  @ApiOperation({ summary: "Add a project to the authenticated user's profile" })
  @ApiStandardResponse(HttpStatus.CREATED, SUCCESS_MESSAGES.CREATED('Project'))
  createProject(
    @CurrentUser() user: IAuthenticatedUser,
    @Body() dto: CreateProjectDto,
  ): Promise<ProjectResponse> {
    return this.projectService.createProject(user, dto);
  }

  /**
   * PATCH /api/v1/profile/project/:projectId
   *
   * Updates one of the authenticated user's projects. `:projectId` is validated
   * by `ParseBigIntPipe` (400 for anything that is not a BIGINT id string) and
   * only addresses rows the user owns — a foreign id is a 404, never an update.
   * PATCH semantics: only the supplied fields change. 400 for an empty body.
   * Thin: the empty-body check, the 404, and the safe mapping live in
   * ProjectService.
   */
  @Patch(':projectId')
  @ApiOperation({ summary: "Update one of the authenticated user's projects" })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.UPDATED('Project'))
  updateProject(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('projectId', ParseBigIntPipe) projectId: string,
    @Body() dto: UpdateProjectDto,
  ): Promise<ProjectResponse> {
    return this.projectService.updateProject(user, projectId, dto);
  }

  /**
   * DELETE /api/v1/profile/project/:projectId
   *
   * Deletes one of the authenticated user's projects. `:projectId` is validated
   * by `ParseBigIntPipe` and only addresses rows the user owns — a foreign id
   * is a 404, never a delete (no IDOR). The deleted row is never returned;
   * child highlights and resume links cascade at the database level. Thin: the
   * ownership resolution and the success-only response live in ProjectService.
   */
  @Delete(':projectId')
  @ApiOperation({ summary: "Delete one of the authenticated user's projects" })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.DELETED('Project'))
  deleteProject(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('projectId', ParseBigIntPipe) projectId: string,
  ): Promise<DeleteProjectResponse> {
    return this.projectService.deleteProject(user, projectId);
  }

  /**
   * GET /api/v1/profile/project/:projectId/highlight
   *
   * Lists the highlights of one of the authenticated user's projects, in
   * display order. `:projectId` is validated by `ParseBigIntPipe` and must
   * belong to the user (404 otherwise). A project with no highlights returns an
   * empty list.
   */
  @Get(':projectId/highlight')
  @ApiOperation({ summary: "List an owned project's highlights" })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.LISTED('Project highlight'))
  listHighlights(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('projectId', ParseBigIntPipe) projectId: string,
  ): Promise<ProjectHighlightResponse[]> {
    return this.projectService.listHighlights(user, projectId);
  }

  /**
   * POST /api/v1/profile/project/:projectId/highlight
   *
   * Adds a highlight to one of the authenticated user's projects. The body DTO
   * only carries the highlight text — the `display_order` is assigned by the
   * server (next free order), never by the client. Ownership is resolved from
   * the verified JWT + `:projectId`; a foreign `:projectId` is a 404.
   */
  @Post(':projectId/highlight')
  @ApiOperation({ summary: 'Add a highlight to an owned project' })
  @ApiStandardResponse(HttpStatus.CREATED, SUCCESS_MESSAGES.CREATED('Project highlight'))
  createHighlight(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('projectId', ParseBigIntPipe) projectId: string,
    @Body() dto: CreateHighlightDto,
  ): Promise<ProjectHighlightResponse> {
    return this.projectService.createHighlight(user, projectId, dto);
  }

  /**
   * PATCH /api/v1/profile/project/:projectId/highlight/:highlightId
   *
   * Updates the text of one highlight under an owned project. `:projectId` is
   * validated by `ParseBigIntPipe`; `:highlightId` is validated by
   * `ParseDisplayOrderPipe` (a positive integer — the highlight's display
   * order; anything else is a 400). Both must address the authenticated user's
   * own data, and `display_order` is never updatable (no reordering). 400 for
   * an empty body. A highlight that does not exist under this project (including
   * one that lives under the user's *other* project) is a 404.
   */
  @Patch(':projectId/highlight/:highlightId')
  @ApiOperation({ summary: 'Update one highlight of an owned project' })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.UPDATED('Project highlight'))
  updateHighlight(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('projectId', ParseBigIntPipe) projectId: string,
    @Param('highlightId', ParseDisplayOrderPipe) highlightId: number,
    @Body() dto: UpdateHighlightDto,
  ): Promise<ProjectHighlightResponse> {
    return this.projectService.updateHighlight(user, projectId, highlightId, dto);
  }

  /**
   * DELETE /api/v1/profile/project/:projectId/highlight/:highlightId
   *
   * Deletes one highlight from an owned project. `:projectId` is validated by
   * `ParseBigIntPipe`; `:highlightId` by `ParseDisplayOrderPipe`. Both must
   * address the authenticated user's own data. The deleted row is never
   * returned; gaps left in the display order are harmless.
   */
  @Delete(':projectId/highlight/:highlightId')
  @ApiOperation({ summary: 'Delete one highlight of an owned project' })
  @ApiStandardResponse(HttpStatus.OK, SUCCESS_MESSAGES.DELETED('Project highlight'))
  deleteHighlight(
    @CurrentUser() user: IAuthenticatedUser,
    @Param('projectId', ParseBigIntPipe) projectId: string,
    @Param('highlightId', ParseDisplayOrderPipe) highlightId: number,
  ): Promise<DeleteProjectHighlightResponse> {
    return this.projectService.deleteHighlight(user, projectId, highlightId);
  }
}
