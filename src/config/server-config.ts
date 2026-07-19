/**
 * @fileoverview Server-specific environment configuration for oecd-mcp-server.
 * @module config/server-config
 */

import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

const ServerConfigSchema = z.object({
  baseUrl: z
    .string()
    .default('https://ns1-stathub.nso.go.th/rest')
    .describe('SDMX REST API base URL (default: Thailand NSO / TNSO)'),
  timeoutMs: z.coerce.number().default(30_000).describe('Per-request timeout in milliseconds'),
});

let _config: z.infer<typeof ServerConfigSchema> | undefined;

/** Returns the lazily-parsed server configuration. Throws ConfigurationError on invalid env vars. */
export function getServerConfig(): z.infer<typeof ServerConfigSchema> {
  _config ??= parseEnvConfig(ServerConfigSchema, {
    baseUrl: 'OECD_BASE_URL',
    timeoutMs: 'OECD_TIMEOUT_MS',
  });
  return _config;
}
