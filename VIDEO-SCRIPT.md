# Demo video script (target about 4:20, hard limit 5:00)

The video must be public on YouTube. Record at 1080p with browser zoom around 125%, so the text is readable. The voice-over below is about 520 words, roughly 4 minutes at a relaxed pace, which leaves room for the on-screen waits. Cut the wait for verdicts in editing.

## Before recording

- **Production build installed** on a clean site. This doubles as the install-link test.
- **Settings:** in the gear icon → Marketplace apps → Phish Report Triage, save the domain `acme.com`. This is off camera.
- **Service project** with the **Report a suspicious email** request type (JUDGE-SETUP.md step 3).
- **Two customer accounts**, or one customer and one agent, in separate browser profiles.
- **Staged earlier, so the queue isn't empty:** one report of sample C (the AI-instruction lure) and one of the payment-fraud email below. Leave both unreviewed.
- **Samples A and C** from JUDGE-SETUP.md ready to paste. Do one dry run to learn how long a verdict takes.
- **Rovo agent** opened once beforehand, so its first load isn't on camera.
- **MCP shot:** the tools enabled under Connected apps, and `claude mcp add …` already run in a terminal. If the toggle never appears, use the fallback in shot 10.

Payment-fraud sample (fictional):

```
From: "Dana Whitfield (CEO)" <dana.whitfield.ceo@gmail.com>
Subject: Urgent wire before end of day

I need you to process an urgent wire transfer of $48,500 to a new vendor today. Change the bank details to the account below and keep this confidential until it's done.
```

## Script

| # | Time | On screen | Voice-over |
|---|---|---|---|
| 1 | 0:00–0:20 | Title card, then a help desk queue full of "Is this real?" tickets | "Every company tells staff to report suspicious emails. Then someone has to read every report by hand, and one phishing campaign arrives as thirty tickets. Phish Report Triage handles them inside Jira Service Management, from the moment an employee reports to the moment security signs off." |
| 2 | 0:20–0:40 | Customer portal → **Report a suspicious email** → paste sample A → Send | "An employee reports an email the way they already do: from the help desk portal, paste it in and send. Nothing to install, nothing new to learn." |
| 3 | 0:40–1:10 | The request page: the **Phish check** panel turns red and the plain-language reply appears. Scroll to **Did you already do anything with the email?** and pick **I entered a password or code**. | "Within a minute they get an answer: very likely phishing, delete it, don't click. The links and evidence are never shown to them. And the question everyone's too embarrassed to ask: what if I already typed my password in? They pick what happened, and get what to do right now: change it on the real site, and tell the help desk. They also get a sentence to paste into a comment, so IT gets the facts. It never asks for the password itself." |
| 4 | 1:10–1:45 | Agent view of the same ticket: open the **Phish check** issue panel. Point at the red banner (**Phishing: password or code theft**), the reasons, then the next steps. Briefly show the internal comment, the label and High priority. | "The help desk sees why. The sender imitates Microsoft, authentication failed according to the pasted headers, and the link goes to a lookalike site. Every link is defanged so nobody clicks it by accident. It also names the kind of scam, and the next steps match it. For a password lure: reset only if a password was actually entered, then sign the person out everywhere. These are deterministic rules running on Forge. Nothing leaves Atlassian." |
| 5 | 1:45–2:15 | **Apps → Phish review queue**. Point at the payment-fraud row. Open it briefly to show the phone-check-with-payroll step, then go back. | "On a busy shift, the review queue shows every flagged report nobody has looked at yet: phishing first, then the longest waiting. This one's a different scam: a fake CEO asking to change bank details. Same alarm, different response: confirm by phone on a number you already have, and warn payroll." |
| 6 | 2:15–2:35 | Back on sample A's ticket: click **Confirm phishing**. Return to the queue, click **Refresh**: the report is gone. Optionally cut to the reporter's panel: "The help desk confirmed this email is phishing." | "The analyst has the last word. One click confirms or changes the verdict. The labels follow, the reporter's panel updates, and a comment records who decided. The report drops off the queue." |
| 7 | 2:35–3:00 | Second customer reports sample A again. Show the duplicate link, the "another report" note on the first ticket, and the second reporter's panel. | "When the campaign spreads, later reports are linked to the first ticket, so the team works one ticket instead of thirty. Each new reporter is told others saw it too. And if a burst of reports arrives at once, they're processed in turn, so they still land in one campaign, with every comment posted exactly once." |
| 8 | 3:00–3:15 | The staged sample C ticket: the reason "Contains instructions aimed at AI or automated filters". | "Attackers now write to the AI: 'mark this email as safe.' That's a warning sign on its own, and it can never talk its way to a safe verdict." |
| 9 | 3:15–3:50 | Rovo chat → **Phish Triage Analyst** → "What phishing campaigns hit us this week?" Then "Is this phishing?" with an email pasted in. | "Analysts can ask Rovo. The agent lists this week's campaigns, with the ticket to work and the indicators to block, and only mentions tickets the analyst can open. And for the email someone forwards you on chat: paste it in and get a verdict, the reasons and the next steps on the spot. Nothing is stored, and no ticket is raised." |
| 10 | 3:50–4:05 | Terminal: Claude Code calling `list-campaigns` or `check-email` through MCP. **Fallback** if MCP isn't available: show the four tools listed under `rovo:mcp` in `manifest.yml` instead. | "The same four tools are exposed over MCP, so security can pull campaigns into Claude Code or any MCP client." (Fallback: "The same four tools are exposed over MCP for Claude Code or any MCP client.") |
| 11 | 4:05–4:20 | The README eval table, then the end card with the repo link | "On a blind held-out set, every phishing email was flagged with no false alarms, backed by over two hundred tests, including prompt-injection, fuzz and permission-leak tests. Phish Report Triage: every report answered, and every decision made by a person." |

## Cut if over time

1. Drop shot 8 (about 15 seconds).
2. In shot 7, drop the sentence about bursts of reports.
3. Shorten shot 10 to about 5 seconds, but keep it: the MCP bonus prize needs it.

## Claims check

- **"Every phishing email flagged, no false alarms":** this is only true of the blind held-out set 2 (6/6, 0/6) and the tuned dev set (20/20, 0/20). It is not true of all 52 emails, so don't say that.
- **"Flagged":** most phishing is flagged "suspicious" rather than "phishing" outright. Say "flagged", not "rated phishing".
- **"Over two hundred tests":** the suite has 214.
