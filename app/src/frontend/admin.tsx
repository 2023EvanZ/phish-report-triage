import React, { useEffect, useState } from "react";
import ForgeReconciler, { Box, Button, Inline, Label, SectionMessage, Spinner, Stack, Text, Textfield, Toggle } from "@forge/react";
import { invoke } from "@forge/bridge";

type Settings = { orgDomains: string[]; projectKeys: string[]; reporterReply: boolean; autoResolveDuplicates: boolean; updatedAt?: string | null };
type Loaded = { ok: true; settings: Settings } | { ok: false; error: string };
type Saved = { ok: true; settings: Settings } | { ok: false; errors: string[] };

function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [domains, setDomains] = useState("");
  const [projects, setProjects] = useState("");
  const [reply, setReply] = useState(true);
  const [autoResolve, setAutoResolve] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Saved | null>(null);

  useEffect(() => {
    void (async () => {
      const r = ((await invoke("getSettings", {}).catch(() => null)) ?? { ok: false, error: "Couldn't load settings." }) as Loaded;
      setLoaded(r);
      if (r.ok) {
        setDomains(r.settings.orgDomains.join(", "));
        setProjects(r.settings.projectKeys.join(", "));
        setReply(r.settings.reporterReply);
        setAutoResolve(r.settings.autoResolveDuplicates);
      }
    })();
  }, []);

  const save = async () => {
    setSaving(true);
    setResult(null);
    const r = ((await invoke("saveSettings", { orgDomains: domains, projectKeys: projects, reporterReply: reply, autoResolveDuplicates: autoResolve }).catch(() => null)) ??
      { ok: false, errors: ["Couldn't save. Try again."] }) as Saved;
    setResult(r);
    if (r.ok) {
      setDomains(r.settings.orgDomains.join(", "));
      setProjects(r.settings.projectKeys.join(", "));
    }
    setSaving(false);
  };

  if (!loaded) return <Spinner label="Loading settings" />;
  if (!loaded.ok) return <SectionMessage appearance="error" title="Settings unavailable"><Text>{loaded.error}</Text></SectionMessage>;

  return (
    <Stack space="space.300">
      <Text>Reported emails are checked by rules inside Atlassian. Nothing is sent to an outside service.</Text>
      {loaded.settings.orgDomains.length === 0 && !result ? (
        <SectionMessage appearance="warning" title="Add your email domain">
          <Text>Without it, the check can't tell your own colleagues from outsiders, or spot lookalikes of your domain (acme-c0rp.com for acme.com).</Text>
        </SectionMessage>
      ) : null}

      <Box>
        <Label labelFor="domains">Your organization's email domains</Label>
        <Textfield id="domains" value={domains} placeholder="acme.com, acme.co.uk" onChange={(e) => setDomains(e.target.value)} />
        <Text>Mail from these domains counts as internal; lookalikes of them are flagged.</Text>
      </Box>

      <Box>
        <Label labelFor="projects">Projects to check (optional)</Label>
        <Textfield id="projects" value={projects} placeholder="Leave empty to check phishing-report request types in every service project" onChange={(e) => setProjects(e.target.value)} />
        <Text>With project keys here, every new request in those projects is checked, whatever its request type.</Text>
      </Box>

      <Inline space="space.100" alignBlock="center">
        <Toggle id="reply" isChecked={reply} onChange={() => setReply(!reply)} />
        <Label labelFor="reply">Reply to the reporter in plain language</Label>
      </Inline>
      <Inline space="space.100" alignBlock="center">
        <Toggle id="autoresolve" isChecked={autoResolve} onChange={() => setAutoResolve(!autoResolve)} />
        <Label labelFor="autoresolve">Close duplicate reports of the same email automatically</Label>
      </Inline>

      <Inline space="space.100">
        <Button appearance="primary" onClick={save} isDisabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      </Inline>

      {result?.ok ? <SectionMessage appearance="success" title="Saved"><Text>New reports use these settings straight away.</Text></SectionMessage> : null}
      {result && !result.ok ? (
        <SectionMessage appearance="error" title="Not saved">
          <Stack space="space.050">{result.errors.map((e) => <Text key={e}>{e}</Text>)}</Stack>
        </SectionMessage>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
