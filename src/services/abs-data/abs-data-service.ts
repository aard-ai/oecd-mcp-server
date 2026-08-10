/**
 * @fileoverview ABS SDMX data service — wraps the observations endpoint and decodes SDMX-JSON v2.
 * @module services/abs-data/abs-data-service
 */

import { notFound, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { withRetry } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import { parseFlowRef } from '@/services/abs-structure/abs-structure-service.js';

/**
 * Allowed characters in an SDMX dimension key segment value.
 * Keys are dot-delimited; each segment is alphanumeric/underscore/hyphen or empty (wildcard).
 * The '+' separator (multi-value) and trailing dots (wildcards) are also permitted.
 * Reject path-traversal sequences and special chars that could alter the URL structure.
 */
const SDMX_KEY_SAFE = /^[A-Za-z0-9._+%-]*$/;

import type { AbsDataResult, DecodedRow } from './types.js';

const DATA_ACCEPT = 'application/vnd.sdmx.data+json;version=2.0';
// Forces English labels, and works around a .Stat Suite quirk: Node's fetch
// omits Accept-Language, and some nodes (OECD's notably) answer HTTP 500 to a
// structured Accept header without it. Harmless on ABS, which is English-only.
const ACCEPT_LANGUAGE = 'en';

async function fetchDataRaw(
  url: string,
  signal?: AbortSignal,
): Promise<{ status: number; body: string }> {
  const config = getServerConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  const combinedSignal = signal
    ? (() => {
        const ac = new AbortController();
        signal.addEventListener('abort', () => ac.abort());
        controller.signal.addEventListener('abort', () => ac.abort());
        return ac.signal;
      })()
    : controller.signal;

  try {
    const res = await fetch(url, {
      headers: { Accept: DATA_ACCEPT, 'Accept-Language': ACCEPT_LANGUAGE },
      signal: combinedSignal,
    });
    const body = await res.text();
    return { status: res.status, body };
  } finally {
    clearTimeout(timeout);
  }
}

let _instance: AbsDataService | undefined;

/** Service for fetching and decoding ABS SDMX observation data. */
export class AbsDataService {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  /**
   * Fetch observations for a dataflow, decoding SDMX-JSON with AllDimensions mode.
   *
   * @param flowRef - e.g. `ABS,ABS_ANNUAL_ERP_LGA2016`
   * @param key - dot-delimited dimension key, e.g. `A.USA.B1GQ..`
   * @param startPeriod - ISO date string or period code, e.g. `2010`
   * @param endPeriod - ISO date string or period code, e.g. `2023`
   * @param signal - optional AbortSignal
   */
  async fetchData(
    flowRef: string,
    key: string,
    startPeriod?: string,
    endPeriod?: string,
    signal?: AbortSignal,
  ): Promise<AbsDataResult> {
    const parts = parseFlowRef(flowRef);
    if (!parts) {
      throw new Error(`Invalid flow_ref format: ${flowRef}`);
    }

    // Validate the key before inserting it into the URL path.
    // SDMX keys use dots as dimension separators, '+' for multi-value, and alphanumerics/underscores.
    // Reject any characters that could alter the URL path structure (e.g. '/', '\0', '?', '#').
    if (!SDMX_KEY_SAFE.test(key)) {
      throw new Error(`Invalid dimension key format: key contains disallowed characters`);
    }

    // ABS (and other plain-id .Stat Suite nodes) expose observations at
    // /data/{dfId}/{key}. The OECD-only `{agency},{dsd}%40{df}` form 404s here
    // because ABS dataflow ids are plain (no embedded `DSD@DF`), so use the raw
    // dataflow id parsed from the flow_ref.
    let url = `${this.baseUrl}/data/${parts.dfId}/${key}?dimensionAtObservation=AllDimensions`;
    if (startPeriod) url += `&startPeriod=${encodeURIComponent(startPeriod)}`;
    if (endPeriod) url += `&endPeriod=${encodeURIComponent(endPeriod)}`;

    const retryOpts = signal ? { maxRetries: 2, signal } : { maxRetries: 2 };
    const { status, body } = await withRetry(() => fetchDataRaw(url, signal), retryOpts).catch(
      (err: unknown) => {
        throw serviceUnavailable(`Failed to fetch ABS data for ${flowRef}`, {}, { cause: err });
      },
    );

    // .Stat Suite nodes answer 404 for two very different situations, both with
    // a plain-text body: the dataflow is unknown, or the dataflow is fine and the
    // key simply selected no observations. Only the first is an error.
    //
    // Verified live against ABS on 2026-08-11:
    //   valid flow + unmatched key -> "NoRecordsFound"
    //   unknown flow               -> "Could not find Dataflow and/or DSD related
    //                                  with this data request"
    // OECD spells the empty case "NoResultsFound", so both spellings are matched.
    // Getting this wrong is costly: an empty result reported as "dataflow not
    // found" sends the caller back to re-discover a flow ref that was correct.
    if (status === 404) {
      if (/no\s*(records?|results?)\s*found/i.test(body)) {
        return { rows: [], rowCount: 0, source: 'ABS' };
      }
      throw notFound(`Dataflow not found: ${flowRef}`, { flowRef, status });
    }
    if (status === 400) {
      throw new Error('Invalid key or query parameter');
    }
    if (status >= 500) {
      throw serviceUnavailable(`ABS data API returned HTTP ${status}`, { status });
    }

    // Parse JSON
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw serviceUnavailable('ABS data API returned non-JSON response', { status });
    }

    return decodeObservations(parsed);
  }
}

