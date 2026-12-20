import React, { useEffect, useState } from "react";
import ForgeReconciler, { Box, Button, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Text, Strong } from "@forge/react";
import { invoke } from "@forge/bridge";
import type { AnalystView } from "../analyst-view";

const POLL_MS = 5000;
const MAX_POLLS = 24;

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "");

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

  return (
    <Stack space="space.200">
      <Box>
        <Lozenge appearance={view.appearance} isBold>{view.verdict}</Lozenge>
      </Box>
      <Text><Strong>{view.headline}</Strong></Text>
      {view.scenarioText ? <Text>{`Looks like: ${view.scenarioText}`}</Text> : null}
      <Text>{view.reviewText ? `${view.confidenceText}. Reviewed ${fmt(view.reviewText)}.` : `${view.confidenceText}, ${fmt(view.checkedText)}`}</Text>

      {view.reasons.length ? (
        <Box>
          <Heading as="h4">Why</Heading>
          <Stack space="space.050">{view.reasons.map((r) => <Text key={r}>{`• ${r}`}</Text>)}</Stack>
        </Box>
      ) : null}

      {view.campaign ? (
        <Box>
          <Heading as="h4">{`Campaign: ${view.campaign.reports} report${view.campaign.reports === 1 ? "" : "s"} of the same email`}</Heading>
          <Stack space="space.050">
            <Text>{`Tickets: ${view.campaign.tickets.join(", ")}`}</Text>
            {view.campaign.firstSeen ? <Text>{`First seen ${fmt(view.campaign.firstSeen)}, latest ${fmt(view.campaign.lastSeen)}`}</Text> : null}
            {view.campaign.indicators.map((g) => (
              <Text key={g.label}>{`${g.label}: ${g.values.join(", ")}`}</Text>
            ))}
            {view.campaign.note ? <Text>{view.campaign.note}</Text> : null}
          </Stack>
        </Box>
      ) : null}

      <Box>
        <Heading as="h4">Next steps</Heading>
        <Stack space="space.050">{view.nextSteps.map((s) => <Text key={s}>{`• ${s}`}</Text>)}</Stack>
      </Box>
      <Box>
        <Heading as="h4">{view.reviewText ? "Change the verdict" : "Review the verdict"}</Heading>
        <Stack space="space.100">
          <Inline space="space.100" shouldWrap>
            {view.actions.map((a) => (
              <Button
                key={a.verdict}
                appearance={a.label.startsWith("Confirm") ? "primary" : "default"}
                isDisabled={busy !== null}
                onClick={() => void review(a.verdict)}
              >
                {busy === a.verdict ? "Saving…" : a.label}
              </Button>
            ))}
          </Inline>
          <Text>Updates the labels, the reporter's portal panel and the campaign, and adds an internal comment naming you.</Text>
          {reviewError ? <SectionMessage appearance="error"><Text>{reviewError}</Text></SectionMessage> : null}
        </Stack>
      </Box>
      <Text>Indicators are defanged ([.] and hxxp) so they can't be clicked by accident.</Text>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
