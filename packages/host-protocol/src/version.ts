/**
 * Wire-protocol version. Bumped on any breaking change to the schemas in
 * this package. The host service rejects clients whose major version
 * doesn't match (`426 Upgrade Required`).
 *
 * Major bumps are the only ones that matter today — minor/patch are
 * reserved for additive, backwards-compatible changes.
 */
export const PROTOCOL_VERSION = "0.1.0";
