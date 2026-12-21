import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from './invoke.jsx';

const IssueContextApp = () => {
  const [data, setData] = useState(null);

  const [error, setError] = useState(null);

  const load = async () => {
    setError(null);
    try {
      setData(await invoke('getIssueCard'));
    } catch (err) {
      setError(err?.message || 'Check your connection and try again.');
    }
  };

  useEffect(() => { load(); }, []);

  if (error) {
    return (
      <SectionMessage title="Could not load Notchcard" appearance="error">
        <Text>{error}</Text>
        <Button onClick={load}>Refresh</Button>
      </SectionMessage>
    );
  }

  if (!data) {
    return <Text>Loading Notchcard...</Text>;
  }

  if (!data.initialized || !data.state?.brief) {
    return (
      <Box padding="space.100">
        <Stack space="space.100">
          <Text>Notchcard: Not initialized</Text>
          <Text>Open Notchcard Revision Tracker in the issue panel to lock the kickoff rubric.</Text>
        </Stack>
      </Box>
    );
  }

  const brief = data.state.brief;
  const rubric = data.state.rubricSnapshot;
  const included = Number(brief.included_rounds);
  const burned = Number(brief.burned_rounds);
  const remaining = Math.max(0, included - burned);
  const pending = data.state.pendingHumanReview;

  const punchSlots = [];
  for (let i = 1; i <= included; i++) {
    const isBurned = i <= burned;
    punchSlots.push(
      <Lozenge key={`ctx-r-${i}`} appearance={isBurned ? 'removed' : 'success'}>
        {isBurned ? `● R${i}` : `○ R${i}`}
      </Lozenge>
    );
  }

  return (
    <Box padding="space.100">
      <Stack space="space.100">
        <Text>{`Notchcard: ${remaining}/${included} rounds left`}</Text>
        <Inline space="space.050" shouldWrap>
          {punchSlots}
        </Inline>
        <Inline space="space.050" shouldWrap>
          <Badge appearance="default">{`Brief v${brief.current_brief_version}`}</Badge>
          <Lozenge appearance="inprogress">{`Rubric v${rubric?.rubric_version || '1.0.0'} LOCKED`}</Lozenge>
        </Inline>
        {pending && (
          <SectionMessage title="REVIEW pending" appearance="warning">
            <Text>{`NEEDS_HUMAN_REVIEW on ${pending.field} (Brief v${pending.fromVersion} -> v${pending.toVersion}). The assignee or a project admin can resolve this in the Notchcard panel.`}</Text>
          </SectionMessage>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssueContextApp />
  </React.StrictMode>
);