// Backend for the agent's issue panel. The issue key comes from the Forge context of the
// issue being viewed, and every lookup is filtered by what the viewing user can open.

import Resolver from "@forge/resolver";
import { analystView } from "./analyst-view";
import { campaignFor, reportTriage } from "./insights";
import { forgeJira } from "./jira";
import { forgeInsights, userCanSee } from "./rovo";
import { effectiveConfig } from "./settings";
import { inScope } from "./writeback";

const resolver = new Resolver();

resolver.define("getAnalystView", async ({ context }) => {
  const key: unknown = context?.extension?.issue?.key;
  if (typeof key !== "string" || !key) return null;
  const triage = await reportTriage(forgeInsights, userCanSee, key);
  if (!triage.found) {
    const issue = await forgeJira.getIssue(key);
    return analystView(triage, null, { inScope: !!issue && inScope(issue, await effectiveConfig()) });
  }
  const campaign = triage.value.campaign ? await campaignFor(forgeInsights, userCanSee, key) : null;
  return analystView(triage, campaign, { inScope: true });
});

export const analystHandler = resolver.getDefinitions();
