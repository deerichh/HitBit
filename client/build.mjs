// Client bundle for the space.
//
// Bundling is owned by the SDK so every space produces an identical
// production-mode React bundle. See @hatch/space-sdk/build for the
// canonical Bun.build() configuration (entrypoint, outdir, NODE_ENV
// define, asset naming, tailwind plugin).
//
// Audit #27 note (2026-12-16): the client is code-split at the
// source level — every heavy tab/settings surface is a React.lazy
// seam (see App.tsx and BitApp.tsx), and BIT Analytics was
// extracted to its own module (BitAnalytics.tsx). A split build
// was measured during that work (entry + on-demand chunks instead
// of the single ~3.7 MB bundle), but it cannot ship on this
// platform version: the CVM packaging stage requires exactly one
// JS bundle in client/dist ("expected exactly one JS bundle…
// found 32") and inlines that bundle into its single-file page.
// So this build stays canonical (no `splitting`): Bun inlines the
// lazy modules into the one bundle but keeps them behind the
// dynamic-import seams, so a heavy surface's module code is only
// evaluated when the surface is first opened, and the seams will
// emit real chunks unchanged if the platform packaging ever
// accepts a multi-file dist.

import { buildClient } from "@hatch/space-sdk/build";

await buildClient();
