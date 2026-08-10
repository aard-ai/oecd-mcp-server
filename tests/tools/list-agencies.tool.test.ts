/**
 * @fileoverview Tests for abs_list_agencies tool.
 * @module tests/tools/list-agencies.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { absListAgencies } from '@/mcp-server/tools/definitions/list-agencies.tool.js';
import { initStructureService } from '@/services/abs-structure/abs-structure-service.js';

const FAKE_BASE = 'https://fake.abs.test';

function setupMockFetch(responseBody: unknown, ok = true, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok,
      status,
      json: () => Promise.resolve(responseBody),
      text: () => Promise.resolve(JSON.stringify(responseBody)),
    }),
  );
}

// ABS shape: plain dataflow ids and no `structure` field — what
// `GET /dataflow/ABS?detail=allstubs` actually returns. A second, synthetic
// agency is included because the tally is generic: the public ABS node serves
// a single agency (`ABS`), but an SDMX node may host several.
const DATAFLOWS_RESPONSE = {
  data: {
    dataflows: [
      {
        agencyID: 'ABS',
        id: 'ABS_ANNUAL_ERP_LGA2016',
        name: 'ERP by LGA (ASGS 2016), Age and Sex',
        annotations: [],
      },
      {
        agencyID: 'ABS',
        id: 'CPI',
        name: 'Consumer Price Index',
        annotations: [],
      },
      {
        agencyID: 'OTHER_AGENCY',
        id: 'OTHER_FLOW',
        name: 'Some other publisher flow',
        annotations: [],
      },
    ],
  },
};

describe('absListAgencies', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.ABS_BASE_URL = FAKE_BASE;
    process.env.ABS_TIMEOUT_MS = '5000';
    initStructureService();
  });

  it('returns aggregated agency counts', async () => {
    setupMockFetch(DATAFLOWS_RESPONSE);
    const ctx = createMockContext({ errors: absListAgencies.errors });
    const result = await absListAgencies.handler({}, ctx);

    expect(result.source).toBe('ABS');
    expect(result.total_dataflows).toBe(3);
    expect(result.total_agencies).toBe(2);
    // ABS has 2, OTHER_AGENCY has 1 — sorted descending
    expect(result.agencies[0]).toMatchObject({ agency_id: 'ABS', dataflow_count: 2 });
    expect(result.agencies[1]).toMatchObject({ agency_id: 'OTHER_AGENCY', dataflow_count: 1 });
  });

  it('throws ctx.fail(upstream_error) when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network failure')));
    const ctx = createMockContext({ errors: absListAgencies.errors });
    await expect(absListAgencies.handler({}, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'upstream_error' },
    });
  });

  it('formats output with agency table and totals', () => {
    const output = {
      agencies: [
        { agency_id: 'ABS', dataflow_count: 500 },
        { agency_id: 'OTHER_AGENCY', dataflow_count: 100 },
      ],
      total_agencies: 2,
      total_dataflows: 600,
      source: 'ABS' as const,
    };
    const blocks = absListAgencies.format!(output);
    expect(blocks).toHaveLength(1);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('ABS');
    expect(text).toContain('500');
    expect(text).toContain('OTHER_AGENCY');
    expect(text).toContain('600');
    expect(text).toContain('Source: ABS');
  });
});
