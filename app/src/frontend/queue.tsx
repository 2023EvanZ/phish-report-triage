import React, { useEffect, useState } from "react";
import ForgeReconciler, { Box, Button, DynamicTable, Heading, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Text } from "@forge/react";
import { invoke } from "@forge/bridge";
import type { QueueItem, ReviewQueue } from "../review-queue";

const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};
const APPEARANCE = { phishing: "removed", suspicious: "moved", safe: "success" } as const;

function Table({ items, withReason }: { items: QueueItem[]; withReason: boolean }) {
  return (
    <DynamicTable
      head={{
        cells: [
          { key: "ticket", content: "Ticket" },
          { key: "verdict", content: "Verdict" },
          { key: "summary", content: "Request" },
          ...(withReason ? [{ key: "why", content: "Main warning sign" }] : []),
          { key: "age", content: "Checked" },
        ],
      }}
      rows={items.map((it) => ({
        key: it.key,
        cells: [
          { key: "ticket", content: <Link href={`/browse/${it.key}`}>{it.key}</Link> },
          { key: "verdict", content: <Lozenge appearance={APPEARANCE[it.verdict]}>{it.verdict}</Lozenge> },
          { key: "summary", content: it.inCampaign ? <Inline space="space.100" shouldWrap><Text>{it.summary}</Text><Lozenge appearance="inprogress">campaign</Lozenge></Inline> : it.summary },
          ...(withReason ? [{ key: "why", content: it.looksLike ? `${it.looksLike}: ${it.reason}` : it.reason }] : []),
          { key: "age", content: ago(it.triagedAt) },
        ],
      }))}
    />
  );
}

function App() {
  const [queue, setQueue] = useState<ReviewQueue | undefined>(undefined);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setQueue((await invoke("getQueue", {})) as ReviewQueue);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  if (error && !queue) {
    return (
      <SectionMessage appearance="warning" title="Couldn't load the review queue">
        <Button onClick={() => void load()}>Try again</Button>
      </SectionMessage>
    );
  }
  if (!queue) return <Spinner label="Loading" />;

  const total = queue.decide.length + queue.needEmail.length;
  return (
    <Stack space="space.300">
      <Inline space="space.200" alignBlock="center" spread="space-between">
        <Text>
          {total === 0
            ? "Nothing waiting: every flagged report on an open ticket you can see has been reviewed."
            : `${queue.decide.length} flagged report${queue.decide.length === 1 ? "" : "s"} awaiting review, ${queue.needEmail.length} missing the email. Open a ticket and use the Phish check panel to confirm or change its verdict.`}
        </Text>
        <Button onClick={() => void load()} isDisabled={loading}>{loading ? "Refreshing…" : "Refresh"}</Button>
      </Inline>
      {queue.note ? <SectionMessage appearance="information"><Text>{queue.note}</Text></SectionMessage> : null}
      {queue.decide.length ? (
        <Box>
          <Heading as="h3">Awaiting review</Heading>
          <Text>Phishing first, then the longest waiting.</Text>
          <Table items={queue.decide} withReason />
        </Box>
      ) : null}
      {queue.needEmail.length ? (
        <Box>
          <Heading as="h3">Missing the email</Heading>
          <Text>The reporter didn't paste the email. Ask them for it before anyone can judge it.</Text>
          <Table items={queue.needEmail} withReason={false} />
        </Box>
      ) : null}
      <Text>Only open tickets you can see are listed. Reviewed reports drop off the queue.</Text>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