export function initDataService(): void {
  const config = getServerConfig();
  _instance = new AbsDataService(config.baseUrl);
}

export function getDataService(): AbsDataService {
  if (!_instance) throw new Error('AbsDataService not initialized');
  return _instance;
}

// ── SDMX-JSON v2 AllDimensions decoder ───────────────────────────────────────

function decodeObservations(data: unknown): AbsDataResult {
  const root = data as Record<string, unknown>;
  const dataRoot = root?.data as Record<string, unknown> | undefined;
  const dataSets = (dataRoot?.dataSets ?? []) as Array<Record<string, unknown>>;
  const structures = (dataRoot?.structures ?? []) as Array<Record<string, unknown>>;

  if (!dataSets.length || !structures.length) {
    return { rows: [], rowCount: 0, source: 'ABS' };
  }

  // Safe: length checks above guarantee both arrays have at least one element
  const dataSet = dataSets[0] as Record<string, unknown>;
  const structure = structures[0] as Record<string, unknown>;

  // AllDimensions: all dimensions are at observation level
  const dimsMeta = structure?.dimensions as Record<string, unknown> | undefined;
  const obsDims = (dimsMeta?.observation ?? []) as Array<Record<string, unknown>>;

  // Build dimension value lookup: dimIndex → { valueIndex → { id, name } }
  const dimValueMaps = obsDims.map((dim) => {
    const values = (dim.values ?? []) as Array<Record<string, unknown>>;
    return {
      id: String(dim.id ?? ''),
      values: values.map((v) => ({
        id: String(v.id ?? ''),
        name: String(v.name ?? v.id ?? ''),
      })),
    };
  });

  // Observations: key is colon-delimited index tuple e.g. "0:0:2:3:0:0"
  const observations = (dataSet.observations ?? {}) as Record<string, Array<unknown>>;

  const rows: DecodedRow[] = [];

  for (const [key, obsValues] of Object.entries(observations)) {
    const indices = key.split(':').map(Number);
    const row: DecodedRow = { value: null, source: 'ABS' };

    const numVal = (obsValues as Array<unknown>)[0];
    row.value = typeof numVal === 'number' ? numVal : null;

    for (let i = 0; i < indices.length; i++) {
      const dimMeta = dimValueMaps[i];
      if (!dimMeta) continue;
      const idx = indices[i];
      if (idx === undefined) continue;
      const valueEntry = dimMeta.values[idx];
      if (!valueEntry) continue;
      // Use the name (human-readable label)
      row[dimMeta.id] = valueEntry.name;
    }

    rows.push(row);
  }

  return { rows, rowCount: rows.length, source: 'ABS' };
}
