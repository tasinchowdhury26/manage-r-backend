import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

const DISPLAY_ORDER_REGEX = /^[1-9]\d*$/;

/**
 * Validates that a route parameter is a valid display order.
 *
 * Sub-entities like `project_highlight` are keyed by `display_order` (a
 * required, unique-per-parent integer starting at 1), not by a standalone id
 * column. This pipe converts the raw route string to a safe `number` and
 * rejects zero, negative values, floats, and non-numeric text with 400 before
 * they ever reach the database.
 *
 * Usage:
 *   @Patch(':projectId/highlight/:highlightId')
 *   update(
 *     @Param('projectId', ParseBigIntPipe) projectId: string,
 *     @Param('highlightId', ParseDisplayOrderPipe) highlightId: number,
 *   ) { ... }
 */
@Injectable()
export class ParseDisplayOrderPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    if (!DISPLAY_ORDER_REGEX.test(value)) {
      throw new BadRequestException(`"${value}" is not a valid display order.`);
    }
    return Number(value);
  }
}
