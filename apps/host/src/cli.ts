import { startHostService } from "./index";

type ParsedArgs = {
  apiKey?: string;
  appUrl?: string;
  dbPath?: string;
  help: boolean;
  version: boolean;
};

const USAGE = `
vibe-agent — local host agent for vibe-agent.com

Usage:
  npx vibe-agent --api-key <key> --app-url <url> [options]

Required:
  --api-key <key>       Per-host API key (the secret minted by the web
                        app's /hosts UI). Env fallback: VIBE_HOST_KEY.
  --app-url <url>       Web app base URL the host dials for the agent
                        link + posts events to. Example:
                        https://app.vibe-agent.com

Options:
  --db-path <path>      SQLite database file (default: ./data/host.db).
  -h, --help            Show this help.
  -v, --version         Print the host protocol version.

Environment fallbacks (used when a flag is omitted):
  VIBE_HOST_KEY, APP_URL, HOST_DB_PATH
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
      case "--api-key":
        out.apiKey = next();
        break;
      case "--app-url":
      case "--app":
        out.appUrl = next();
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
        if (arg.startsWith("--api-key="))
          out.apiKey = arg.slice("--api-key=".length);
        else if (arg.startsWith("--app-url="))
          out.appUrl = arg.slice("--app-url=".length);
        else if (arg.startsWith("--db-path="))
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
  if (args.apiKey) process.env.VIBE_HOST_KEY = args.apiKey;
  if (args.appUrl) process.env.APP_URL = args.appUrl;
  if (args.dbPath) process.env.HOST_DB_PATH = args.dbPath;

  await startHostService({
    webBaseUrl: args.appUrl,
  });
}

void main();
