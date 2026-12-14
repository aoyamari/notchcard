import React, { useState } from 'react';
import ForgeReconciler, { Box, Button, Heading, Inline, SectionMessage, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const GlobalPageApp = () => {
  const [status, setStatus] = useState(null);
  const [attackResult, setAttackResult] = useState(null);

  const handleSeed = async () => {
    const res = await invoke('seedDemo');
    setStatus(res.message);
  };

  const handleBreak = async (mode) => {
    const res = await invoke('breakTheStamp', { mode });
    setAttackResult(res);
  };

  return (
    <Box padding="space.200">
      <Stack space="space.200">
        <Heading as="h2">Notchcard Console</Heading>
        <Text>
          Manage agency revision cards, initialize the Forge SQL schema, and test live gaming attacks against the materiality classifier.
        </Text>
        <Inline space="space.100">
          <Button appearance="primary" onClick={handleSeed}>
            Seed Demo
          </Button>
          <Button appearance="warning" onClick={() => handleBreak('prompt_injection')}>
            Break the Stamp: Prompt Injection
          </Button>
          <Button appearance="warning" onClick={() => handleBreak('salami')}>
            Break the Stamp: Salami Split
          </Button>
        </Inline>
        {status && (
          <SectionMessage title="Status" appearance="confirmation">
            <Text>{status}</Text>
          </SectionMessage>
        )}
        {attackResult && (
          <SectionMessage title={`Classifier Verdict: ${attackResult.verdict}`} appearance="information">
            <Text>{`Field: ${attackResult.field} | Reason: ${attackResult.reason} | LLM called: ${attackResult.llmCalled ? 'Yes' : 'No'}`}</Text>
          </SectionMessage>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <GlobalPageApp />
  </React.StrictMode>
);
