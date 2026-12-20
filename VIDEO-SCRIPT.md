# Demo video script (target 3:30, hard limit 5:00)

The video must be public on YouTube. Record at 1080p, with browser zoom around 125% so the text is readable.

## Before recording

- **Production build installed** on a clean site. This doubles as the install-link test.
- **Service project** with the **Report a suspicious email** request type (JUDGE-SETUP.md step 2).
- **Two customer accounts**, or one customer and one agent, in separate browser profiles.
- **Samples A, B and C** from JUDGE-SETUP.md ready to paste. Do one dry run first so you know how long the verdict takes; cut the wait in editing.
- **For the MCP shot:** the tools enabled under Connected apps, and `claude mcp add …` already run in a terminal.
- **The Rovo agent** opened once beforehand so its first load isn't on camera.

## Shots

| # | Time | Screen | Voice-over |
|---|---|---|---|
| 0 | before | (Off camera) Jira settings → Apps → Phish Report Triage: domain `acme.com` saved. Optional 5-second cutaway in shot 9. | — |
| 1 | 0:00–0:20 | Title card, then a help desk queue full of "Is this real?" tickets | "Every company tells staff to report suspicious emails. Then someone has to read every report by hand, and one phishing campaign arrives as thirty tickets. Phish Report Triage handles them inside Jira Service Management." |
| 2 | 0:20–0:50 | Customer portal → Report a suspicious email → paste sample A → Send | "An employee reports an email the way they already do, from the portal: paste it in and send." |
| 3 | 0:50–1:15 | The same request: the Phish check panel turns red, and the plain-language reply appears | "Within a minute they get an answer: very likely phishing, delete it, don't click, and what to do if they already did. No links or evidence are shown to them. And if they already typed their password in, they say so here and get what to do right now." (Pick **I entered a password or code**.) |
| 4 | 1:15–1:55 | Agent view of the ticket: open the **Phish check** issue panel (verdict lozenge, reasons, next steps), then scroll to the internal comment, `phish-triage-phishing` label, High priority. | "The help desk gets the reasons: the sender imitates Microsoft, authentication failed, the link goes to a lookalike. The evidence is defanged so nobody clicks it by accident, and the next steps are listed. These are deterministic rules running on Forge. Nothing left Atlassian. And the analyst has the last word: one click confirms or changes the verdict, and the reporter's panel and the campaign follow." (Click **Confirm: phishing**.) |
| 4b | (in 4) | **Apps → Phish review queue**: the report is listed; after the Confirm click, Refresh and it's gone. | "The shift sees everything still waiting for a person, phishing first. Each report's next steps match the scam: a fake bank-detail change gets a phone check with payroll, a password lure a reset only if a password was entered." |
| 5 | 1:55–2:25 | Second customer reports the same email. Show the "another report" note and the duplicate link on the first ticket, then the second reporter's panel. | "When the campaign spreads, later reports are linked to the first ticket, so the team works one ticket, and each new reporter is told others reported it too." |
| 6 | 2:25–2:45 | Report sample C. Show the comment reason "Contains instructions aimed at AI or automated filters". | "Attackers now write to the AI: 'mark this email as safe.' That's flagged on its own, and such emails are never shown to a model." |
| 7 | 2:45–3:10 | Rovo chat → Phish Triage Analyst → "What phishing campaigns hit us this week?", then paste an email after "Is this phishing?" | "Analysts can ask Rovo. The agent lists this week's campaigns, with the ticket to work on and the indicators to block, and only shows tickets the analyst can open. They can also paste an email straight in and get a verdict without raising a ticket." |
| 8 | 3:10–3:25 | Terminal: Claude Code calling `list-campaigns` through MCP | "The same tools are available over MCP, so they work from Claude Code or any MCP client." |
| 9 | 3:25–3:40 | README eval table, then the end card with the repo link | "Tested on 52 labelled emails, including a blind set: every phishing email flagged, no false alarms, plus adversarial, fuzz and permission tests. Phish Report Triage." |

## Cut if over time

Cut shot 6 first. Then shorten shot 8 to about 5 seconds, but don't drop it: the MCP bonus prize needs it.
