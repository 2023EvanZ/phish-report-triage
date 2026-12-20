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
      <Text>{`${view.confidenceText}, ${fmt(view.checkedText)}`}</Text>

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
      <Text>Indicators are defanged ([.] and hxxp) so they can't be clicked by accident.</Text>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
