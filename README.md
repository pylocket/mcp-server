# PyLocket MCP server

[![AllMCPs](https://allmcps.com/api/badge/pylocket-mcp-server?style=directory)](https://allmcps.com/mcp/pylocket-mcp-server?verify=80c8e92a-9a7f-4e49-869c-58a53cc8b134)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-pylocket-mcp-server-0aad7385/badge.svg)](https://www.tensorblock.co/mcp/servers/github-pylocket-mcp-server-0aad7385)


Protect, license and share your Python apps from an AI assistant. This server
connects [PyLocket](https://pylocket.com) to any tool that speaks the Model
Context Protocol (MCP), such as Claude, Cursor and Windsurf. It is part of
PyLocket's Pro plan.

> This repository holds the source code of the server, its guide and its settings files.
> The only official package is [@pylocket/mcp-server](https://www.npmjs.com/package/@pylocket/mcp-server)
> on npm. We make changes in our own repository and copy them here, so we do not take pull
> requests. If you find a security problem, write to support@pylocket.com and do not open an issue.

Listed in the MCP directory: [PyLocket MCP Server on Glama](https://glama.ai/mcp/servers/pylocket/mcp-server)

## Install and run

You need Node.js 20 or later and a PyLocket account on the Pro plan. Upgrade
under [Billing](https://portal.pylocket.com/billing) in the Developer Portal; what
it costs is on the [pricing page](https://pylocket.com/pricing.html). There is
nothing to install by hand: your AI tool starts the server with

```
npx -y @pylocket/mcp-server
```

| Setting | Needed | What it is |
|---|---|---|
| `PYLOCKET_API_KEY` | Yes | Your API key |
| `PYLOCKET_API_URL` | No | The API address, which starts with `https://`. Leave it out to use `https://api.pylocket.com` |
| `PYLOCKET_DEBUG` | No | `1` writes what the server does. See [When something goes wrong](#when-something-goes-wrong) |
| `PYLOCKET_TELEMETRY` | No | `1` shares [usage data](#usage-data) with PyLocket. Off unless you set it |
| `PYLOCKET_NO_TELEMETRY` | No | `1` keeps usage data off, whatever the setting above says |

They go into the `env` block below, next to your key.

To run one server for several people, see [Over HTTP](#over-http).

## Get an API key

Create a key in the [Developer Portal, under Settings](https://portal.pylocket.com/settings).
Treat it like a password: anyone who has it can act on your account. Do not
commit a file that contains it.

## Set up your editor

Every tool below takes the same block:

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

| Tool | Where the block goes |
|---|---|
| Claude Desktop (macOS) | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Claude Desktop (Windows) | `%APPDATA%\Claude\claude_desktop_config.json` |
| Claude Code | `.mcp.json` in your project. Write `"${PYLOCKET_API_KEY}"` as the value and Claude Code reads it from your environment |
| Cursor | `.cursor/mcp.json` in your project, or `~/.cursor/mcp.json` for every project |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Any other MCP client | Its MCP settings. The server uses standard input and output (stdio) |

Restart the tool after you save the file.

## What to protect

Give the assistant the path of the file, and a version for the build. The server reads
the rest from the file and says what it read:

| Your file | What it reads |
|---|---|
| A program made with PyInstaller (one file) | Everything |
| A zip of the folder that PyInstaller, cx_Freeze or Briefcase made | Everything |
| A Mac app, zipped as `MyApp.app.zip` | Everything |
| A wheel for one system and one Python version | Everything |
| A `.py`, `.pyw` or `.pyz` file, or a wheel or zip of plain Python | The kind of file. Such a file runs on any system, so the assistant asks you which platform and Python version your users have |

It never guesses: when a file does not settle something, nothing is uploaded and the
assistant asks you. Tar archives and eggs cannot be protected.

If your project has a [`pylocket.toml`](https://docs.pylocket.com/part-2-how-to/module-selection/)
that lists what to protect or what to leave out, nothing is uploaded either, because the
assistant cannot send these lists. The message says what you can do.

## Tools

"Asks" means that the tool does nothing until you have agreed: the first answer says
what would happen, and the assistant asks you.

| Tool | What it does |
|---|---|
| `pylocket_list_apps` | Lists your apps |
| `pylocket_create_app` | Creates an app |
| `pylocket_get_app` | Shows one app |
| `pylocket_update_app` | Changes an app's name, description or Stripe price |
| `pylocket_delete_app` | Archives an app, for good. Asks |
| `pylocket_protect` | Uploads a file, waits for the protected version and returns its download link, with its progress on the way. Not offered over HTTP |
| `pylocket_get_build` | Shows how a build is doing |
| `pylocket_list_builds` | Lists an app's builds |
| `pylocket_download_build` | Returns a download link for a finished build |
| `pylocket_list_licenses` | Lists an app's licenses with the start of each key, or finds one by its key |
| `pylocket_get_license` | Shows one license and its devices, and the whole key if you ask for it |
| `pylocket_create_license` | Creates a license. This can add a fee to your bill. Asks |
| `pylocket_revoke_license` | Revokes a license, for good. Asks |
| `pylocket_extend_license` | Moves a license's end date. On a customer's free trial this can add a fee, so the assistant has to ask you first |
| `pylocket_reset_license_devices` | Frees a license's devices, so that your customer can move to another computer. A license can be reset 3 times, and the answer says how many are left. Asks |
| `pylocket_create_direct_link` | Creates a one-time download link for one person, who gets a license with it. This can add a fee to your bill. Asks |
| `pylocket_create_payment_link` | Returns the page where anyone can buy the app through your Stripe account |
| `pylocket_regenerate_payment_link` | Replaces that page's address. The old one stops working. Asks |
| `pylocket_remove_payment_link` | Switches that page off, for good. Asks |
| `pylocket_push_app_update` | Offers a build as an update to everyone who has the app. Asks, and says how many devices it would reach |
| `pylocket_clear_app_push` | Stops offering that update |
| `pylocket_push_license_update` | Offers a build as an update to one license's devices. Asks |
| `pylocket_clear_license_push` | Stops offering that update |
| `pylocket_set_webhook` | Sends the app's build events to an address of yours, and shows the signing secret once. Asks if it replaces a webhook |
| `pylocket_remove_webhook` | Stops sending them. Asks |
| `pylocket_test_webhook` | Sends a test event |
| `pylocket_get_webhook_status` | Shows the webhook's host and its last deliveries |
| `pylocket_whoami` | Shows the account the key belongs to |
| `pylocket_get_pricing` | Shows what PyLocket costs |
| `pylocket_diagnose` | Checks the connection, the key, your plan, the identity check, Stripe, your apps and their newest builds, and says what to do |
| `pylocket_explain_error` | Says what an error message means and how to put it right |

See [pricing](https://pylocket.com/pricing.html) for what a license costs.
To sell through a payment link, connect Stripe first in the
[Developer Portal](https://portal.pylocket.com/settings), under Sales & Payments.

The server also offers three prompts (`protect-my-app`, `setup-licensing`,
`distribute-app`) and five read-only resources: `pylocket://apps`,
`pylocket://apps/{app_id}`, `pylocket://builds/{build_id}`, `pylocket://docs`, which lists
PyLocket's guides, and `pylocket://docs/{page}`, which is one of them as text.

## Example

> **You:** Protect `dist/invoicer.exe` as version 1.2.0.
>
> **Assistant:** You have no app for this yet, so I created "Invoicer". It is a
> Windows program built with Python 3.12. The build is ready. Here is the
> download link for the protected file.
>
> **You:** Give Dana a license for two devices until the end of June.
>
> **Assistant:** A new license can add a fee to your bill. Shall I go ahead?
>
> **You:** Yes. Then make a download link I can send to her.
>
> **Assistant:** Done. The license ends on June 30, and this link works once.

## Over HTTP

```
npx -y @pylocket/mcp-server --http --port 3000
```

This serves at `http://127.0.0.1:3000/mcp`, for an AI tool that connects to a server by
its address. Put your API key in the tool's settings as a header:

```json
{
  "mcpServers": {
    "pylocket": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp",
      "headers": { "Authorization": "Bearer your-api-key" }
    }
  }
}
```

- Every request brings its own key, so each person acts on their own account. The server
  does not use `PYLOCKET_API_KEY` in this mode.
- Only your computer can reach it. `--host 0.0.0.0` lets others in: put HTTPS in front of
  it then, because the requests carry API keys.
- `pylocket_protect` is not offered, because it would read the server's files and not
  yours. Use the server on your own computer for that, or the
  [Developer Portal](https://portal.pylocket.com).
- Web pages cannot use it.

## Troubleshooting

Ask the assistant to diagnose PyLocket. It then checks your account in one step and says
what is missing. It can also explain an error message that you give it.

| Message | What to do |
|---|---|
| `PYLOCKET_API_KEY environment variable is required` | Add the key to the `env` block and restart the tool |
| `PYLOCKET_API_KEY holds a space, a line break or another character` | Copy the key again: something was pasted along with it |
| `Authentication failed` | Check the key |
| `The PyLocket MCP server is a Pro feature` | Upgrade to Pro, or pay an open Pro payment, under [Billing](https://portal.pylocket.com/billing) in the Developer Portal. Then ask the assistant again |
| `This developer has not completed identity verification`, or `Identity verification required` when the server starts | Your account needs its one-time identity check before you can hand out an app: see [Settings](https://portal.pylocket.com/settings#kyc) |
| `Please specify ... explicitly` | The file does not say what is asked. Tell the assistant, and the same request goes on |
| `PyLocket cannot use the list` | Your project's `pylocket.toml` has a list that the server cannot send. The message says what you can do |
| `Nothing was done` | The tool wants your yes first. The rest of the message says to what |
| `Rate limited` | The server already waited and tried again. Wait as long as the message says |
| `Limit reached` | Waiting does not help. The message says what the limit is |
| `Not a valid id` | Ask the assistant to list your apps, builds or licenses and use the id it finds |
| `The license may have been created` | No clear answer came back. Ask the assistant to try the same license again: the message holds a key that keeps it to one license and one fee |
| A timeout, or you stopped the assistant, while it created a license | The license may exist. Ask the assistant to look at your licenses first. If it is not there, ask for the same license again: that completes the first request. This holds until you restart the tool |
| `The upload stopped` or `The upload did not finish` | Check your internet connection, then ask for the same protection again. An upload may take as long as it needs, but it ends when nothing moves for 5 minutes |
| `This file is too large to be uploaded from here` | The server can send a file of up to 2 GB, if this computer has enough free memory for it. Upload a larger one, up to 5 GB, in the [PyLocket portal](https://portal.pylocket.com/apps) |
| `did not complete within 5 minutes` | The build goes on without the assistant. Ask for its status later |
| You stopped the assistant while it protected a file | Before the upload was finished, nothing is protected, and the build that was begun disappears after a week. Later than that, the build goes on: ask for its status |

Protected apps are built for Python 3.12, 3.13, 3.14 and 3.15.

### When something goes wrong

Add `"PYLOCKET_DEBUG": "1"` to the `env` block and restart the tool. The server then
writes a line for each request to PyLocket, each retry, each upload and each look at a
build, with the time:

```
2027-01-05T09:30:12.481Z [pylocket] <- GET /v1/apps: HTTP 503 after 212 ms (request_id 6f1c...)
2027-01-05T09:30:12.482Z [pylocket] GET /v1/apps: retry 1 of 3 in 1000 ms
```

The lines go to standard error, which your AI tool keeps in its log for this server. In
Claude Desktop that is `mcp-server-pylocket.log`, in `~/Library/Logs/Claude` on a Mac and
`%APPDATA%\Claude\logs` on Windows. When you write to support, send the lines around the
problem: the `request_id` lets us find the same request on our side. The lines hold ids of
your apps and builds, but no API key, no license key, no download link and nothing from your
files. They stay on your computer until you send them. Take the setting out again afterwards.

## Privacy

- The server runs on your computer and talks to the PyLocket API over HTTPS. Whoever
  runs a server for others [over HTTP](#over-http) handles their keys: use one only from
  someone you trust.
- When the assistant reads a guide, the server gets the guides from docs.pylocket.com,
  without your API key. When it explains an error message, it looks in a list of its own and
  sends the message to nobody.
- It reads two kinds of local files: the file you ask it to protect, and the nearest
  `pylocket.toml` in that file's folder or above it, to see whether it holds a list. Only
  the first goes to PyLocket's storage, at an address the API gives for that upload.
  Check the path before you approve `pylocket_protect`.
- It writes no files, and sends usage data only if you turn it on. See below.
- Your AI tool sees what the tools return, such as app names, customer e-mail
  addresses and download links. A whole license key is shown only when it is
  created or when you ask for it, a webhook's signing secret only when it is
  made, and a webhook's address never.

### Usage data

The server sends no usage data unless you set `PYLOCKET_TELEMETRY` to `1`. If you do, you
help us see which tools work and which do not. After each tool call it then sends these
fields to PyLocket, and nothing else:

| Field | What it holds | Example |
|---|---|---|
| `tool` | The tool's name | `pylocket_protect` |
| `status` | `ok`, `error` or `cancelled` | `error` |
| `http_status` | The number of PyLocket's refusal, if that is why the call failed | `403` |
| `latency_ms` | How long the call took, in milliseconds | `1840` |
| `server_version` | This server's version | `1.3.1` |
| `node_version` | Your version of Node.js | `24.12.0` |

Your API key is not sent with it, and neither are file names, ids, license keys, e-mail
addresses or anything that you or the assistant wrote. As with every request, our servers
see the network address it comes from. It is not stored with these fields.

To turn it off, take the setting out. `PYLOCKET_NO_TELEMETRY=1` keeps it off even where
`PYLOCKET_TELEMETRY` is set, for example by your company. A server that is run for others
[over HTTP](#over-http) never sends any.

## Versions and support

The version follows semantic versioning, and [CHANGELOG.md](CHANGELOG.md) lists what
changed. Guides are at
[docs.pylocket.com](https://docs.pylocket.com), and the ways to reach support
are in [License Terms & Support](https://docs.pylocket.com/part-5-license/terms/).
