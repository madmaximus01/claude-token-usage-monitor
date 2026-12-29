# Claude Token Usage Monitor

**See what your Claude Code sessions use, in tokens and in dollars.** For Windows 64-bit.

![The overview: value per day, by model and by project](overview.png)

**[Download Claude-Token-Usage-Monitor.zip](../../releases/latest/download/Claude-Token-Usage-Monitor.zip)** (about 114 MB), then follow the steps below.

## What it shows

- Your use by day, project, model, session and 5-hour block. Click a project, a day or a session to look inside it.
- Tokens or dollars, at one click. The dollars are the pay-as-you-go value of what you used. On a flat plan you still only pay the plan.
- How large a new session is when it starts.
- Which sessions cost the most, with a search.

![The list of sessions](sessions.png)

*The projects and figures in the pictures are invented.*

## Install

1. Download `Claude-Token-Usage-Monitor.zip` and unzip it.
2. Double-click `Claude Token Usage Monitor.exe`. There is nothing to install and nothing to set up.
3. Windows may warn you the first time, because the program is not signed: click **More info**, then **Run anyway**.

You need to have used [Claude Code](https://claude.com/claude-code) on that PC. The program finds its logs by itself: `.claude\projects` in your user folder, or the folder in `CLAUDE_CONFIG_DIR`.
Chats on claude.ai or in the phone app are not in those logs, so they are not counted.

## Privacy

Nothing is sent anywhere. The program reads the logs on your own PC. The only page it opens on the internet is Anthropic's public price page, each time it starts, so the dollars stay right.
When a price changes, older days keep the price they had. Without internet it uses the last prices it saw.

## Remove it

Delete `Claude Token Usage Monitor.exe` and the folder `.cache\claude-usage` in your user folder.

## Build it yourself

With [Node.js](https://nodejs.org) on Windows:

```
npm install
npm start
npm run build
```

`npm start` opens the program from the source, `npm run build` makes `Claude Token Usage Monitor.exe`.

| File | What it is |
|---|---|
| `app/logs.js`, `app/reader.js` | Reads and adds up the logs |
| `app/prices.js` | The prices, and how they are kept up to date |
| `app/main.js`, `app/page/` | The window |
| `app/selftest.js` | The program's own check |
| `launcher.cs`, `build.mjs` | Pack it into one file |
| `demo.js` | Makes the invented logs behind the pictures |

## Licence

[MIT](LICENSE). The download contains [Electron](https://www.electronjs.org), also MIT, and Chromium; their licence texts are inside.

Made with the help of Claude. Not made or endorsed by Anthropic; "Claude" is a trademark of Anthropic.
