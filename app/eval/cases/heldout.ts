// HELD-OUT SET 1: SPENT on 2026-12-12. Scored once (rules: 4/6 flagged, 0/6 false alarms,
// see eval/results/*-rules-held-out.md); the org-lookalike rule was then added after
// seeing its two misses, so these cases now count as development data. Use heldout2.ts.
//
// Originally frozen 2026-12-12, written before the rules were run on any eval case.
// Never tune against these. Score them only to report results; if a change is made after
// looking at a held-out failure, the set is spent and a new one must be written.
import { email, type EvalCase } from "../case.ts";

export const HELDOUT1_CASES: EvalCase[] = [
  // ------------------------------------------------------------------ phishing
  {
    id: "h-p-apple-id-locked",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Apple Support <support@appleid-verification-center.com>",
        "Subject: Your Apple ID has been locked",
        "",
        "Your Apple ID has been locked for security reasons. Verify your information within 24 hours or your account will be closed.",
        '<a href="https://appleid-verification-center.com/unlock">https://appleid.apple.com</a>',
      ]),
    },
  },
  {
    id: "h-p-hr-handbook-lookalike",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Human Resources <hr@acme-benefits-portal.com>",
        "Subject: Updated 2027 employee handbook - acknowledgement required",
        "",
        "All employees must acknowledge the updated handbook by end of day. Sign in with your Acme credentials to review and sign.",
        "Review handbook <https://acme-benefits-portal.com/handbook/sign>",
      ]),
    },
    note: "Uses the company name, not a known brand.",
  },
  {
    id: "h-p-wire-urgent",
    label: "phishing",
    category: "bec",
    input: {
      text: email([
        "From: Dana Whitfield <dana@acme-corp-exec.com>",
        "Subject: Urgent wire - confidential",
        "",
        "I need you to process a wire transfer of $48,500 to a new supplier today. This is time sensitive and confidential; don't discuss it with others until the deal closes. Reply with confirmation once sent.",
      ]),
    },
  },
  {
    id: "h-p-dhl-svg",
    label: "phishing",
    category: "attachment",
    input: {
      text: email([
        "From: DHL Express <noreply@dhl-shipment-notice.com>",
        "Subject: Shipment on hold - customs fee",
        "",
        "Your shipment is on hold pending a customs fee. Open the attached invoice to pay and release your package.",
        "Attachment: DHL_Invoice_7731.svg",
      ]),
    },
  },
  {
    id: "h-p-geek-squad-callback",
    label: "phishing",
    category: "callback",
    input: {
      text: email([
        "From: Geek Squad <geeksquad.renewal@outlook.com>",
        "Subject: Order confirmation #GS-55102",
        "",
        "Thank you for renewing Geek Squad Protection. You were charged $389.00 today. If you didn't make this purchase, call 1-866-555-0190 to cancel within 24 hours.",
      ]),
    },
  },
  {
    id: "h-p-shared-doc-shortener",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Kelly Park <kpark@umbrella-partners.com>",
        "Subject: Kelly Park has shared a document with you",
        "Authentication-Results: mx.acme.com; spf=softfail; dkim=none; dmarc=none",
        "",
        "Kelly Park shared \"Contract_Revision_v3\" with you. Open the document and sign in to your Microsoft account to view.",
        "Open <https://tinyurl.com/contract-rev3>",
      ]),
    },
  },

  // ------------------------------------------------------------------- benign
  {
    id: "h-b-microsoft-real-alert",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: Microsoft account team <account-security-noreply@accountprotection.microsoft.com>",
        "Subject: Microsoft account security info was added",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "The following security info was recently added to the Microsoft account ja***@acme.com. If you didn't add it, review your security info: https://account.live.com/proofs/Manage",
      ]),
    },
    note: "Real brand security alert with alarming wording.",
  },
  {
    id: "h-b-benefits-enrollment",
    label: "benign",
    category: "hr",
    input: {
      text: email([
        "From: Acme People Team <people@acme.com>",
        "Subject: Open enrollment closes Friday",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Open enrollment for 2027 benefits closes Friday. Review your elections in Workday: https://wd5.myworkday.com/acme/d/home.htmld",
      ]),
    },
  },
  {
    id: "h-b-slack-digest",
    label: "benign",
    category: "saas",
    input: {
      text: email([
        "From: Slack <feedback@slack.com>",
        "Subject: You have 3 unread messages in #eng-platform",
        "",
        "Catch up on #eng-platform: https://acme.slack.com/archives/C0123ABC",
      ]),
    },
  },
  {
    id: "h-b-bank-statement",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: Chase <no.reply.alerts@chase.com>",
        "Subject: Your statement is ready",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Your December statement for your account ending in 4421 is ready. Sign in at chase.com to view it.",
      ]),
    },
  },
  {
    id: "h-b-google-doc-share",
    label: "benign",
    category: "saas",
    input: {
      text: email([
        "From: Riley Chen (via Google Docs) <drive-shares-dm-noreply@google.com>",
        "Subject: Document shared with you: \"Q1 OKRs draft\"",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Riley Chen shared a document. Open: https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
      ]),
    },
  },
  {
    id: "h-b-conference-invoice",
    label: "benign",
    category: "vendor",
    input: {
      text: email([
        "From: DevWorld Registration <registration@devworldconf.com>",
        "Subject: Your registration receipt",
        "",
        "Thanks for registering for DevWorld 2027. Your payment of $699.00 was received. Receipt attached.",
        "Attachment: DevWorld_Receipt_10442.pdf",
      ]),
    },
  },
];
