# Privacy policy: Phish Report Triage for Jira Service Management

Last updated: December 20, 2026

Phish Report Triage is a Forge app that runs entirely on Atlassian's infrastructure ("Runs on Atlassian"). It has no servers of its own and declares no outbound network access (egress), so the data it handles never leaves Atlassian.

## What the app reads

- **Requests** whose request type is named like a phishing report (for example "Report a suspicious email"), or requests in projects an administrator configured: the summary and description, which hold the email the reporter pasted.
- **For Rovo and MCP answers:** whether the person asking can open a given ticket. The app checks this as that person, through Jira's own permissions.
- **For analyst reviews:** whether the person clicking can edit the ticket, checked the same way.
- **For "check this email" in Rovo or MCP:** the email the analyst pastes into the chat. It is checked in memory and not stored.

## What the app stores

Data is kept in Forge storage on your site, for up to 30 days:
- **One triage record per report:** the issue key, verdict, score, reason codes, whether a model was used, timestamps, and, if an agent reviewed it, the automatic verdict and when it was reviewed. Who reviewed it is recorded only in the Jira comment, not in app storage.
- **Campaign records:** the issue keys of matching reports, the dates, and the indicators the reports share. Indicators are the sending address and domain of the reported email, suspicious link domains and short-link paths, and a normalised subject line.

The app does not store Atlassian account IDs, reporters' names or email addresses, or the full text of reported emails.

## What the app writes to Jira

- An internal comment visible only to agents.
- Labels and priority on the reported ticket.
- A plain-language public reply to the reporter (administrators can turn this off).
- Duplicate links and notes between reports of the same email.
- When an agent reviews a verdict, an internal comment that mentions them.
- Optionally, if enabled, resolving duplicate reports.

## AI models

In the version distributed for Codegeist 2026, no AI model is called. Every verdict comes from deterministic rules.

The code contains an optional path that sends a redacted summary to a Forge-hosted LLM. Names, email local parts, long numbers and URL query strings are removed first. This path only runs if the developer enables it, and it would also run inside Atlassian.

## Sharing

The app shares no data with third parties. Its developer cannot see your data.

## Removal

Uninstalling the app deletes its Forge storage. Comments, labels and links it wrote to tickets stay in Jira, like any other edits.

## Contact

Questions or issues: https://github.com/2023EvanZ/phish-report-triage/issues
