import { arch as nodeArch, platform as nodePlatform } from "node:os";

/**
 * The Zonky embedded-postgres binaries (Maven Central) ship one tarball
 * per `<os>-<arch>` pair, built from the official upstream sources. We
 * download those directly — no Docker, no system Postgres install.
 *
 * Reference: https://github.com/zonkyio/embedded-postgres-binaries
 *
 * The artifact coordinate is:
 *   io.zonky.test.postgres:embedded-postgres-binaries-<os>-<arch>:<version>
 * which resolves to a JAR. Inside the JAR is `postgres-<os>-<arch>.txz`
 * (an LZMA-compressed tar). To keep our installer dep-free we use the
 * raw Maven Central URL and unpack the JAR (it's just a zip).
 */

export type PgPlatform = {
  os: "linux" | "darwin" | "windows";
  arch: "amd64" | "arm64" | "arm32v6" | "arm32v7" | "i386";
  /** The Zonky artifact id slug, e.g. `linux-amd64`. */
  slug: string;
};

export function detectPlatform(): PgPlatform {
  const os = nodePlatform();
  const arch = nodeArch();
  if (os === "linux") {
    if (arch === "x64") return { os: "linux", arch: "amd64", slug: "linux-amd64" };
    if (arch === "arm64")
      return { os: "linux", arch: "arm64", slug: "linux-arm64v8" };
    if (arch === "arm")
      return { os: "linux", arch: "arm32v7", slug: "linux-arm32v7" };
    if (arch === "ia32")
      return { os: "linux", arch: "i386", slug: "linux-i386" };
  } else if (os === "darwin") {
    if (arch === "x64") return { os: "darwin", arch: "amd64", slug: "darwin-amd64" };
    if (arch === "arm64")
      return { os: "darwin", arch: "arm64", slug: "darwin-arm64v8" };
  } else if (os === "win32") {
    if (arch === "x64")
      return { os: "windows", arch: "amd64", slug: "windows-amd64" };
    if (arch === "ia32")
      return { os: "windows", arch: "i386", slug: "windows-i386" };
  }
  throw new Error(
    `Unsupported platform for embedded Postgres: os=${os} arch=${arch}. ` +
      `See https://github.com/zonkyio/embedded-postgres-binaries for the matrix.`,
  );
}

/**
 * Pinning a specific Postgres release keeps installs reproducible.
 * Bump when we want to roll the embedded version forward.
 */
export const EMBEDDED_PG_VERSION = "16.4.0";

export function jarUrl(platform: PgPlatform, version = EMBEDDED_PG_VERSION): string {
  const artifact = `embedded-postgres-binaries-${platform.slug}`;
  return (
    `https://repo1.maven.org/maven2/io/zonky/test/postgres/${artifact}/` +
    `${version}/${artifact}-${version}.jar`
  );
}
