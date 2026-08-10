/**
 * @fileoverview Barrel export for all OECD MCP tool definitions.
 * @module mcp-server/tools
 */

export { absDataframeDescribe } from './definitions/dataframe-describe.tool.js';
export { absDataframeQuery } from './definitions/dataframe-query.tool.js';
export { absGetDatasetInfo } from './definitions/get-dataset-info.tool.js';
export { absGetDimensionValues } from './definitions/get-dimension-values.tool.js';
export { absListAgencies } from './definitions/list-agencies.tool.js';
export { absQueryDataset } from './definitions/query-dataset.tool.js';
export { absSearchDatasets } from './definitions/search-datasets.tool.js';

import { absDataframeDescribe } from './definitions/dataframe-describe.tool.js';
import { absDataframeQuery } from './definitions/dataframe-query.tool.js';
import { absGetDatasetInfo } from './definitions/get-dataset-info.tool.js';
import { absGetDimensionValues } from './definitions/get-dimension-values.tool.js';
import { absListAgencies } from './definitions/list-agencies.tool.js';
import { absQueryDataset } from './definitions/query-dataset.tool.js';
import { absSearchDatasets } from './definitions/search-datasets.tool.js';

export const allToolDefinitions = [
  absListAgencies,
  absSearchDatasets,
  absGetDatasetInfo,
  absGetDimensionValues,
  absQueryDataset,
  absDataframeDescribe,
  absDataframeQuery,
];
