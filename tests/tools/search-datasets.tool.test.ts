/**
 * @fileoverview Tests for abs_search_datasets tool.
 * @module tests/tools/search-datasets.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { absSearchDatasets } from '@/mcp-server/tools/definitions/search-datasets.tool.js';
import { initStructureService } from '@/services/abs-structure/abs-structure-service.js';

const FAKE_BASE = 'https://fake.abs.test';

// Real API format: id is "DSD_XXX@DF_YYY" (combined), structure is a string URN.
const DATAFLOWS_RESPONSE = {
  data: {
    dataflows: [
      {
        agencyID: 'ABS',
        id: 'ABS_ANNUAL_ERP_LGA2016',
        name: 'ERP by LGA (ASGS 2016), Age and Sex',
        annotations: [],
      },
      // ABS marks non-production flows via annotation `type`, not `id`.
      {
        agencyID: 'ABS',
        id: 'ABORIGINAL_ID_POP_PROJ',
        name: 'Projected resident population, identification change series',
        annotations: [{ type: 'NonProductionDataflow', text: 'true' }],
      },
      {
        agencyID: 'ABS',
        id: 'CPI',
        name: 'Consumer Price Index',
        annotations: [],
      },
    ],
  },
};

describe('absSearchDatasets', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.ABS_BASE_URL = FAKE_BASE;
    process.env.ABS_TIMEOUT_MS = '5000';
    initStructureService();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve(DATAFLOWS_RESPONSE),
        text: () => Promise.resolve(JSON.stringify(DATAFLOWS_RESPONSE)),
      }),
    );
  });

  it('returns matching dataflows for a keyword search', async () => {
    const ctx = createMockContext({ errors: absSearchDatasets.errors });
    const input = absSearchDatasets.input.parse({ query: 'erp' });
    const result = await absSearchDatasets.handler(input, ctx);

    expect(result.source).toBe('ABS');
    expect(result.total_matches).toBe(1);
    expect(result.result_count).toBe(1);
    expect(result.dataflows[0]).toMatchObject({
      flow_ref: 'ABS,ABS_ANNUAL_ERP_LGA2016',
      agency_id: 'ABS',
      name: 'ERP by LGA (ASGS 2016), Age and Sex',
      non_production: false,
    });
  });

  it('respects the limit parameter', async () => {
    // 'e' appears in every fixture name — a deliberately broad query
    const ctx = createMockContext({ errors: absSearchDatasets.errors });
    const input = absSearchDatasets.input.parse({ query: 'e', limit: 1 });
    const result = await absSearchDatasets.handler(input, ctx);

    expect(result.result_count).toBeLessThanOrEqual(1);
    expect(result.total_matches).toBeGreaterThanOrEqual(result.result_count);
  });

  it('surfaces non_production flag on experimental dataflows', async () => {
    const ctx = createMockContext({ errors: absSearchDatasets.errors });
    const input = absSearchDatasets.input.parse({ query: 'projected' });
    const result = await absSearchDatasets.handler(input, ctx);

    expect(result.dataflows[0]?.non_production).toBe(true);
  });

  it('throws ctx.fail(no_match) when no dataflows match', async () => {
    const ctx = createMockContext({ errors: absSearchDatasets.errors });
    const input = absSearchDatasets.input.parse({ query: 'xyzzy_no_match_possible' });
    await expect(absSearchDatasets.handler(input, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'no_match' },
    });
  });

  it('throws ctx.fail(upstream_error) when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
    const ctx = createMockContext({ errors: absSearchDatasets.errors });
    const input = absSearchDatasets.input.parse({ query: 'gdp' });
    await expect(absSearchDatasets.handler(input, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'upstream_error' },
    });
  });

  it('formats results with flow_ref and agency', () => {
    const output = {
      dataflows: [
        {
          flow_ref: 'ABS,CPI',
          agency_id: 'ABS',
          name: 'Consumer Price Index',
          non_production: false,
        },
      ],
      result_count: 1,
      total_matches: 1,
      source: 'ABS' as const,
    };
    const blocks = absSearchDatasets.format!(output);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('ABS,CPI');
    expect(text).toContain('Consumer Price Index');
    expect(text).toContain('Agency: ABS');
  });
});
