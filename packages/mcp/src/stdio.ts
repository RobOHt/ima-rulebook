#!/usr/bin/env node
// Runs the IMA Rulebook MCP server over stdio.
//
// Usage: npx tsx packages/mcp/src/stdio.ts
// Reads the exported JSON from IMA_DATA_DIR, or from apps/web/public/data in this repository.
// stdout carries the protocol, so diagnostics go to stderr.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEFAULT_DATA_DIR, createServer } from "./server.ts";

const dataDir = process.env["IMA_DATA_DIR"] ?? DEFAULT_DATA_DIR;
const server = createServer(dataDir);
await server.connect(new StdioServerTransport());
console.error(`ima-rulebook MCP server on stdio, reading ${dataDir}`);
