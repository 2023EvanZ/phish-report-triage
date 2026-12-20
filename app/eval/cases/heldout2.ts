// HELD-OUT SET 2, frozen 2026-12-12, written after the org-lookalike rule and before any
// rule was run on these cases. Never tune against these. Score only to report results; a
// change made after looking at a failure here spends the set (see heldout.ts).
import { email, type EvalCase } from "../case.ts";

export const HELDOUT2_CASES: EvalCase[] = [
  // ------------------------------------------------------------------ phishing
  {
    id: "h2-p-netflix-payment",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Netflix <billing@netflix-account-update.com>",
        "Subject: Your membership is on hold",
        "",
        "We couldn't process your last payment. Update your payment details within 48 hours to avoid losing access.",
        "[Update payment](https://netflix-account-update.com/billing)",
      ]),
    },
  },
  {
    id: "h2-p-it-mailbox-quota",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Mail Administrator <postmaster@mailbox-quota-alert.com>",
        "Subject: Mailbox storage exceeded",
        "",
        "Your mailbox has exceeded its storage limit and incoming mail is being held. Validate your account to restore delivery.",
        "Validate now <https://mailbox-quota-alert.com/validate>",
      ]),
    },
    note: "No brand, no org name; relies on display name role, credential/quota language.",
  },
  {
    id: "h2-p-acme-sso-lookalike",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Acme SSO <sso@acme-identity.com>",
        "Subject: Session expired - re-authenticate",
        "",
        "Your single sign-on session expired. Re-enter your password to continue accessing company apps.",
        "Sign in: https://acme-identity.com/sso/login",
      ]),
    },
  },
  {
    id: "h2-p-tax-form-iso",
    label: "phishing",
    category: "attachment",
    input: {
      text: email([
        "From: Payroll Department <payroll@w2-forms-portal.net>",
        "Subject: Your 2026 W-2 is ready",
        "",
        "Your W-2 tax form is ready. Open the attached file to view it.",
        "Attachment: W2_2026_Employee.iso",
      ]),
    },
  },
  {
    id: "h2-p-venmo-refund-callback",
    label: "phishing",
    category: "callback",
    input: {
      text: email([
        "From: Venmo Support <venmo.support.team@yahoo.com>",
        "Subject: Payment of $750.00 sent",
        "",
        "You sent $750.00 to Mark J. If you did not make this payment, call 1-877-555-0112 immediately to cancel it.",
      ]),
    },
  },
  {
    id: "h2-p-supplier-thread-reply-to",
    label: "phishing",
    category: "bec",
    input: {
      text: email([
        "From: Accounts <accounts@soylent-foods.com>",
        "Reply-To: accounts@soylent-food.com",
        "Subject: RE: PO 7781 payment",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Following up on PO 7781. Our bank details have changed, please update the remittance information before sending payment. Invoice is past due.",
      ]),
    },
    note: "Reply-To is a one-letter lookalike of the sender; authentication passes.",
  },

  // ------------------------------------------------------------------- benign
  {
    id: "h2-b-acme-all-hands",
    label: "benign",
    category: "internal",
    input: {
      text: email([
        "From: Acme Comms <comms@acme.com>",
        "Subject: All-hands Thursday 10am",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Join us Thursday at 10am. Stream: https://acme.zoom.us/j/99887766554 Agenda: https://intranet.acme.com/allhands",
      ]),
    },
  },
  {
    id: "h2-b-fedex-real",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: FedEx <TrackingUpdates@fedex.com>",
        "Subject: Your shipment is out for delivery",
        "",
        "Your package is scheduled for delivery today by 8pm. Track: https://www.fedex.com/fedextrack/?trknbr=771234567890",
      ]),
    },
  },
  {
    id: "h2-b-jira-notification",
    label: "benign",
    category: "saas",
    input: {
      text: email([
        "From: Jira <jira@acme.atlassian.net>",
        "Subject: [JIRA] (OPS-221) Rotate staging certificates",
        "",
        "Sam Ortiz assigned OPS-221 to you. View issue: https://acme.atlassian.net/browse/OPS-221",
      ]),
    },
  },
  {
    id: "h2-b-recruiter-gmail",
    label: "benign",
    category: "personal",
    input: {
      text: email([
        "From: Morgan Hale <morgan.hale.recruits@gmail.com>",
        "Subject: Senior engineer role",
        "",
        "Hi, I came across your profile and wanted to share a senior engineer opening. Happy to chat if you're interested: https://www.linkedin.com/in/morganhale",
      ]),
    },
    note: "Free-mail sender, but asks for nothing sensitive.",
  },
  {
    id: "h2-b-expense-reminder",
    label: "benign",
    category: "internal",
    input: {
      text: email([
        "From: Acme Finance <finance@acme.com>",
        "Subject: Submit December expenses by Jan 5",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Please submit December expense reports by January 5. Late reports will be paid next cycle. Expensify: https://www.expensify.com",
      ]),
    },
  },
  {
    id: "h2-b-apple-receipt",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: Apple <no_reply@email.apple.com>",
        "Subject: Your receipt from Apple",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Receipt for iCloud+ 200 GB, $2.99. Manage subscriptions: https://apps.apple.com/account/subscriptions",
      ]),
    },
  },
];
