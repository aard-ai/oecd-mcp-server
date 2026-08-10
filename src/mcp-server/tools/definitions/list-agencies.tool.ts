/**
 * @fileoverview abs_list_agencies — list ABS SDMX agencies and their dataflow counts.
 * @module mcp-server/tools/definitions/list-agencies.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getStructureService } from '@/services/abs-structure/abs-structure-service.js';
import type { AbsDataflow } from '@/services/abs-structure/types.js';

export const absListAgencies = tool('abs_list_agencies', {
  description:
    'List ABS SDMX agencies and the number of dataflows each publishes. ' +
    'Use to discover agency IDs before filtering abs_search_datasets by department.',
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: true,
  },
  input: z.object({}),
  output: z.object({
    agencies: z
      .array(
        z
          .object({
            agency_id: z
              .string()
              .describe(
                'Agency identifier. ABS publishes everything under the single agency "ABS".',
              ),
            dataflow_count: z.number().describe('Number of dataflows published by this agency.'),
          })
          .describe('An agency and its dataflow count.'),
      )
      .describe('Agencies and their dataflow counts, sorted descending by count.'),
    total_agencies: z.number().describe('Total number of distinct agencies.'),
    total_dataflows: z.number().describe('Total number of dataflows across all agencies.'),
    source: z.literal('ABS').describe('Data source attribution — always "ABS".'),
  }),
  errors: [
    {
      reason: 'upstream_error',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The ABS structure API fetch failed after retries.',
      recovery: 'The ABS API may be temporarily unavailable. Retry in a few minutes.',
      retryable: true,
    },
  ],

  async handler(_input, ctx) {
    ctx.log.info('Fetching all ABS dataflows to tally agencies');
    let dataflows: AbsDataflow[];
    try {
      dataflows = await getStructureService().fetchDataflows(undefined, ctx.signal);
    } catch (err) {
      throw ctx.fail(
        'upstream_error',
        'Failed to fetch ABS dataflows',
        { ...ctx.recoveryFor('upstream_error') },
        { cause: err as Error },
      );
    }

    // Aggregate by agency
    const counts = new Map<string, number>();
    for (const df of dataflows) {
      counts.set(df.agencyId, (counts.get(df.agencyId) ?? 0) + 1);
    }

    const agencies = [...counts.entries()]
      .map(([agency_id, dataflow_count]) => ({ agency_id, dataflow_count }))
      .sort((a, b) => b.dataflow_count - a.dataflow_count);

    ctx.log.info('Agency list built', {
      agencyCount: agencies.length,
      totalDataflows: dataflows.length,
    });

    return {
      agencies,
      total_agencies: agencies.length,
      total_dataflows: dataflows.length,
      source: 'ABS' as const,
    };
  },

  format: (result) => {
    const lines = [
      `**ABS Agencies** (${result.total_agencies} agencies, ${result.total_dataflows} total dataflows)`,
      '',
      '| Agency | Dataflows |',
      '|--------|-----------|',
      ...result.agencies.map((a) => `| ${a.agency_id} | ${a.dataflow_count} |`),
      '',
      `Source: ${result.source}`,
    ];
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
