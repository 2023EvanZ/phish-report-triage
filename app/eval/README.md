# Evaluation

52 labeled, fictional reported emails, 26 phishing and 26 benign:

- `cases/dev.ts`: 28 development cases. The rules may be tuned against these.
- `cases/heldout.ts`: held-out set 1 (12 cases), **spent**. Scored once, then a rule was added after seeing its misses, so it now counts as development data.
- `cases/heldout2.ts`: held-out set 2 (12 cases), written before any rule ran on it. Report-only.

Categories: credential harvesting, business email compromise (gift cards, payroll and vendor bank changes, wire fraud), malicious attachments (HTML, SVG, ISO), delivery scams, callback scams, a crypto scam. Benign cases are deliberately hard: real internal IT notices about password expiry, security training that quotes phishing phrases, real brand security alerts, a colleague forwarding an article about gift-card scams, a recruiter writing from Gmail.

```bash
npx tsx eval/run.ts              # dev set (dev + spent held-out 1)
npx tsx eval/run.ts --heldout    # held-out set 2
npx tsx eval/run.ts --write      # also save a report to results/
```

"Flagged" means phishing or suspicious (a security analyst looks at it). "Phishing" means the app would act on its own.

## Results: rules only (2026-12-12)

| Set | Flagged recall | False alarms | "Phishing" recall | Sent to the model |
|---|---|---|---|---|
| Dev, before tuning (28) | 11/14 (79%) | 0/14 | 6/14 | 21/28 |
| Held-out 1, first and only blind run (12) | 4/6 (67%) | 0/6 | 2/6 | 9/12 |
| Dev after tuning (40, includes spent held-out 1) | 20/20 (100%) | 0/20 | 11/20 | 29/40 |
| **Held-out 2, blind (12)** | **6/6 (100%)** | **0/6** | 1/6 | 11/12 |

Tuning added, each for a general reason rather than a single case:

- **Free-mail request:** asking for money, bank changes or credentials from a personal mailbox.
- **Callback script from a free mailbox:** covers brands the list doesn't know, like Norton and Geek Squad.
- **Risky attachments:** HTML, SVG and ISO files alone now count as suspicious.
- **Scam-prone sender domain endings.**
- **Lookalikes of the company's own domain**, such as `acme-helpdesk.net`. These were held-out 1's two misses, which is why that set is spent.

## How to read this

- **Rules flag; a person or the model decides.** The rules are tuned to flag widely and claim "phishing" only on overwhelming evidence. Most phishing lands in "suspicious", for an analyst, or the model when it is switched on, to confirm. So the "phishing" recall here isn't the product's final number. The model path is built but switched off in this build, so there are no model or hybrid rows yet.
- **Small and synthetic.** 52 cases, all written by the same person who wrote the rules, so these numbers are optimistic. Real reports are messier: screenshots, forwarded threads with no headers, partial pastes. Growing it from real, anonymised reports is the next step.
- **No headers, fewer signals.** Many reporters paste only the body. Cases without `Authentication-Results` lose those signals on purpose.
