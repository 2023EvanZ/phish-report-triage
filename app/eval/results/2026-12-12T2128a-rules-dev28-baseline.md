# Eval: rules only, dev set (28 cases), baseline before tuning, 2026-12-12

Restored from the console output of the first run: the saved file was overwritten by the
post-tuning run in the same minute (the runner now stamps seconds).

| View | Recall | Precision | False-positive rate |
|---|---|---|---|
| Flagged (phishing or suspicious) | 79% (11/14) | 100% | 0% (0/14) |
| Phishing verdict only | 43% (6/14) | 100% | 0% (0/14) |

Sent to the model (grey zone): 21/28.

Misses: d-p-payroll-direct-deposit (score 2), d-p-norton-callback (1), d-p-voicemail-html (3).
