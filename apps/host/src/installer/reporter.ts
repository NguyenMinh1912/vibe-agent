import pc from "picocolors";

/**
 * Tiny labelled task reporter. Each step prints `[ … ] label` while
 * running, then rewrites the line as `[ ✓ ]` or `[ ✗ ]` on completion.
 *
 * Non-TTY mode (CI, piped output) just prints one line per state change
 * so logs stay grep-able.
 */
export type StepReporter = {
  step: <T>(label: string, fn: (note: (msg: string) => void) => Promise<T>) => Promise<T>;
  log: (msg: string) => void;
  ok: (msg: string) => void;
  warn: (msg: string) => void;
  fail: (msg: string) => void;
};

export function createReporter(): StepReporter {
  const isTty = Boolean(process.stdout.isTTY);

  function rewrite(prefix: string, label: string): void {
    if (isTty) {
      process.stdout.write(`\r${prefix} ${label}\n`);
    } else {
      process.stdout.write(`${prefix} ${label}\n`);
    }
  }

  return {
    async step<T>(
      label: string,
      fn: (note: (msg: string) => void) => Promise<T>,
    ): Promise<T> {
      const pending = `${pc.dim("[")} ${pc.cyan("…")} ${pc.dim("]")}`;
      const ok = `${pc.dim("[")} ${pc.green("✓")} ${pc.dim("]")}`;
      const fail = `${pc.dim("[")} ${pc.red("✗")} ${pc.dim("]")}`;
      if (isTty) {
        process.stdout.write(`${pending} ${label}`);
      } else {
        process.stdout.write(`${pending} ${label}\n`);
      }
      let lastNote: string | null = null;
      const note = (msg: string): void => {
        lastNote = msg;
        if (isTty) {
          process.stdout.write(`\r${pending} ${label} ${pc.dim(`(${msg})`)}`);
        } else {
          process.stdout.write(`     ${msg}\n`);
        }
      };
      try {
        const result = await fn(note);
        rewrite(ok, label + (lastNote ? ` ${pc.dim(`(${lastNote})`)}` : ""));
        return result;
      } catch (err) {
        rewrite(fail, label);
        throw err;
      }
    },
    log: (msg) => process.stdout.write(`${msg}\n`),
    ok: (msg) => process.stdout.write(`${pc.green("✓")} ${msg}\n`),
    warn: (msg) => process.stdout.write(`${pc.yellow("!")} ${msg}\n`),
    fail: (msg) => process.stderr.write(`${pc.red("✗")} ${msg}\n`),
  };
}
