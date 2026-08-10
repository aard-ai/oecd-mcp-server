/**
 * @fileoverview Barrel export for all OECD MCP resource definitions.
 * @module mcp-server/resources
 */

export { absDataflowResource } from './definitions/dataflow.resource.js';

import { absDataflowResource } from './definitions/dataflow.resource.js';

export const allResourceDefinitions = [absDataflowResource];
