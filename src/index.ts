#!/usr/bin/env node
/**
 * @fileoverview oecd-mcp-server MCP server entry point.
 * @module index
 */

import { createApp } from '@cyanheads/mcp-ts-core';
import { allPromptDefinitions } from './mcp-server/prompts/index.js';
import { allResourceDefinitions } from './mcp-server/resources/index.js';
import { allToolDefinitions } from './mcp-server/tools/index.js';
import { initDataService } from './services/abs-data/abs-data-service.js';
import { initStructureService } from './services/abs-structure/abs-structure-service.js';
import { setCanvas } from './services/canvas-accessor/canvas-accessor.js';

await createApp({
  name: 'oecd-mcp-server',
  title: 'oecd-mcp-server',
  tools: allToolDefinitions,
  resources: allResourceDefinitions,
  prompts: allPromptDefinitions,
  instructions:
    'Australian Bureau of Statistics MCP server — keyless access to ~1,200 ABS dataflows ' +
    'via SDMX 2.1.\n' +
    'Workflow: abs_search_datasets → abs_get_dataset_info → abs_get_dimension_values ' +
    '→ abs_query_dataset.\n' +
    'Flow refs are {agency},{dataflow_id} — e.g. "ABS,ABS_ANNUAL_ERP_LGA2016". Pass them ' +
    'through verbatim; ABS dataflow ids are plain and need no reformatting.\n' +
    'ABS publishes under the single agency "ABS", so abs_list_agencies is rarely needed.\n' +
    'Large results (long or multi-region time-series) spill to DataCanvas; ' +
    'use abs_dataframe_describe + abs_dataframe_query for SQL analytics.\n' +
    'All data is sourced from the ABS and subject to their terms of use.',
  setup(core) {
    setCanvas(core.canvas);
    initStructureService();
    initDataService();
  },
});
