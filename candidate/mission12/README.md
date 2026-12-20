# Mission 12 — Visualization candidate (reserved)

Internal/draft implementation only. No scientific validation, release, deployment or new license is asserted. L0 / NOASSERTION; scientific and security review PENDING, rights review DEFERRED.

Use sibling visualization and web checkouts at their candidate PR heads. With Node 24.24.0 and npm 11.21.3 (the audited toolchain), from this directory:

    npm ci
    npm run typecheck
    npm test
    npm run build

Build generates static schema validators from byte-pinned handoff and upstream schemas, plus pinned snapshot bytes. Runtime has zero npm dependencies. The 16 source records / 96 nodes / 188 edges are structural metadata, not scientific results; the synthetic demo is a separate 21-node/22-edge lane. Query replay is local and deterministic; it does not contact a live API. No generated package, dependencies or production artifact is committed.
