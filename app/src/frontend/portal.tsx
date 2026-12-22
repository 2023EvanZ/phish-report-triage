import React, { useEffect, useState } from "react";
import ForgeReconciler, { Box, Heading, List, ListItem, RadioGroup, SectionMessage, Spinner, Stack, Strong, Text } from "@forge/react";
import { invoke } from "@forge/bridge";
import type { PortalView } from "../portal-view";
import { guidanceFor, INTERACTIONS, isInteraction, NOT_SENT_NOTE, type Interaction } from "../reporter-guidance";

const POLL_MS = 5000;
const MAX_POLLS = 24; // stop after ~2 minutes

function AlreadyDid() {
  const [choice, setChoice] = useState<Interaction | null>(null);
  const g = choice ? guidanceFor(choice) : null;
  return (
    <Box>
      <Heading as="h4">Did you already do anything with the email?</Heading>
      <Stack space="space.100">
        <RadioGroup
          name="interaction"
          options={INTERACTIONS}
          value={choice ?? undefined}
          onChange={(e) => { const v: unknown = e.target.value; setChoice(isInteraction(v) ? v : null); }}
        />
        {g ? (
          <SectionMessage appearance={g.urgent ? "error" : choice === "nothing" ? "success" : "information"} title={g.urgent ? "Act now" : "What to do"}>
            <Stack space="space.100">
              {g.steps.length > 1 ? (
                <List type="ordered">{g.steps.map((s) => <ListItem key={s}>{s}</ListItem>)}</List>
              ) : (
                <Text>{g.steps[0]}</Text>
              )}
              {g.note ? <Text>{g.note}</Text> : null}
              {g.commentText ? (
                <>
                  <Text><Strong>Paste this into a comment on this request</Strong> and fill in the brackets:</Text>
                  <Text>{`"${g.commentText}"`}</Text>
                  <Text>{NOT_SENT_NOTE}</Text>
                </>
              ) : null}
            </Stack>
          </SectionMessage>
        ) : null}
      </Stack>
    </Box>
  );
}

function App() {
  const [view, setView] = useState<PortalView | null | undefined>(undefined);
  useEffect(() => {
    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      // Without metadata, invoke resolves to the resolver's return value.
      const v = ((await invoke("getPortalView", {}).catch(() => null)) ?? null) as PortalView | null;
      setView(v);
      // Still being checked: poll until the verdict lands.
      if (v?.pending && ++polls < MAX_POLLS) timer = setTimeout(load, POLL_MS);
    };
    void load();
    return () => clearTimeout(timer);
  }, []);

  if (view === undefined) return <Spinner label="Loading" />;
  // Not a phishing report (or the check is unavailable): show nothing.
  if (view === null) return null;
  return (
    <Stack space="space.200">
      <SectionMessage appearance={view.appearance} title={view.title}>
        <Stack space="space.100">
          {view.lines.map((l) => (
            <Text key={l}>{l}</Text>
          ))}
          {view.othersReported > 0 ? (
            <Text>{`${view.othersReported} other ${view.othersReported === 1 ? "person" : "people"} reported the same email. Thank you for reporting it too.`}</Text>
          ) : null}
        </Stack>
      </SectionMessage>
      {view.askInteraction ? <AlreadyDid /> : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
