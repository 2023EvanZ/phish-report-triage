// What may leave the rules engine for a model. Keeps the phishing evidence (domains, path
// shape, display names, which signals fired) and removes what identifies people: the
// local part of addresses, emails and long numbers in text, greeting names, URL query
// strings and per-recipient tokens. Best effort, same known gaps as Phish Guard (names
// outside greetings, street addresses).

import type { ReportFeatures } from "./features";
import type { Mailbox } from "./report";
import { redactText, redactUrl } from "./vendor/redact";

export { redactText, redactUrl };

function redactMailbox(m: Mailbox | null): Mailbox | null {
  if (!m) return null;
  return { address: `[user]@${m.domain}`, displayName: redactText(m.displayName), domain: m.domain };
}

/** Returns a copy safe to send to a model. The input is not modified. */
export function redactReport(features: ReportFeatures): ReportFeatures {
  const copy = structuredClone(features);
  copy.from = redactMailbox(copy.from);
  copy.replyTo = redactMailbox(copy.replyTo);
  copy.subject = redactText(copy.subject);
  copy.textSnippet = redactText(copy.textSnippet);
  copy.text.urgencyHits = copy.text.urgencyHits.map(redactText);
  copy.links = copy.links.map((l) => ({ ...l, href: redactUrl(l.href), text: redactText(l.text) }));
  copy.attachments = copy.attachments.map(redactText);
  copy.riskyAttachments = copy.riskyAttachments.map(redactText);
  return copy;
}
