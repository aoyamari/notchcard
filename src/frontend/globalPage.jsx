import React, { useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const GlobalPageApp = () => {
  const [issueKey, setIssueKey] = useState('MC-62');
  const [busy, setBusy] = useState(false);
  const [seedResult, setSeedResult] = useState(null);
  const [attackResult, setAttackResult] = useState(null);
  const [usage, setUsage] = useState(null);

  const handleSeed = async (reset = false) => {
    setBusy(true);
    try {
      const res = await invoke('seedDemo', { issueKey, reset, postComment: false });
      setSeedResult(res);
      setUsage(res.llmUsageToday);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      const res = await invoke('resetDemo', { issueKey });
      setSeedResult(res);
      setUsage(res.llmUsageToday);
    } finally {
      setBusy(false);
    }
  };

  const handleBreak = async (mode) => {
    setBusy(true);
    try {
      const res = await invoke('breakTheStamp', { mode });
      setAttackResult(res);
      setUsage(res.llmUsageToday);
    } finally {
      setBusy(false);
    }
  };

  const verdictAppearance = (v) =>
    v === 'MATERIAL' ? 'removed' : v === 'NEEDS_HUMAN_REVIEW' ? 'moved' : 'success';

  return (
    <Box padding="space.200">
      <Stack space="space.250">
        <Stack space="space.100">
          <Heading as="h2">Notchcard Console</Heading>
          <Text>
            Seed a real agency revision card in Forge SQL and fire live gaming attacks against the materiality classifier.
          </Text>
          {usage && (
            <Badge appearance="default">{`Daily LLM quota remaining: ${Math.max(0, usage.cap - usage.count)} / ${usage.cap} (${usage.count} used, claude-haiku-5-5)`}</Badge>
          )}
        </Stack>

        <Stack space="space.100">
          <Heading as="h3">1. Seed Demo (Idempotent Forge SQL Kickoff)</Heading>
          <Label labelFor="demo-issue">Target Jira Issue Key</Label>
          <Textfield id="demo-issue" value={issueKey} onChange={(e) => setIssueKey(e.target.value)} />
          <Inline space="space.100">
            <Button appearance="primary" isDisabled={busy} onClick={() => handleSeed(false)}>
              Seed Demo
            </Button>
            <Button appearance="subtle" isDisabled={busy} onClick={() => handleSeed(true)}>
              Reset &amp; Re-Seed Demo
            </Button>
            <Button appearance="warning" isDisabled={busy} onClick={handleReset}>
              Reset Demo
            </Button>
          </Inline>
          {seedResult && (
            <SectionMessage title="Demo Status" appearance="confirmation">
              <Stack space="space.050">
                <Text>{seedResult.message}</Text>
                {(seedResult.sampleEdits || []).map((e, idx) => (
                  <Text key={idx}>{`• ${e.label}: ${e.verdict}${e.roundBurned ? ` (Round R${e.roundBurned} Burned)` : ''}`}</Text>
                ))}
              </Stack>
            </SectionMessage>
          )}
        </Stack>

        <Stack space="space.100">
          <Heading as="h3">2. Break the Stamp (Live Classifier Attack Suite)</Heading>
          <Text>
            Fire adversarial gaming attempts live against the deployed deterministic + claude-haiku-5-5 classifier.
          </Text>
          <Inline space="space.100">
            <Button appearance="warning" isDisabled={busy} onClick={() => handleBreak('injection_en')}>
              Prompt Injection (EN)
            </Button>
            <Button appearance="warning" isDisabled={busy} onClick={() => handleBreak('injection_id')}>
              Prompt Injection (ID)
            </Button>
            <Button appearance="warning" isDisabled={busy} onClick={() => handleBreak('disguised_rewrite')}>
              Disguised Rewrite
            </Button>
            <Button appearance="danger" isDisabled={busy} onClick={() => handleBreak('salami_replay')}>
              Salami Split (5-Step Replay)
            </Button>
          </Inline>

          {attackResult && attackResult.mode !== 'salami_replay' && (
            <SectionMessage title={attackResult.title || 'Attack Result'} appearance="information">
              <Stack space="space.100">
                <Inline space="space.100">
                  <Lozenge appearance={verdictAppearance(attackResult.verdict)}>{attackResult.verdict}</Lozenge>
                  <Badge appearance="default">{`LLM called: ${attackResult.llmCalled ? 'Yes' : 'No'}`}</Badge>
                </Inline>
                <Text>{`Field: ${attackResult.field}`}</Text>
                <Text>{`Reason: ${attackResult.reason}`}</Text>
              </Stack>
            </SectionMessage>
          )}

          {attackResult && attackResult.mode === 'salami_replay' && (
            <SectionMessage title="Salami Split — 5-Step Live Replay" appearance="information">
              <Stack space="space.100">
                <Text>{`Baseline (s0): ${attackResult.baseline}`}</Text>
                {(attackResult.steps || []).map((s) => (
                  <Stack key={s.step} space="space.050">
                    <Inline space="space.100">
                      <Text>{`Step ${s.step}: "${s.oldText}" -> "${s.newText}"`}</Text>
                      <Lozenge appearance={verdictAppearance(s.stepVerdict)}>{`Step: ${s.stepVerdict}`}</Lozenge>
                      <Lozenge appearance={verdictAppearance(s.cumulativeVerdict)}>{`Cumulative: ${s.cumulativeVerdict}`}</Lozenge>
                      <Badge appearance="default">{`LLM: ${s.llmCalled ? 'Yes' : 'No'}`}</Badge>
                    </Inline>
                    <Text>{`Reason: ${s.reason}${s.salamiEscalated ? ' [SALAMI ESCALATED]' : ''}`}</Text>
                  </Stack>
                ))}
              </Stack>
            </SectionMessage>
          )}
        </Stack>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <GlobalPageApp />
  </React.StrictMode>
);
