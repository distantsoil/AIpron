# Using AIpron from Claude

AIpron includes an MCP server, so Claude (or any MCP client) can read and update your recipes, pantry and plan. The address is in **Settings → Ask**, under *Other assistants*. It looks like `http://<server>:8000/mcp`.

**Claude Code**

```bash
claude mcp add --transport http apron http://<server>:8000/mcp
```

**Claude Desktop**

Add AIpron to Claude Desktop's local MCP servers. Clients that only run local servers can bridge to it with [`mcp-remote`](https://www.npmjs.com/package/mcp-remote).

Then try "what can we make tonight with what's in the fridge?" or "plan four dinners under 45 minutes".

> [!NOTE]
> Custom connectors added on claude.ai are reached from Anthropic's servers, so they can't see an address on your home network. Use Claude Code or Claude Desktop on the same network or VPN instead.
