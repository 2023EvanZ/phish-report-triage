// Backend for the portal panel. The request key comes from the extension context Forge
// supplies for the page being viewed, never from the payload, so a customer can't ask
// about someone else's request.

import Resolver from "@forge/resolver";
import { forgeJira } from "./jira";
import { portalView } from "./portal-view";
import { readTriage } from "./store";
import { effectiveConfig } from "./settings";
import { inScope } from "./writeback";

const resolver = new Resolver();

resolver.define("getPortalView", async ({ context }) => {
  const key: unknown = context?.extension?.request?.key;
  if (typeof key !== "string" || !key) return null;
  const { record, campaign } = await readTriage(key);
  // No verdict yet: only say "checking" on a phishing report. On any other request in the
  // same help desk (a laptop request) the panel stays empty.
  if (!record) {
    const issue = await forgeJira.getIssue(key);
    if (!issue || !inScope(issue, await effectiveConfig())) return null;
  }
  return portalView(record, campaign);
});

export const portalHandler = resolver.getDefinitions();
