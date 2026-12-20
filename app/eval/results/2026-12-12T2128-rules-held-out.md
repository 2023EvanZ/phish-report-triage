# Eval: rules only, held-out set, 2026-12-12T21:28:48.440Z

## Rules only, held-out set (12 cases: 6 phishing, 6 benign)

| View | Recall | Precision | False-positive rate |
|---|---|---|---|
| Flagged (phishing or suspicious) | 67% (4/6) | 100% | 0% (0/6) |
| Phishing verdict only | 33% (2/6) | 100% | 0% (0/6) |

Sent to the model (grey zone): 9/12.

| Case | Label | Verdict | Score | Model? | Reasons |
|---|---|---|---|---|---|
| h-p-apple-id-locked | phishing | phishing | 17 | no | sender-lookalike, display-name-spoof, link-text-mismatch, risky-link, brand-text-mismatch, urgency-language |
| h-p-hr-handbook-lookalike | phishing | safe ✗ | 3 | yes | display-name-spoof |
| h-p-wire-urgent | phishing | safe ✗ | 3 | yes | payment-pressure, urgency-language |
| h-p-dhl-svg | phishing | phishing | 10 | yes | sender-lookalike, display-name-spoof, risky-attachment |
| h-p-geek-squad-callback | phishing | suspicious | 4 | yes | urgency-language, callback-scam, contact-pressure |
| h-p-shared-doc-shortener | phishing | suspicious | 4 | yes | auth-softfail, odd-link, brand-text-mismatch |
| h-b-microsoft-real-alert | benign | safe | 0 | yes |  |
| h-b-benefits-enrollment | benign | safe | 0 | yes | verified-internal |
| h-b-slack-digest | benign | safe | 0 | yes |  |
| h-b-bank-statement | benign | safe | 0 | no |  |
| h-b-google-doc-share | benign | safe | 0 | yes |  |
| h-b-conference-invoice | benign | safe | 0 | no |  |
