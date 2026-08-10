/**
 * @fileoverview abs://dataflow/{agency_id}/{flow_id} resource — dimension metadata for a single dataflow.
 * @module mcp-server/resources/definitions/dataflow.resource
 */

import { resource, z } from '@cyanheads/mcp-ts-core';
import { notFound } from '@cyanheads/mcp-ts-core/errors';
import {
  getStructureService,
  isDataflowNotFound,
  parseFlowRef,
} from '@/services/abs-structure/abs-structure-service.js';
import type { AbsDataStructure } from '@/services/abs-structure/types.js';

export const absDataflowResource = resource('abs://dataflow/{agency_id}/{flow_id}', {
  name: 'abs-dataflow',
  description:
    'Dimension metadata for a single ABS dataflow — same content as abs_get_dataset_info. ' +
    'Example: abs://dataflow/ABS/ABS_ANNUAL_ERP_LGA2016',
  mimeType: 'application/json',
  params: z.object({
    agency_id: z
      .string()
      .describe('Agency identifier. ABS publishes everything under the single agency "ABS".'),
    flow_id: z
      .string()
      .describe(
        'Dataflow identifier — e.g. ABS_ANNUAL_ERP_LGA2016. ABS ids are plain, so no ' +
          'encoding is needed. Legacy {dsd_id}@{df_id} ids are also accepted, with the @ ' +
          'percent-encoded as %40.',
      ),
  }),
  output: z.object({
    flow_ref: z.string().describe('Canonical flow reference reconstructed from URI params.'),
    dimensions: z
      .array(
        z
          .object({
            id: z.string().describe('Dimension identifier.'),
            name: z.string().describe('Human-readable dimension name.'),
            position: z.number().describe('1-based position in the dot-delimited key.'),
            codelist_ref: z.string().optional().describe('Codelist reference, if any.'),
          })
          .describe('A dataflow dimension with its key position and codelist reference.'),
      )
      .describe('Dimensions in ascending position order.'),
    time_dimension: z
      .object({
        id: z.string().describe('Time dimension identifier — typically TIME_PERIOD.'),
        name: z.string().describe('Human-readable time dimension name.'),
        position: z.number().describe('Position in the key after all regular dimensions.'),
      })
      .optional()
      .describe(
        'Time dimension, if present — used for startPeriod/endPeriod filtering in abs_query_dataset.',
      ),
    key_example: z
      .string()
      .describe(
        'Dot-delimited key with all segments empty (wildcards). Replace segments with codes from abs_get_dimension_values.',
      ),
    non_production: z
      .boolean()
      .describe(
        'True when ABS tags the dataflow with its NonProductionDataflow annotation. ' +
          'ABS applies this to almost its entire catalogue, so treat it as a metadata ' +
          'marker rather than a signal that the data is unusable.',
      ),
    source: z.literal('ABS').describe('Data source attribution — always "ABS".'),
  }),

  async handler(params, ctx) {
    // Decode %40 → @ to reconstruct the canonical flow_id
    const decodedFlowId = decodeURIComponent(params.flow_id);
    const flowRef = `${params.agency_id},${decodedFlowId}`;

    const parts = parseFlowRef(flowRef);
    if (!parts) {
      throw notFound(`Invalid flow_ref reconstructed from URI: ${flowRef}`, {
        agencyId: params.agency_id,
        flowId: params.flow_id,
      });
    }

    ctx.log.info('Fetching dataflow resource', { flowRef });

    let dsd: AbsDataStructure;
    try {
      dsd = await getStructureService().fetchDataStructure(flowRef, ctx.signal);
    } catch (err) {
      if (isDataflowNotFound(err as Error)) {
        throw notFound(`Dataflow not found: ${flowRef}`, { flowRef }, { cause: err as Error });
      }
      throw err;
    }

    if (!dsd.dimensions.length) {
      throw notFound(`Dataflow ${flowRef} returned no dimensions`, { flowRef });
    }

    const keyExample = dsd.dimensions.map(() => '').join('.');

    return {
      flow_ref: flowRef,
      dimensions: dsd.dimensions.map((d) => ({
        id: d.id,
        name: d.name,
        position: d.position,
        codelist_ref: d.codelistRef,
      })),
      time_dimension: dsd.timeDimension
        ? {
            id: dsd.timeDimension.id,
            name: dsd.timeDimension.name,
            position: dsd.timeDimension.position,
          }
        : undefined,
      key_example: keyExample,
      non_production: dsd.nonProduction,
      source: 'ABS' as const,
    };
  },
});
