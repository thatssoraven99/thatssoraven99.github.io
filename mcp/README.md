# Closet MCP Server

Lets an AI assistant (Claude Desktop, Grok Build, or any MCP app) use Raven's closet as tools:
browse it, search it, put outfits together from clothes Raven actually owns, and add new pieces.

## The 4 tools

| Tool | What it does | Inputs (`*` = required) |
|---|---|---|
| `list_items` | Lists clothes, with optional filters | `category` (top, bottom, dress, outerwear, shoes, accessory), `color`, `season`, `location` |
| `search_items` | Finds pieces by keyword, e.g. "satin", "plaid", "thigh-high" | `query`* |
| `suggest_outfit` | Builds an outfit **only from owned items** for an occasion and temperature, with a grab list of where each piece lives | `occasion`*, `temperature_f`, `exclude_ids` (pieces you "swiped" away) |
| `add_item` | Adds a new piece to the closet | `name`*, `category`*, `color`*, `location`*, plus optional `material`, `pattern`, `seasons`, `styles`, `tags`, `photo`, `notes` |

## How it's built (a map for designers)

```
mcp/
├── src/closet.ts         ← the "brain": item shape, filtering, search, outfit rules
├── src/index.ts          ← the MCP part: names, descriptions, and input schemas for each tool
├── data/
│   ├── closet.sample.json  ← 20 example pieces (safe to share)
│   └── closet.json         ← YOUR real closet (created on first run, never uploaded)
└── test/server.test.mjs  ← automated checks that every tool works
```

- **Where your data lives:** one JSON file, `data/closet.json`. It's created from the sample the first
  time the server runs. It's listed in `.gitignore`, so it is **never** pushed to GitHub or published on
  your website. To keep it somewhere else (like iCloud Drive), set `CLOSET_DATA_PATH` to a full file path.
- **How outfits are picked:** `suggest_outfit` reads the occasion for clues ("cocktail" → going-out,
  "tech" → work), turns the temperature into a season, scores every piece, and picks the best dress
  (or top + bottom), shoes, a coat when it's under 60°F, and one accessory. It keeps to one bold color
  and says what's missing if your closet doesn't have something.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer. In Terminal:

```bash
cd mcp
npm install
npm run build
```

`npm test` builds and runs the automated checks. `npm start` runs the server, but on its own it just
waits quietly for an AI app to talk to it. That's normal.

## Try it in the MCP Inspector

The Inspector is a free web page for clicking through your tools by hand:

```bash
npm run inspect
```

It opens a browser tab. Click **Connect**, open the **Tools** tab, click **List Tools**, pick a tool,
fill in the boxes, and click **Run Tool**.

## Connect to Claude Desktop

1. Find the full path to the server. In the `mcp` folder, run:
   ```bash
   echo "$(pwd)/dist/index.js"
   ```
2. In Claude Desktop, open **Settings → Developer → Edit Config**. That opens
   `~/Library/Application Support/Claude/claude_desktop_config.json`.
3. Add this, swapping in your path from step 1:
   ```json
   {
     "mcpServers": {
       "closet": {
         "command": "node",
         "args": ["/Users/YOU/thatssoraven99.github.io/mcp/dist/index.js"]
       }
     }
   }
   ```
   If the file already has an `"mcpServers"` section, add just the `"closet": { ... }` part inside it.
4. Quit Claude Desktop completely (⌘Q) and open it again. The closet tools appear under the tools icon
   in the chat box.
5. Try: *"What should I wear to a cocktail mixer tonight? It's 40°F."*

**If it doesn't show up:** Claude Desktop may not find `node`. Run `which node` in Terminal and put that
full path (for example `/opt/homebrew/bin/node`) in `"command"` instead of `"node"`.

## Connect to Grok Build

Grok Build (xAI's terminal coding agent) adds local servers with one command:

```bash
grok mcp add closet -- node /Users/YOU/thatssoraven99.github.io/mcp/dist/index.js
```

Check it with `grok mcp doctor closet`, or type `/mcps` inside a Grok session. Or add it by hand to
`~/.grok/config.toml`:

```toml
[mcp_servers.closet]
command = "node"
args = ["/Users/YOU/thatssoraven99.github.io/mcp/dist/index.js"]
```

Grok Build is in beta, so check [its MCP docs](https://docs.x.ai/build/features/mcp-servers) if a command changes.

## Using a different closet file

Both apps can pass `CLOSET_DATA_PATH`:

- Claude Desktop: add `"env": { "CLOSET_DATA_PATH": "/full/path/closet.json" }` next to `"args"`.
- Grok Build: `grok mcp add closet -e CLOSET_DATA_PATH=/full/path/closet.json -- node /full/path/dist/index.js`

## Privacy

- Your closet file stays on your computer. Nothing is uploaded anywhere by this server.
- When you chat, the AI app (Claude or Grok) sees the results of the tools it calls, like any other
  message in the conversation.
- There's no photo upload. `photo` is just an optional link. Keep your private try-on photo out of
  this file.
