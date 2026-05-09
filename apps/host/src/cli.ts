import { startHostService } from "./index";

type ParsedArgs = {
  token?: string;
  appUrl?: string;
  port?: number;
  dbPath?: string;
  help: boolean;
  version: boolean;
};

const USAGE = `
vibe-agent — local host agent for vibe-agent.com

Usage:
  npx vibe-agent --token <token> --app-url <url> [options]

Required:
  --token <token>       Shared secret matching the web app's HOST_SERVICE_TOKEN.
  --app-url <url>       Web app base URL the host pushes events to.
                        Example: https://app.vibe-agent.com

Options:
  --port <port>         Local bind port (default: 4000).
  --db-path <path>      SQLite database file (default: ./data/host.db).
  -h, --help            Show this help.
  -v, --version         Print the host protocol version.

Environment fallbacks (used when a flag is omitted):
  HOST_SERVICE_TOKEN, WEB_BASE_URL, PORT, HOST_DB_PATH
`.trim();

function parseArgs(argv: readonly string[]): ParsedArgs {
  const out: ParsedArgs = { help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = (): string => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) {
        console.error(`[vibe-agent] missing value for ${arg}`);
        process.exit(2);
      }
      i++;
      return v;
    };
    switch (arg) {
      case "--token":
        out.token = next();
        break;
      case "--app-url":
      case "--app":
        out.appUrl = next();
        break;
      case "--port":
        out.port = Number.parseInt(next(), 10);
        if (!Number.isFinite(out.port) || out.port <= 0) {
          console.error(`[vibe-agent] --port must be a positive integer`);
          process.exit(2);
        }
        break;
      case "--db-path":
        out.dbPath = next();
        break;
      case "-h":
      case "--help":
        out.help = true;
        break;
      case "-v":
      case "--version":
        out.version = true;
        break;
      default:
        if (arg.startsWith("--token=")) out.token = arg.slice("--token=".length);
        else if (arg.startsWith("--app-url="))
          out.appUrl = arg.slice("--app-url=".length);
        else if (arg.startsWith("--port=")) {
          const n = Number.parseInt(arg.slice("--port=".length), 10);
          if (!Number.isFinite(n) || n <= 0) {
            console.error(`[vibe-agent] --port must be a positive integer`);
            process.exit(2);
          }
          out.port = n;
        } else if (arg.startsWith("--db-path="))
          out.dbPath = arg.slice("--db-path=".length);
        else {
          console.error(`[vibe-agent] unknown argument: ${arg}`);
          console.error(USAGE);
          process.exit(2);
        }
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    console.log(USAGE);
    return;
  }
  if (args.version) {
    const { PROTOCOL_VERSION } = await import("@vibe/host-protocol");
    console.log(PROTOCOL_VERSION);
    return;
  }

  // Surface the parsed values via env so any downstream module that
  // reads process.env (e.g. resolveDbPath) sees the same configuration
  // a user would get from a .env file. Args win over pre-existing env.
  if (args.token) process.env.HOST_SERVICE_TOKEN = args.token;
  if (args.appUrl) process.env.WEB_BASE_URL = args.appUrl;
  if (args.port !== undefined) process.env.PORT = String(args.port);
  if (args.dbPath) process.env.HOST_DB_PATH = args.dbPath;

  await startHostService({
    token: args.token,
    webBaseUrl: args.appUrl,
    port: args.port,
  });
}

void main();
