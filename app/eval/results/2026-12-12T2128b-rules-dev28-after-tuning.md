# Eval: rules only, dev set, 2026-12-12T21:28:48.267Z

## Rules only, dev set (28 cases: 14 phishing, 14 benign)

| View | Recall | Precision | False-positive rate |
|---|---|---|---|
| Flagged (phishing or suspicious) | 100% (14/14) | 100% | 0% (0/14) |
| Phishing verdict only | 57% (8/14) | 100% | 0% (0/14) |

Sent to the model (grey zone): 20/28.

| Case | Label | Verdict | Score | Model? | Reasons |
|---|---|---|---|---|---|
| d-p-m365-password-expiry | phishing | phishing | 17 | no | sender-lookalike, display-name-spoof, auth-fail, risky-link, credential-request, urgency-language |
| d-p-docusign-lookalike | phishing | phishing | 9 | yes | sender-lookalike, display-name-spoof, risky-link |
| d-p-onedrive-share-ip | phishing | phishing | 8 | yes | link-text-mismatch, risky-link, brand-text-mismatch |
| d-p-payroll-direct-deposit | phishing | suspicious | 5 | yes | payment-pressure, free-mail-request |
| d-p-ceo-gift-cards | phishing | phishing | 8 | yes | payment-pressure, free-mail-request, brand-text-mismatch, urgency-language |
| d-p-html-remittance | phishing | phishing | 8 | yes | reply-to-mismatch, payment-pressure, risky-attachment |
| d-p-mfa-reset | phishing | suspicious | 6 | yes | display-name-spoof, credential-request, urgency-language |
| d-p-usps-delivery | phishing | phishing | 12 | no | sender-lookalike, sender-odd-domain, display-name-spoof, risky-link, urgency-language |
| d-p-norton-callback | phishing | suspicious | 4 | yes | urgency-language, callback-scam, contact-pressure |
| d-p-chase-lock | phishing | phishing | 15 | no | sender-lookalike, display-name-spoof, link-text-mismatch, risky-link, urgency-language |
| d-p-vendor-bank-change | phishing | suspicious | 4 | yes | reply-to-mismatch, payment-pressure |
| d-p-voicemail-html | phishing | suspicious | 5 | yes | sender-odd-domain, risky-attachment |
| d-p-crypto-giveaway | phishing | phishing | 9 | yes | sender-lookalike, display-name-spoof, crypto-giveaway |
| d-p-compromised-vendor-sharepoint | phishing | suspicious | 5 | yes | risky-link, brand-text-mismatch |
| d-b-it-maintenance | benign | safe | 0 | no | verified-internal |
| d-b-real-password-expiry | benign | safe | 0 | no | urgency-language, verified-internal |
| d-b-github-notification | benign | safe | 0 | yes |  |
| d-b-paypal-receipt | benign | safe | 0 | yes |  |
| d-b-docusign-real | benign | safe | 0 | yes |  |
| d-b-amazon-shipping | benign | safe | 0 | yes |  |
| d-b-vendor-invoice-pdf | benign | safe | 0 | no |  |
| d-b-marketing-shortlink | benign | safe | 1 | yes | odd-link |
| d-b-security-training | benign | safe | 0 | no | urgency-language, verified-internal |
| d-b-colleague-lunch | benign | safe | 0 | no | verified-internal |
| d-b-okta-reset-requested | benign | safe | 0 | yes |  |
| d-b-zoom-invite | benign | safe | 0 | yes |  |
| d-b-forwarded-scam-news | benign | safe | 1 | yes | payment-pressure, urgency-language, verified-internal |
| d-b-linkedin-message | benign | safe | 0 | yes |  |
