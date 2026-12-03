#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createOriginProMcpServer } from "./server.js";
import { resetSharedOriginBridge } from "./powerShellBridge.js";

async function main() {
  const server = createOriginProMcpServer();
  const transport = new StdioServerTransport();

  let isExiting = false;
  const cleanup = async () => {
    if (isExiting) return;
    isExiting = true;
    try {
      await resetSharedOriginBridge();
    } catch {}
    try {
      await server.close();
    } catch {}
  };

  process.on("SIGINT", async () => {
    await cleanup();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await cleanup();
    process.exit(0);
  });

  process.stdin.on("end", () => {
    cleanup().catch(() => {});
  });

  process.stdin.on("close", () => {
    cleanup().catch(() => {});
  });

  await server.connect(transport);
  console.error("OriginPro MCP server running on stdio.");
}

main().catch(async (error) => {
  console.error(error);
  try {
    await resetSharedOriginBridge();
  } catch {}
  process.exit(1);
});

