import React, { useEffect, useState } from "react";
import ForgeReconciler, { Box, Button, DynamicTable, Heading, Inline, Link, List, ListItem, SectionMessage, Spinner, Stack, Strong, Text } from "@forge/react";
import { invoke } from "@forge/bridge";
import type { AnalystView } from "../analyst-view";

const POLL_MS = 5000;
const MAX_POLLS = 24;

// In the viewer's own timezone, and says which one: "Dec 21, 2:12 PM PST".
const fmt = (iso?: string) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "";

function App() {
  const [view, setView] = useState<AnalystView | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const review = async (verdict: string) => {
    setBusy(verdict);
    setReviewError(null);
    try {
      const res = (await invoke("reviewVerdict", { verdict })) as { ok: boolean; message?: string; view?: AnalystView };
      if (res.ok && res.view) setView(res.view);
      else setReviewError(res.message ?? "Couldn't save the review.");
    } catch {
      setReviewError("Couldn't save the review. Try again.");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const v = ((await invoke("getAnalystView", {})) ?? null) as AnalystView | null;
        setView(v);
        setFailed(false);
        if (v?.state === "pending" && ++polls < MAX_POLLS) timer = setTimeout(load, POLL_MS);
      } catch {
        setFailed(true);
        setView(null);
      }
    };
    void load();
    return () => clearTimeout(timer);
  }, [nonce]);

  if (failed) {
    return (
      <SectionMessage appearance="warning" title="Couldn't load the phishing check">
        <Stack space="space.100">
          <Text>The verdict is also in the internal comment on this ticket.</Text>
          <Button onClick={() => setNonce(nonce + 1)}>Try again</Button>
        </Stack>
      </SectionMessage>
    );
  }
  if (view === undefined) return <Spinner label="Loading" />;
  if (view === null) return <Text>Nothing to show for this issue.</Text>;
  if (view.state !== "triaged") {
    return (
      <Inline space="space.100" alignBlock="center">
        {view.state === "pending" ? <Spinner size="small" label="Checking" /> : null}
        <Text>{view.headline}</Text>
      </Inline>
    );
  }

  const c = view.campaign;
  const campaignRows = c
    ? [
        { key: "tickets", label: "Tickets", content: <Inline space="space.100" shouldWrap>{c.tickets.map((k) => <Link key={k} href={`/browse/${k}`}>{k}</Link>)}</Inline> },
        ...(c.firstSeen ? [{ key: "seen", label: "Seen", content: <Text>{`First ${fmt(c.firstSeen)}, latest ${fmt(c.lastSeen)}`}</Text> }] : []),
        ...c.indicators.map((g) => ({ key: g.label, label: g.label, content: <Text>{g.values.join(", ")}</Text> })),
      ]
    : [];

  return (
    <Stack space="space.200">
      <SectionMessage appearance={view.appearance} title={view.headline}>
        <Text>
          {[
            view.summary,
            view.reviewText ? `Reviewed ${fmt(view.reviewText)}. ${view.confidenceText}.` : `${view.confidenceText}, checked ${fmt(view.checkedText)}.`,
          ].filter(Boolean).join(" ")}
        </Text>
      </SectionMessage>

      <Stack space="space.100">
        <Inline space="space.100" shouldWrap>
          {view.actions.map((a) => (
            <Button key={a.verdict} appearance={a.primary ? "primary" : "default"} isDisabled={busy !== null} onClick={() => void review(a.verdict)}>
              {busy === a.verdict ? "Saving…" : a.label}
            </Button>
          ))}
        </Inline>
        <Text>Updates the ticket and the employee's page, and records your name.</Text>
        {reviewError ? <SectionMessage appearance="error"><Text>{reviewError}</Text></SectionMessage> : null}
      </Stack>

      {view.reasons.length ? (
        <Box>
          <Heading as="h4">Why</Heading>
          <List type="unordered">{view.reasons.map((r) => <ListItem key={r}>{r}</ListItem>)}</List>
        </Box>
      ) : null}

      <Box>
        <Heading as="h4">Next steps</Heading>
        <List type="ordered">{view.nextSteps.map((s) => <ListItem key={s}>{s}</ListItem>)}</List>
      </Box>

      {c ? (
        <Box>
          <Heading as="h4">{`Campaign: ${c.reports} report${c.reports === 1 ? "" : "s"} of the same email`}</Heading>
          <DynamicTable
            rows={campaignRows.map((r) => ({
              key: r.key,
              cells: [
                { key: "label", content: <Text><Strong>{r.label}</Strong></Text> },
                { key: "value", content: r.content },
              ],
            }))}
          />
          {c.note ? <Text>{c.note}</Text> : null}
        </Box>
      ) : null}
      <Text>Comments on this ticket keep the full audit trail. Indicators are defanged ([.] and hxxp) so they can't be clicked by accident.</Text>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
