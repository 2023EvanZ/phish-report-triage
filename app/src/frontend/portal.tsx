import React, { useEffect, useState } from "react";
import ForgeReconciler, { SectionMessage, Spinner, Stack, Text } from "@forge/react";
import { invoke } from "@forge/bridge";
import type { PortalView } from "../portal-view";

const POLL_MS = 5000;
const MAX_POLLS = 24; // stop after ~2 minutes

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
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
