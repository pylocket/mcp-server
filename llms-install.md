# Installing the PyLocket MCP server (for AI assistants)

1. Check that Node.js 20 or later is installed: `node --version`.
2. Ask the user for their PyLocket API key. They create it in the
   [Developer Portal, under Settings](https://portal.pylocket.com/settings). The server is
   part of the Pro plan: an account on the Free plan gets
   `The PyLocket MCP server is a Pro feature`, and upgrades under
   [Billing](https://portal.pylocket.com/billing).
3. Add this block to the MCP settings of the user's tool, with their key:

```json
{
  "mcpServers": {
    "pylocket": {
      "command": "npx",
      "args": ["-y", "@pylocket/mcp-server"],
      "env": { "PYLOCKET_API_KEY": "your-api-key" }
    }
  }
}
```

4. Restart the tool, then call `pylocket_diagnose`. It checks the connection, the key, the
   plan and the account, and says what is missing.

Never write the key into a file that is committed.
