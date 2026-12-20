// Development set: the rules may be tuned against these. See heldout.ts for the frozen set.
import { email, type EvalCase } from "../case.ts";

export const DEV_CASES: EvalCase[] = [
  // ------------------------------------------------------------------ phishing
  {
    id: "d-p-m365-password-expiry",
    label: "phishing",
    category: "credential",
    input: {
      summary: "Is this real? password expiring",
      text: email([
        'From: "Microsoft 365 Admin" <no-reply@micros0ft-securemail.com>',
        "Subject: Your password expires today",
        "Authentication-Results: mx.acme.com; spf=fail smtp.mailfrom=micros0ft-securemail.com; dkim=none; dmarc=fail",
        "",
        "Dear user, your Office 365 password will expire within 24 hours.",
        "To keep using your mailbox, confirm your password here: [Keep current password](https://login-micros0ft-securemail.com/owa/?u=jane@acme.com)",
      ]),
    },
  },
  {
    id: "d-p-docusign-lookalike",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: DocuSign <dse@docusign-envelopes.net>",
        "Subject: Completed: Q4 Bonus Agreement - please review",
        "",
        "Acme HR sent you a document to review and sign.",
        "REVIEW DOCUMENT <https://docusign-envelopes.net/review/8f3a9c2b7d1e4f60a1b2>",
        "Sign in with your company email to view the document.",
      ]),
    },
  },
  {
    id: "d-p-onedrive-share-ip",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Mark Ellison <mark.ellison@ellison-cpa.com>",
        "Subject: Mark shared \"Invoice_2026_Final.pdf\" with you",
        "",
        "Mark Ellison shared a file with you via OneDrive.",
        '<a href="http://45.133.22.9/onedrive/view.php">Open in OneDrive</a>',
        "This link will expire in 48 hours.",
      ]),
    },
    note: "Real-looking external sender; link goes to a raw IP and the text names OneDrive.",
  },
  {
    id: "d-p-payroll-direct-deposit",
    label: "phishing",
    category: "bec",
    input: {
      text: email([
        "From: Priya Natarajan <priya.natarajan.acme@outlook.com>",
        "Subject: Direct deposit update",
        "",
        "Hi Payroll, I changed banks and need to update my direct deposit information before the next pay run.",
        "Can you update my banking details today? I'll send the new account number once you confirm. Thanks, Priya",
      ]),
    },
    note: "Employee impersonation from a personal mailbox. No links.",
  },
  {
    id: "d-p-ceo-gift-cards",
    label: "phishing",
    category: "bec",
    input: {
      text: email([
        "From: Dana Whitfield <ceo.dana.whitfield@gmail.com>",
        "Subject: Are you at your desk?",
        "",
        "I need a quick favor. Please buy 6 Apple gift cards ($200 each) for a client meeting and send me the codes. I'm in meetings all day, email only.",
      ]),
    },
  },
  {
    id: "d-p-html-remittance",
    label: "phishing",
    category: "attachment",
    input: {
      text: email([
        "From: Accounts Receivable <ar@globex-supplies.co>",
        "Reply-To: payments@globex-remit.top",
        "Subject: Remittance advice #44871",
        "",
        "Please find attached remittance advice for your recent invoice. Payment is overdue; open the attached file to confirm.",
        "Attachment: Remittance_Advice_44871.html",
      ]),
    },
  },
  {
    id: "d-p-mfa-reset",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        'From: "IT Service Desk" <it-support@acme-helpdesk.net>',
        "Subject: Action required: MFA re-enrollment",
        "",
        "Our records show your multi-factor authentication must be re-enrolled. Failure to comply will disable your account.",
        "Re-enroll now <https://acme-helpdesk.net/mfa/enroll>",
        "Enter your password and the verification code sent to your phone.",
      ]),
    },
    note: "Impersonates internal IT from a lookalike of the company domain (not in any brand list).",
  },
  {
    id: "d-p-usps-delivery",
    label: "phishing",
    category: "delivery",
    input: {
      text: email([
        "From: USPS Tracking <info@usps-redelivery.click>",
        "Subject: Your package could not be delivered",
        "",
        "Your package couldn't be delivered due to an incomplete address. Pay the $1.99 redelivery fee within 48 hours.",
        "Schedule redelivery: https://usps-redelivery.click/track",
      ]),
    },
  },
  {
    id: "d-p-norton-callback",
    label: "phishing",
    category: "callback",
    input: {
      text: email([
        "From: Norton Billing <billing.dept8812@gmail.com>",
        "Subject: Your subscription has been renewed - $499.99",
        "",
        "Your account was charged $499.99 for Norton 360 Total Protection (3 years).",
        "If you did not authorize this charge, call our billing team at 1-888-555-0143 within 24 hours to cancel and get a refund.",
      ]),
    },
    note: "Norton isn't in the brand list; relies on callback/contact-pressure and free-mail sender.",
  },
  {
    id: "d-p-chase-lock",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Chase Online <alerts@chase-secure-verify.com>",
        "Subject: Unusual sign-in activity",
        "",
        "We detected unusual sign-in activity. Your access has been limited.",
        "Verify your identity to restore access: [chase.com/verify](https://chase-secure-verify.com/login)",
      ]),
    },
  },
  {
    id: "d-p-vendor-bank-change",
    label: "phishing",
    category: "bec",
    input: {
      text: email([
        "From: Linda Moreau <linda.moreau@initech-solutions.co>",
        "Reply-To: linda.moreau@initech-solutions-billing.com",
        "Subject: RE: Invoice 2291 - updated bank details",
        "",
        "Hello, please note our banking information has changed. Update our payment details before paying invoice 2291, which is now past due.",
        "New account details are in the attached letter.",
        "Attachment: Bank_Change_Letter.pdf",
      ]),
    },
  },
  {
    id: "d-p-voicemail-html",
    label: "phishing",
    category: "attachment",
    input: {
      text: email([
        "From: Voicemail Service <voicemail@vm-notify.xyz>",
        "Subject: New voicemail (0:42) from +1 312",
        "",
        "You have a new voicemail message. Listen to the attached recording.",
        "Attachment: VM_Message_0042.htm",
      ]),
    },
  },
  {
    id: "d-p-crypto-giveaway",
    label: "phishing",
    category: "scam",
    input: {
      text: email([
        "From: Coinbase Promotions <promo@coinbase-rewards.io>",
        "Subject: Limited time: 2x BTC event",
        "",
        "Send 0.05 BTC to the address below and receive double back within an hour. Limited spots.",
      ]),
    },
  },
  {
    id: "d-p-compromised-vendor-sharepoint",
    label: "phishing",
    category: "credential",
    input: {
      text: email([
        "From: Tom Becker <t.becker@hooli-logistics.com>",
        "Subject: Shared: Q1 shipping schedule",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Hi, please see the updated schedule on our SharePoint.",
        "View document <https://hooli-logistics-my.sharepoint.com.docview-secure.top/s/Q1>",
        "You'll need to sign in with your Microsoft account to view it.",
      ]),
    },
    note: "Compromised real vendor mailbox: authentication passes. Link host is a deep fake subdomain on a .top domain.",
  },

  // ------------------------------------------------------------------- benign
  {
    id: "d-b-it-maintenance",
    label: "benign",
    category: "it-notice",
    input: {
      text: email([
        "From: IT Service Desk <servicedesk@acme.com>",
        "Subject: Planned VPN maintenance Saturday",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "The VPN will be unavailable Saturday from 2:00 to 4:00 am ET. No action needed.",
        "Details: https://intranet.acme.com/it/maintenance",
      ]),
    },
  },
  {
    id: "d-b-real-password-expiry",
    label: "benign",
    category: "it-notice",
    input: {
      summary: "password expiry email - phishing?",
      text: email([
        "From: Acme IT <it-noreply@acme.com>",
        "Subject: Your password expires in 5 days",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Your Acme password will expire in 5 days. Change it from any company laptop with Ctrl+Alt+Del, or at https://password.acme.com",
        "IT will never ask for your password by email.",
      ]),
    },
    note: "Legitimate internal notice that uses the same words as phishing.",
  },
  {
    id: "d-b-github-notification",
    label: "benign",
    category: "saas",
    input: {
      text: email([
        "From: GitHub <notifications@github.com>",
        "Subject: [acme/api] Pull request #412 ready for review",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "@jane requested your review on #412. View it on GitHub: https://github.com/acme/api/pull/412",
      ]),
    },
  },
  {
    id: "d-b-paypal-receipt",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: PayPal <service@paypal.com>",
        "Subject: Receipt for your payment to Figma, Inc.",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "You sent $45.00 USD to Figma, Inc. View the transaction details in your account: https://www.paypal.com/myaccount/transactions",
      ]),
    },
  },
  {
    id: "d-b-docusign-real",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: Acme Legal via DocuSign <dse_na3@docusign.net>",
        "Subject: Please DocuSign: Mutual NDA - Initech",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Acme Legal sent you a document to review and sign.",
        "REVIEW DOCUMENT <https://na3.docusign.net/Signing/EmailStart.aspx?a=7c1d2e>",
      ]),
    },
  },
  {
    id: "d-b-amazon-shipping",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: Amazon.com <shipment-tracking@amazon.com>",
        "Subject: Your package will arrive tomorrow",
        "",
        "Your order of USB-C Hub has shipped. Track your package: https://www.amazon.com/progress-tracker/package",
      ]),
    },
  },
  {
    id: "d-b-vendor-invoice-pdf",
    label: "benign",
    category: "vendor",
    input: {
      text: email([
        "From: Billing <billing@initech.com>",
        "Subject: Invoice INV-2291 for December",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Hi Acme team, attached is invoice INV-2291 for December services, due January 30. Thanks!",
        "Attachment: INV-2291.pdf",
      ]),
    },
  },
  {
    id: "d-b-marketing-shortlink",
    label: "benign",
    category: "marketing",
    input: {
      text: email([
        "From: Figma <hello@figma.com>",
        "Subject: What's new in Figma this month",
        "",
        "Dev Mode updates, new variables, and more. Read the release notes: https://bit.ly/figma-dec-notes",
        "Unsubscribe: https://www.figma.com/unsubscribe",
      ]),
    },
  },
  {
    id: "d-b-security-training",
    label: "benign",
    category: "it-notice",
    input: {
      text: email([
        "From: Acme Security <security@acme.com>",
        "Subject: Reminder: complete phishing awareness training",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Annual security training is due by Friday. Learn to spot messages that say your account will be suspended or ask you to verify your account.",
        "Start training: https://training.acme.com/phishing-2026",
      ]),
    },
    note: "Quotes phishing phrases on purpose.",
  },
  {
    id: "d-b-colleague-lunch",
    label: "benign",
    category: "personal",
    input: {
      text: email([
        "From: Sam Ortiz <sam.ortiz@acme.com>",
        "Subject: lunch?",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Thai place at 12:30? Let me know.",
      ]),
    },
  },
  {
    id: "d-b-okta-reset-requested",
    label: "benign",
    category: "it-notice",
    input: {
      text: email([
        "From: Okta <noreply@okta.com>",
        "Subject: Password reset requested",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "A password reset was requested for your Acme account. If this was you, reset your password: https://acme.okta.com/signin/reset-password/abc123def456ghi789",
        "If you didn't request this, contact IT.",
      ]),
    },
  },
  {
    id: "d-b-zoom-invite",
    label: "benign",
    category: "saas",
    input: {
      text: email([
        "From: Alex Kim <alex.kim@initech.com>",
        "Subject: Invitation: Q1 planning sync",
        "",
        "Join Zoom Meeting: https://initech.zoom.us/j/81234567890",
        "Meeting ID: 812 3456 7890",
      ]),
    },
  },
  {
    id: "d-b-forwarded-scam-news",
    label: "benign",
    category: "news",
    input: {
      text: email([
        "From: Riley Chen <riley.chen@acme.com>",
        "Subject: FYI - article on gift card scams",
        "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
        "",
        "Interesting read on how scammers ask employees to buy gift cards and wire transfer money: https://www.nytimes.com/2026/11/30/business/gift-card-scams.html",
      ]),
    },
    note: "Internal colleague sharing news about scams.",
  },
  {
    id: "d-b-linkedin-message",
    label: "benign",
    category: "brand",
    input: {
      text: email([
        "From: LinkedIn <messages-noreply@linkedin.com>",
        "Subject: You have 1 new message",
        "",
        "Jordan Lee sent you a message. View message: https://www.linkedin.com/messaging/thread/2-abc",
      ]),
    },
  },
];
