---
"@lambdaorm/data-gateway-client-node": minor
---

The admin client over the MCP of management: `createAdmin(url, { transport: 'mcp' })` sends each method that has a
tool to `tools/call` of `{basePath}/admin/mcp` and answers what it answers over REST (REST stays the default). The
sessions stay on REST and `request` is `unsupported` on mcp; a tool that writes, missing because the gateway lacks
`mcp.adminWrites`, fails with `forbidden`. `tools()` and `callTool(name, args)` list and call the tools of management
on both transports.
