> [!WARNING]
> **Research fork — not for data access.**
> This is an Aard AI research clone of
> [`cyanheads/oecd-mcp-server`](https://github.com/cyanheads/oecd-mcp-server), modified to
> study how MCP servers behave when retargeted at a different SDMX endpoint. It is not
> maintained, not published to any package registry, and **must not be used as an MCP server
> for data access**. Use the upstream project for that.

<div align="center">
  <h1>@aard-ai/abs-mcp-server</h1>
  <p><b>Search, explore, and query 1,200+ Australian Bureau of Statistics datasets (population, CPI, labour force, national accounts) via SDMX over MCP. STDIO or Streamable HTTP.</b>
  <div>7 Tools • 1 Resource</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.2.0-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^1.29.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![TypeScript](https://img.shields.io/badge/TypeScript-^6.0.3-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.3.11-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

---

## About this fork

This is a fork of [`cyanheads/oecd-mcp-server`](https://github.com/cyanheads/oecd-mcp-server),
retargeted from the OECD SDMX endpoint to the **Australian Bureau of Statistics**
(`https://data.api.abs.gov.au/rest`). Upstream remains the origin of the architecture and the
`@cyanheads/mcp-ts-core` framework it is built on.

Both endpoints are SIS-CC ".Stat Suite" nodes speaking SDMX-REST v1, so most of the machinery
carries over unchanged. What did not carry over is documented below — several items were
outright defects against ABS rather than cosmetic differences.

### What changed, and why

**1. Endpoint and attribution.** Base URL, the `ABS_BASE_URL` / `ABS_TIMEOUT_MS` env vars, and
`source: "ABS"` on every observation row. The upstream server also stated "All data is
attributed to OECD per their terms of use" in its server instructions — served on every
`initialize`, and simply false once pointed at ABS.

**2. Flow references are plain, not `dsd@df`.** OECD dataflow ids literally embed
`DSD_X@DF_Y`, and upstream's parser *required* the `@`. ABS ids are plain (`CPI`,
`ABS_ANNUAL_ERP_LGA2016`) and the DSD id always equals the dataflow id, so the parser rejected
the natural ABS reference and the catalogue walker compensated by minting doubled refs like
`ABS,CPI@CPI`. An agent handed `ABS,CPI@CPI` that sensibly simplified it to `ABS,CPI` got a
hard failure. Flow refs are now `{agency},{dataflow_id}`; the legacy `dsd@df` form is still
accepted so refs minted against an OECD-shaped endpoint keep working.

**3. Observation URLs.** ABS serves observations at `/data/{dataflow_id}/{key}`; the
OECD-specific `/data/{agency},{dsd}%40{df}/{key}` form returns 404 here.

**4. Empty results were reported as missing dataflows.** The 404 handler matched only OECD's
`NoResultsFound` spelling. ABS returns `NoRecordsFound`, so a valid query that simply matched
no observations surfaced as "Dataflow not found" — sending the agent back to re-discover a
flow ref that was correct all along. Both spellings now match.

**5. `non_production` was always false.** SDMX annotations identify themselves with either
`id` or `type`. ABS uses `type`; upstream checked only `id`. Every one of the 1,223 ABS
dataflows reported as production, including the 1,222 ABS explicitly flags. Note the ratio —
ABS applies this annotation to nearly its whole catalogue, so it is a metadata marker, not a
quality signal, and the tool descriptions say so.

**6. Search enrichment crashed on uncapped searches.** The `totalCount` enrichment field was
declared required but only populated when the result limit actually capped the list. Any
search returning fewer matches than the limit failed output validation and returned an error
instead of the results it had already found — 623 of 734 search calls in an earlier ABS
benchmark run. Not ABS-specific; it fires on any endpoint.

**7. Naming.** Tools are `abs_*`, the resource scheme is `abs://`, and every example
identifier is a real ABS one. This is not cosmetic: tool descriptions instruct the model by
naming other tools, and OECD identifiers on an ABS server were measurably misleading models
during tool selection.

**8. Single agency.** ABS publishes everything under the agency `ABS`, so `abs_list_agencies`
and the `agency_id` search filter rarely narrow anything. Their descriptions say so rather
than implying a department hierarchy that does not exist here.

Endpoint facts above were verified live against `data.api.abs.gov.au` on 2026-08-11.

---

## Tools

Five discovery and data tools plus two SQL analytics tools for large query results:

| Tool | Description |
|:-----|:------------|
| `abs_list_agencies` | List SDMX agencies on the ABS node and their dataflow counts |
| `abs_search_datasets` | Search 1,200+ ABS dataflows by keyword or theme |
| `abs_get_dataset_info` | Fetch a dataflow's dimensions, key order, and codelist references |
| `abs_get_dimension_values` | Fetch valid codes and labels for one dimension (regions, measures, frequencies) |
| `abs_query_dataset` | Fetch observations filtered by dimension key and time range; spills large results to DataCanvas |
| `abs_dataframe_describe` | List DataCanvas tables and columns staged by a prior `abs_query_dataset` spill |
| `abs_dataframe_query` | Run a read-only SQL SELECT against DataCanvas tables |

### `abs_search_datasets`

The usual entry point. Search the full catalogue of 1,200+ ABS dataflows by keyword.

- Every whitespace-separated term must appear as a case-insensitive **substring of the dataflow name**. Descriptions and codes are not indexed, so short general terms match best.
- Returns `flow_ref` values (e.g. `ABS,ABS_ANNUAL_ERP_LGA2016`) — pass them through verbatim to `abs_get_dataset_info` or `abs_query_dataset`.
- Fetches and filters in memory; the full catalogue is re-fetched per call.
- `agency_id` is accepted but rarely useful — see `abs_list_agencies` below.

---

### `abs_list_agencies`

Enumerate the agencies publishing on the ABS node and their dataflow counts.

- On the public ABS endpoint this returns exactly one agency (`ABS`, 1,223 dataflows), so it is rarely worth a call — go straight to `abs_search_datasets`.
- Retained because the underlying tally is generic: an SDMX node can host several agencies.

---

### `abs_get_dataset_info`

Inspect a dataflow's structure before querying.

- Returns all dimensions in key order (position 1, 2, 3 …) — dimension order is required to construct the dot-delimited key for `abs_query_dataset`
- Shows codelist references for each dimension — pass to `abs_get_dimension_values` to resolve human-readable names to SDMX codes
- Surfaces the `NonProductionDataflow` annotation. ABS applies this to almost its entire catalogue, so treat it as a metadata marker rather than a warning
- Required before calling `abs_query_dataset` on an unfamiliar dataflow

---

### `abs_get_dimension_values`

Resolve human-readable names (regions, measures) to SDMX codes.

- Returns all valid code + label pairs for a single dimension (e.g. `LGA_2016` → `10050`/`Albury`)
- Large codelists are returned in full — ABS geography codelists run to hundreds of entries (`CL_LGA_2016` has 573)
- Dimensions without a codelist return a `notice` explaining they accept free-form values
- Use substring matching on the returned list to find the right code before building a key

---

### `abs_query_dataset`

Fetch observations from an ABS dataflow filtered by dimension key and time range.

- Accepts a dot-delimited key (e.g. `ERP.3.TT.0.A`) where empty segments are wildcards and `+` separates multiple values
- Optional `start_period` / `end_period` bound the time range (`2016`, `2016-Q1`)
- Decodes SDMX-JSON index notation (`0:0:2:3:0`) into human-readable row objects with dimension labels
- Every response row includes `source: "ABS"`
- A valid key that matches no observations returns **zero rows**, not an error
- **Small results**: all observations returned inline
- **Large results** (long or multi-region time-series): returns a `canvas_id` + `truncated: true` — use `abs_dataframe_describe` to list tables, then `abs_dataframe_query` for SQL analytics

---

### `abs_dataframe_describe` / `abs_dataframe_query`

SQL analytics over observation data staged by `abs_query_dataset`.

When `abs_query_dataset` returns `truncated: true`, the full result is staged on a DuckDB-backed DataCanvas. Pass the `canvas_id` to:

- **`abs_dataframe_describe`** — list staged table names and their columns. Run this first to discover the schema before writing SQL.
- **`abs_dataframe_query`** — run a single-statement SQL SELECT. Supports aggregates, window functions, GROUP BY, ORDER BY, and standard DuckDB SQL.

Requires `CANVAS_PROVIDER_TYPE=duckdb`. Read-only: writes, DDL, and system catalog access are rejected.

**Typical workflow for a large query:**

```text
abs_query_dataset → { canvas_id, truncated: true, rows: [preview...] }
  → abs_dataframe_describe(canvas_id) → table/column names
  → abs_dataframe_query(canvas_id, "SELECT lga_2016, AVG(value) FROM df_... GROUP BY lga_2016")
```

## Resources

| Type | Name | Description |
|:-----|:-----|:------------|
| Resource | `abs://dataflow/{agency_id}/{flow_id}` | Dimension metadata for a single ABS dataflow — same content as `abs_get_dataset_info` |

`{flow_id}` is the plain dataflow id — no encoding needed. Example: `abs://dataflow/ABS/ABS_ANNUAL_ERP_LGA2016`.
Legacy `{dsd_id}@{df_id}` ids are also accepted, with `@` percent-encoded as `%40`.

All resource data is also reachable via tools. Use `abs_get_dataset_info` for the same content.

## Features

Built on [`@cyanheads/mcp-ts-core`](https://www.npmjs.com/package/@cyanheads/mcp-ts-core):

- Declarative tool, resource, and prompt definitions — single file per primitive, framework handles registration and validation
- Unified error handling — handlers throw, framework catches, classifies, and formats
- Pluggable auth: `none`, `jwt`, `oauth`
- Swappable storage backends: `in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`
- Structured logging with optional OpenTelemetry tracing
- STDIO and Streamable HTTP transports

ABS-specific:

- Keyless access — no API key required; the ABS SDMX 2.1 REST API is fully public
- Covers 1,223 dataflows (population and demography, CPI, labour force, national accounts, health, industry, census)
- `AllDimensions` observation mode — one-pass SDMX-JSON decoding into flat row objects; no nested series key reconstruction
- `abs_query_dataset` materializes large observation sets on a DuckDB DataCanvas for in-conversation SQL analytics
- ABS source attribution (`source: "ABS"`) on every observation row

Agent-friendly output:

- Workflow-aware tool surface — `flow_ref` from search flows directly into info, values, and query tools without reconstruction
- Spill signaling — `truncated: true` + `canvas_id` tells the agent to switch to SQL instead of parsing a truncated inline list
- Full SDMX decoding server-side — agents see `{ ref_area: "United States", measure: "Gross domestic product", obs_value: 26054 }`, not raw index arrays

## Getting started

Add the following to your MCP client configuration file.

```json
{
  "mcpServers": {
    "abs-mcp-server": {
      "type": "stdio",
      "command": "bunx",
      "args": ["@aard-ai/abs-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info"
      }
    }
  }
}
```

Or with npx (no Bun required):

```json
{
  "mcpServers": {
    "abs-mcp-server": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@aard-ai/abs-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info"
      }
    }
  }
}
```

Or with Docker:

```json
{
  "mcpServers": {
    "abs-mcp-server": {
      "type": "stdio",
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "MCP_TRANSPORT_TYPE=stdio",
        "ghcr.io/aard-ai/abs-mcp-server:latest"
      ]
    }
  }
}
```

To enable DataCanvas SQL analytics for large query results, add `CANVAS_PROVIDER_TYPE=duckdb`:

```json
{
  "mcpServers": {
    "abs-mcp-server": {
      "type": "stdio",
      "command": "bunx",
      "args": ["@aard-ai/abs-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "CANVAS_PROVIDER_TYPE": "duckdb"
      }
    }
  }
}
```

For Streamable HTTP, set the transport and start the server:

```sh
MCP_TRANSPORT_TYPE=http MCP_HTTP_PORT=3010 bun run start:http
# Server listens at http://localhost:3010/mcp
```

### Prerequisites

- [Bun v1.3.11](https://bun.sh/) or higher (or Node.js v24+).
- No API key required — the ABS SDMX API is free and public.

### Installation

1. **Clone the repository:**

```sh
git clone https://github.com/aard-ai/oecd-mcp-server.git
```

2. **Navigate into the directory:**

```sh
cd oecd-mcp-server
```

3. **Install dependencies:**

```sh
bun install
```

4. **Configure environment:**

```sh
cp .env.example .env
# edit .env — most vars are optional; no API key required
```

## Configuration

All configuration is validated at startup via Zod schemas in `src/config/server-config.ts`. Key environment variables:

| Variable | Description | Default |
|:---------|:------------|:--------|
| `ABS_BASE_URL` | ABS SDMX REST API base URL. | `https://data.api.abs.gov.au/rest` |
| `ABS_TIMEOUT_MS` | Per-request timeout in milliseconds. | `30000` |
| `CANVAS_PROVIDER_TYPE` | Canvas engine. Set to `duckdb` to enable DataCanvas for large `abs_query_dataset` results. | `none` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | Port for HTTP server. | `3010` |
| `MCP_AUTH_MODE` | Auth mode: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (RFC 5424). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). | `<project-root>/logs` |
| `OTEL_ENABLED` | Enable [OpenTelemetry instrumentation](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |

See [`.env.example`](./.env.example) for the full list of optional overrides.

## Running the server

### Local development

- **Build and run:**

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:stdio
  # or
  bun run start:http
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck   # Lint, format, typecheck, security
  bun run test       # Vitest test suite
  bun run lint:mcp   # Validate MCP definitions against spec
  ```

### Docker

```sh
docker build -t abs-mcp-server .
docker run --rm -p 3010:3010 abs-mcp-server
```

The Dockerfile defaults to HTTP transport, stateless session mode, and logs to `/var/log/abs-mcp-server`. OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:----------|:--------|
| `src/index.ts` | `createApp()` entry point — registers tools/resources and initializes services. |
| `src/config/` | Server-specific environment variable parsing and validation with Zod. |
| `src/mcp-server/tools/definitions/` | Tool definitions (`*.tool.ts`) — seven tools for ABS data discovery and retrieval. |
| `src/mcp-server/resources/definitions/` | Resource definitions (`*.resource.ts`) — the `abs://dataflow` resource. |
| `src/services/abs-structure/` | ABS SDMX structure service — dataflows, data structures, codelists. |
| `src/services/abs-data/` | ABS SDMX data service — observations, SDMX-JSON decoding, DataCanvas spillover. |
| `src/services/canvas-accessor/` | DataCanvas accessor — registers and exposes the framework canvas instance to tools. |
| `tests/` | Unit and integration tests mirroring `src/`. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging, `ctx.state` for tenant-scoped storage
- Register new tools and resources via the barrels in `src/mcp-server/*/index.ts`
- Wrap external API calls: validate raw SDMX-JSON → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues and pull requests are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## Credits

Forked from [`cyanheads/oecd-mcp-server`](https://github.com/cyanheads/oecd-mcp-server) by
Casey Hand, and built on [`@cyanheads/mcp-ts-core`](https://www.npmjs.com/package/@cyanheads/mcp-ts-core).
The tool architecture, DataCanvas spillover design, and SDMX-JSON decoder originate there.

Data is sourced from the [Australian Bureau of Statistics](https://www.abs.gov.au/) and is
subject to their [terms of use](https://www.abs.gov.au/website-privacy-copyright-and-disclaimer).

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.
