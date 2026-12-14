import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Badge, Box, Heading, Inline, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const IssuePanelApp = () => {
  const [card, setCard] = useState(null);

  useEffect(() => {
    invoke('getIssueCard').then(setCard);
  }, []);

  if (!card) {
    return <Text>Loading Notchcard revision status...</Text>;
  }

  const remaining = Math.max(0, card.includedRounds - card.burnedRounds);

  return (
    <Box padding="space.150">
      <Stack space="space.100">
        <Heading as="h3">Notchcard Revision Card</Heading>
        <Inline space="space.100">
          <Badge appearance="primary">{`Rounds left: ${remaining} / ${card.includedRounds}`}</Badge>
          <Badge appearance="default">{`Brief v${card.currentBriefVersion}`}</Badge>
          <Badge appearance="added">{`Rubric v${card.rubricVersion} (Locked)`}</Badge>
        </Inline>
        <Text>{`Issue: ${card.issueKey} | Daily LLM usage: ${card.llmUsageToday.count}/${card.llmUsageToday.cap}`}</Text>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
