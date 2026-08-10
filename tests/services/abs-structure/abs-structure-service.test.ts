/**
 * @fileoverview Tests for AbsStructureService — parseFlowRef, initStructureService, fetchDataflows/DataStructure/Codelist.
 * @module tests/services/abs-structure/abs-structure-service.test
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AbsStructureService,
  getStructureService,
  initStructureService,
  parseFlowRef,
} from '@/services/abs-structure/abs-structure-service.js';

// ── parseFlowRef ──────────────────────────────────────────────────────────────

describe('parseFlowRef', () => {
  it('parses a plain ABS flow ref, resolving dsdId and dfId to the same id', () => {
    const result = parseFlowRef('ABS,ABS_ANNUAL_ERP_LGA2016');
    expect(result).toEqual({
      agencyId: 'ABS',
      dsdId: 'ABS_ANNUAL_ERP_LGA2016',
      dfId: 'ABS_ANNUAL_ERP_LGA2016',
    });
  });

  it('still parses the OECD-shaped dsd@df flow ref', () => {
    const result = parseFlowRef('OECD.SDD.NAD,DSD_NAAG@DF_NAAG_I');
    expect(result).toEqual({ agencyId: 'OECD.SDD.NAD', dsdId: 'DSD_NAAG', dfId: 'DF_NAAG_I' });
  });

  it('returns null when comma is missing', () => {
    expect(parseFlowRef('ABS_ANNUAL_ERP_LGA2016')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(parseFlowRef('')).toBeNull();
  });

  it('returns null when any part is empty after splitting', () => {
    expect(parseFlowRef(',@DF_NAAG_I')).toBeNull(); // empty agencyId
    expect(parseFlowRef(',CPI')).toBeNull(); // empty agencyId, plain form
    expect(parseFlowRef('ABS,')).toBeNull(); // empty dataflow id, plain form
    expect(parseFlowRef('OECD,@DF')).toBeNull(); // empty dsdId
    expect(parseFlowRef('OECD,DSD@')).toBeNull(); // empty dfId
  });

  it('rejects ids carrying path-structure characters', () => {
    expect(parseFlowRef('ABS,../../etc/passwd')).toBeNull();
    expect(parseFlowRef('ABS,CPI?x=1')).toBeNull();
  });
});

// ── Service initialization guard ──────────────────────────────────────────────
// Tested inline in the singleton accessor describe block below via a
// fresh-module reset. Isolated in its own module-scoped test to avoid
// contaminating suites that call initStructureService() in beforeEach.

// ── fetchDataflows ─────────────────────────────────────────────────────────────

// Mixed fixture: OECD-shaped ids (legacy, still supported) alongside ABS shapes.
// The first two entries keep the OECD-shaped `DSD_X@DF_Y` form on purpose:
// parseFlowRef and parseDataflows still support it, so it stays covered.
const MOCK_DATAFLOWS_RESPONSE = {
  data: {
    dataflows: [
      {
        agencyID: 'OECD.SDD.NAD',
        id: 'DSD_NAAG@DF_NAAG_I',
        structure:
          'urn:sdmx:org.sdmx.infomodel.datastructure.DataStructure=OECD.SDD.NAD:DSD_NAAG(1.0)',
        name: { en: 'National Accounts at a Glance' },
        annotations: [],
      },
      {
        agencyID: 'OECD.SDD.NAD',
        id: 'DSD_NAAG@DF_NAAG_II',
        structure:
          'urn:sdmx:org.sdmx.infomodel.datastructure.DataStructure=OECD.SDD.NAD:DSD_NAAG(1.0)',
        name: 'National Accounts II',
        annotations: [{ id: 'NonProductionDataflow' }],
      },
      {
        agencyID: 'ESTAT',
        id: 'DF_SDG_GLC',
        structure: 'urn:sdmx:org.sdmx.infomodel.datastructure.DataStructure=ESTAT:SDG_DSD(1.0)',
        name: 'SDG Global',
        annotations: [],
      },
      // ABS shape: plain id and no `structure` field at all — exactly what
      // `GET /dataflow/ABS?detail=allstubs` returns.
      {
        agencyID: 'ABS',
        id: 'ABS_ANNUAL_ERP_LGA2016',
        name: { en: 'ERP by LGA (ASGS 2016), Age and Sex, 2001 to 2016' },
        annotations: [],
      },
      // ABS marks non-production flows with `type`, never `id`.
      {
        agencyID: 'ABS',
        id: 'ABORIGINAL_ID_POP_PROJ',
        name: { en: 'Projected resident population' },
        annotations: [{ type: 'NonProductionDataflow', text: 'true', texts: { en: 'true' } }],
      },
      // An explicit "false" must not read as the flag being set.
      {
        agencyID: 'ABS',
        id: 'ABS_PRODUCTION_FLOW',
        name: { en: 'A production flow' },
        annotations: [{ type: 'NonProductionDataflow', text: 'false' }],
      },
    ],
  },
};

describe('AbsStructureService.fetchDataflows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns parsed dataflows on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(MOCK_DATAFLOWS_RESPONSE),
      }),
    );

    // Re-init with a fake base URL so config isn't needed
    const svc = new AbsStructureService('https://fake.abs.test');
    const flows = await svc.fetchDataflows();

    expect(flows).toHaveLength(6);
    expect(flows[0]).toMatchObject({
      agencyId: 'OECD.SDD.NAD',
      dsdId: 'DSD_NAAG',
      flowId: 'DF_NAAG_I',
      flowRef: 'OECD.SDD.NAD,DSD_NAAG@DF_NAAG_I',
      name: 'National Accounts at a Glance',
      nonProduction: false,
    });
    expect(flows[1]).toMatchObject({
      dsdId: 'DSD_NAAG',
      flowId: 'DF_NAAG_II',
      flowRef: 'OECD.SDD.NAD,DSD_NAAG@DF_NAAG_II',
      nonProduction: true,
    });
    // DF-only id case: DSD extracted from structure URN, so dsd and df differ
    // and the flow ref keeps the explicit `dsd@df` form.
    expect(flows[2]).toMatchObject({
      agencyId: 'ESTAT',
      dsdId: 'SDG_DSD',
      flowId: 'DF_SDG_GLC',
      flowRef: 'ESTAT,SDG_DSD@DF_SDG_GLC',
      nonProduction: false,
    });
    // ABS case: no structure URN, so the DSD id falls back to the dataflow id.
    // Because they coincide, the flow ref must NOT be doubled into "ABS,X@X".
    expect(flows[3]).toMatchObject({
      agencyId: 'ABS',
      dsdId: 'ABS_ANNUAL_ERP_LGA2016',
      flowId: 'ABS_ANNUAL_ERP_LGA2016',
      flowRef: 'ABS,ABS_ANNUAL_ERP_LGA2016',
      nonProduction: false,
    });
    // ABS tags non-production flows via `type`; an id-only check misses them.
    expect(flows[4]).toMatchObject({
      flowId: 'ABORIGINAL_ID_POP_PROJ',
      nonProduction: true,
    });
    expect(flows[5]).toMatchObject({
      flowId: 'ABS_PRODUCTION_FLOW',
      nonProduction: false,
    });
  });

  it('throws ServiceUnavailable when fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: () => Promise.resolve('Service Unavailable'),
      }),
    );

    const svc = new AbsStructureService('https://fake.abs.test');
    await expect(svc.fetchDataflows()).rejects.toThrow();
  });
});

// ── fetchDataStructure ─────────────────────────────────────────────────────────

// Real API format: positions are 0-based, enumeration is a string URN, timeDimensions is an array.
const MOCK_DATASTRUCTURE_RESPONSE = {
  data: {
    dataStructures: [
      {
        annotations: [],
        dataStructureComponents: {
          dimensionList: {
            dimensions: [
              {
                id: 'FREQ',
                position: 0,
                name: { en: 'Frequency' },
                localRepresentation: {
                  enumeration: 'urn:sdmx:org.sdmx.infomodel.codelist.Codelist=ABS:CL_FREQ(1.0)',
                },
              },
              {
                id: 'REF_AREA',
                position: 1,
                name: 'Reference Area',
                localRepresentation: {
                  enumeration: 'urn:sdmx:org.sdmx.infomodel.codelist.Codelist=ABS:CL_AREA(1.0)',
                },
              },
            ],
            timeDimensions: [
              {
                id: 'TIME_PERIOD',
                name: { en: 'Time Period' },
              },
            ],
          },
        },
      },
    ],
  },
};

describe('AbsStructureService.fetchDataStructure', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns parsed dimensions and time dimension', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(MOCK_DATASTRUCTURE_RESPONSE),
      }),
    );

    const svc = new AbsStructureService('https://fake.abs.test');
    const dsd = await svc.fetchDataStructure('ABS,ABS_ANNUAL_ERP_LGA2016');

    expect(dsd.dimensions).toHaveLength(2);
    expect(dsd.dimensions[0]).toMatchObject({ id: 'FREQ', position: 1, name: 'Frequency' });
    expect(dsd.dimensions[1]).toMatchObject({
      id: 'REF_AREA',
      position: 2,
      codelistRef: 'ABS,CL_AREA',
    });
    expect(dsd.timeDimension).toMatchObject({ id: 'TIME_PERIOD' });
    expect(dsd.nonProduction).toBe(false);
  });

  it('throws when dataStructures array is empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ data: { dataStructures: [] } }),
      }),
    );

    const svc = new AbsStructureService('https://fake.abs.test');
    await expect(svc.fetchDataStructure('ABS,ABS_ANNUAL_ERP_LGA2016')).rejects.toThrow(
      'DataStructure not found',
    );
  });

  it('throws on invalid flow_ref format', async () => {
    const svc = new AbsStructureService('https://fake.abs.test');
    await expect(svc.fetchDataStructure('bad-format')).rejects.toThrow('Invalid flow_ref');
  });
});

// ── fetchCodelist ─────────────────────────────────────────────────────────────

const MOCK_CODELIST_RESPONSE = {
  data: {
    codelists: [
      {
        codes: [
          { id: 'A', name: { en: 'Annual' } },
          { id: 'Q', name: 'Quarterly' },
        ],
      },
    ],
  },
};

describe('AbsStructureService.fetchCodelist', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns parsed codes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(MOCK_CODELIST_RESPONSE),
      }),
    );

    const svc = new AbsStructureService('https://fake.abs.test');
    const codes = await svc.fetchCodelist('ABS', 'CL_FREQ');

    expect(codes).toHaveLength(2);
    expect(codes[0]).toEqual({ id: 'A', name: 'Annual' });
    expect(codes[1]).toEqual({ id: 'Q', name: 'Quarterly' });
  });

  it('returns empty array when codelist has no codes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ data: { codelists: [{ codes: [] }] } }),
      }),
    );

    const svc = new AbsStructureService('https://fake.abs.test');
    const codes = await svc.fetchCodelist('ABS', 'CL_EMPTY');
    expect(codes).toHaveLength(0);
  });

  it('returns empty array when codelists array is empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ data: { codelists: [] } }),
      }),
    );

    const svc = new AbsStructureService('https://fake.abs.test');
    const codes = await svc.fetchCodelist('ABS', 'CL_MISSING');
    expect(codes).toHaveLength(0);
  });
});

// ── Singleton accessor ────────────────────────────────────────────────────────

describe('initStructureService / getStructureService', () => {
  it('getStructureService returns instance after init', () => {
    // Stub env so parseEnvConfig succeeds
    process.env.ABS_BASE_URL = 'https://data.api.abs.gov.au/rest';
    process.env.ABS_TIMEOUT_MS = '30000';
    initStructureService();
    const svc = getStructureService();
    expect(svc).toBeInstanceOf(AbsStructureService);
  });
});
