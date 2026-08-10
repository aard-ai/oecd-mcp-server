/**
 * @fileoverview abs_search_datasets — search ABS dataflows by keyword or theme.
 * @module mcp-server/tools/definitions/search-datasets.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getStructureService } from '@/services/abs-structure/abs-structure-service.js';
import type { AbsDataflow } from '@/services/abs-structure/types.js';

export const absSearchDatasets = tool('abs_search_datasets', {
  description:
    'Search Australian Bureau of Statistics dataflows by keyword or theme. ' +
    'Every whitespace-separated term must appear as a case-insensitive substring of the ' +
    'dataflow name; descriptions and codes are not searched, so prefer short general terms. ' +
    'Returns flow_ref identifiers, names, and agency IDs for use with abs_get_dataset_info.',
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: true,
  },
  input: z.object({
    query: z
      .string()
      .describe(
        'Keyword or phrase to search for in dataflow names — e.g. "CPI", "population", "labour force".',
      ),
    agency_id: z
      .string()
      .optional()
      .describe(
        'Optional agency identifier to restrict the search scope. ' +
          'ABS publishes everything under the single agency "ABS", so this rarely narrows ' +
          'anything and can be omitted.',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20)
      .describe('Maximum number of results to return (1–100, default 20).'),
  }),
  output: z.object({
    dataflows: z
      .array(
        z
          .object({
            flow_ref: z
              .string()
              .describe(
                'Full flow reference in the form {agencyID},{dataflow_id} — e.g. ' +
                  '"ABS,ABS_ANNUAL_ERP_LGA2016". Pass verbatim to abs_get_dataset_info or ' +
                  'abs_query_dataset; do not reformat it.',
              ),
            agency_id: z.string().describe('Publishing agency identifier — always "ABS".'),
            name: z.string().describe('Human-readable dataflow name.'),
            non_production: z
              .boolean()
              .describe(
                'True when ABS tags the dataflow with its NonProductionDataflow annotation. ' +
                  'ABS applies this to almost its entire catalogue, so treat it as a metadata ' +
                  'marker rather than a signal that the data is unusable.',
              ),
          })
          .describe('A matching ABS dataflow entry.'),
      )
      .describe('Matching dataflows, up to the requested limit.'),
    result_count: z
      .number()
      .describe('Number of results returned (may be less than total_matches).'),
    total_matches: z.number().describe('Total dataflows matching the query before applying limit.'),
    source: z.literal('ABS').describe('Data source attribution — always "ABS".'),
  }),
  enrichment: {
    // .optional() is load-bearing. The handler only calls ctx.enrich.total()
    // when the limit actually capped the list; declared required, every search
    // that returns FEWER matches than the limit fails output validation with
    // "Invalid input: expected number, received undefined at totalCount" and
    // the tool call returns an error instead of the results it already found.
    // Against ABS that was 623 of 734 search calls across the existing 42-run
    // block - the common case, not an edge case, since most queries match
    // fewer flows than the default limit. Not ABS-specific: the same fires on
    // any endpoint whenever a search is not capped.
    totalCount: z
      .number()
      .optional()
      .describe('Total dataflows matching the query, disclosed when the limit capped the list.'),
  },
  errors: [
    {
      reason: 'no_match',
      code: JsonRpcErrorCode.NotFound,
      when: 'No dataflows matched the search query.',
      recovery:
        'Drop a term and retry — matching is substring-based over dataflow names only, ' +
        'so shorter and more general terms match more.',
    },
    {
      reason: 'upstream_error',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The ABS structure API fetch failed after retries.',
      recovery: 'The ABS API may be temporarily unavailable. Retry in a few minutes.',
      retryable: true,
    },
  ],

  async handler(input, ctx) {
    ctx.log.info('Searching ABS dataflows', {
      query: input.query,
      agencyId: input.agency_id,
      limit: input.limit,
    });

    let dataflows: AbsDataflow[];
    try {
      dataflows = await getStructureService().fetchDataflows(
        input.agency_id || undefined,
        ctx.signal,
      );
    } catch (err) {
      throw ctx.fail(
        'upstream_error',
        'Failed to fetch ABS dataflows',
        { ...ctx.recoveryFor('upstream_error') },
        { cause: err as Error },
      );
    }

    // Filter by query tokens (case-insensitive, all tokens must match)
    const tokens = input.query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 0);

    const matches = dataflows.filter((df) => {
      const hay = df.name.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });

    if (matches.length === 0) {
      throw ctx.fail(
        'no_match',
        `No dataflows matched "${input.query}"${input.agency_id ? ` in agency ${input.agency_id}` : ''}`,
        { ...ctx.recoveryFor('no_match') },
      );
    }

    const limited = matches.slice(0, input.limit);
    ctx.log.info('Dataflow search complete', {
      totalMatches: matches.length,
      returned: limited.length,
    });

    // Disclose the full match count when the limit capped the returned list.
    if (matches.length > limited.length) {
      ctx.enrich.total(matches.length);
    }

    return {
      dataflows: limited.map((df) => ({
        flow_ref: df.flowRef,
        agency_id: df.agencyId,
        name: df.name,
        non_production: df.nonProduction,
      })),
      result_count: limited.length,
      total_matches: matches.length,
      source: 'ABS' as const,
    };
  },

  format: (result) => {
    const lines = [
      `**ABS Dataflow Search** — ${result.result_count} results` +
        (result.total_matches > result.result_count
          ? ` (${result.total_matches} total matches, showing first ${result.result_count})`
          : ''),
      '',
      ...result.dataflows.map(
        (df) =>
          `- **${df.flow_ref}** (non_production: ${df.non_production})\n  ${df.name}\n  Agency: ${df.agency_id}`,
      ),
      '',
      `Source: ${result.source}`,
    ];
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
