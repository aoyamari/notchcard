import React, { useEffect, useRef, useState } from 'react';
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
  TextArea,
  Textfield,
} from '@forge/react';
import { invoke } from './invoke.jsx';

const FIELD_META = [
  { key: 'objective', label: 'Campaign Objective', multiline: true },
  { key: 'audience', label: 'Target Audience', multiline: true },
  { key: 'deliverables', label: 'Deliverables', multiline: true },
  { key: 'format_specs', label: 'Format & Technical Specs', multiline: false },
  { key: 'mandatory_copy', label: 'Mandatory Copy & Legal', multiline: true },
  { key: 'deadline', label: 'Delivery Deadline', multiline: false },
];

const EMPTY_FIELDS = {
  objective: '',
  audience: '',
  deliverables: '',
  format_specs: '',
  mandatory_copy: '',
  deadline: '',
};

const shortVerdict = (v) => (v === 'NEEDS_HUMAN_REVIEW' ? 'REVIEW' : v);

const describeDiff = (diff) => diff.unavailable
  ? `${diff.field || 'Change'}: comparison unavailable`
  : `${diff.field}: "${diff.oldText}" → "${diff.newText}"`;

const IssuePanelApp = () => {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [campaignName, setCampaignName] = useState('Q4 Brand Campaign');
  const [agencyName, setAgencyName] = useState('Studio North Creative');
  const [includedRounds, setIncludedRounds] = useState('3');
  const [fields, setFields] = useState(EMPTY_FIELDS);

  const requestId = useRef(null);

  const syncFieldsFromState = (res) => {
    requestId.current = null;
    setData(res);
    const latest = res?.state?.versions?.[0];
    if (latest && !latest.unavailable) {
      setFields({
        objective: latest.objective || '',
        audience: latest.audience || '',
        deliverables: latest.deliverables || '',
        format_specs: latest.format_specs || '',
        mandatory_copy: latest.mandatory_copy || '',
        deadline: latest.deadline || '',
      });
    } else {
      setFields(EMPTY_FIELDS);
    }
  };

  const load = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      syncFieldsFromState(await invoke('getIssueCard'));
    } catch (err) {
      setFeedback({ appearance: 'error', title: 'Could not load Notchcard', text: err?.message || 'Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { load(); }, []);

  const message = feedback && (
    <SectionMessage title={feedback.title} appearance={feedback.appearance}>
      <Text>{feedback.text}</Text>
      {feedback.appearance === 'error' && (
        <Button isDisabled={busy} onClick={load}>{data ? 'Refresh and discard unsaved edits' : 'Refresh'}</Button>
      )}
    </SectionMessage>
  );

  if (!data) return message || <Text>Loading Notchcard revision card...</Text>;

  const applyResult = (res) => {
    if (!res.state?.brief) throw new Error('Could not verify the saved card. Refresh to check its status.');
    syncFieldsFromState({
      ...data, initialized: true, state: res.state, notification: res.notification,
      llmUsageToday: res.llmUsageToday || data.llmUsageToday,
    });
  };

  const handleFieldChange = (key, val) => {
    requestId.current = null;
    setFields((prev) => ({ ...prev, [key]: val }));
  };

  const handleKickoff = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await invoke('kickoffBrief', {
        issueKey: data.issueKey,
        campaignName,
        agencyName,
        includedRounds: Number(includedRounds),
        fields,
      });
      applyResult(res);
      setFeedback({ appearance: 'confirmation', title: 'Kickoff Locked', text: 'Brief v1 saved and rubric snapshot locked read-only.' });
    } catch (err) {
      setFeedback({ appearance: 'error', title: 'Kickoff Failed', text: err?.message || 'Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveChanges = async () => {
    if (busy || pending || !canEdit) return;
    setBusy(true);
    setFeedback(null);
    try {
      // A lost response must not turn a retry into a second revision.
      requestId.current ??= globalThis.crypto?.randomUUID?.() ||
        `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      const res = await invoke('saveBriefChanges', {
        expectedVersion: Number(brief.version),
        expectedBriefId: brief.id,
        requestId: requestId.current,
        issueKey: data.issueKey,
        updatedFields: fields,
      });
      applyResult(res);
      if (res.noChange) {
        setFeedback({ appearance: 'information', title: 'No Changes', text: 'All 6 brief fields match the current version.' });
      } else {
        setFeedback({
          appearance: res.verdict === 'MATERIAL' || res.verdict === 'NEEDS_HUMAN_REVIEW' ? 'warning' : 'confirmation',
          title: `Classified: ${shortVerdict(res.verdict)}${res.roundBurned ? ` (R${res.roundBurned} Burned)` : ''}`,
          text: `Verdict: ${res.verdict} — ${res.reason} | LLM called: ${res.llmCalled ? 'Yes' : 'No'}`,
        });
      }
    } catch (err) {
      setFeedback({ appearance: 'error', title: 'Save Failed', text: err?.message || 'Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveReview = async (decision) => {
    const pending = data?.state?.pendingHumanReview;
    if (!pending) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await invoke('resolveReview', {
        issueKey: data.issueKey,
        expectedVersion: Number(brief.version),
        changeSetId: pending.changeSetId,
        decision,
      });
      applyResult(res);
      setFeedback({
        appearance: decision === 'MATERIAL' ? 'warning' : 'confirmation',
        title: decision === 'MATERIAL' ? `Confirmed MATERIAL${res.roundBurned ? ` (R${res.roundBurned} Burned)` : ''}` : 'Accepted as COSMETIC',
        text: `${res.reason}${res.notification?.commentId ? ` (Jira comment #${res.notification.commentId})` : ''}`,
      });
    } catch (err) {
      setFeedback({ appearance: 'error', title: 'Resolution Failed', text: err?.message || 'Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  if (!data.initialized || !data.state?.brief) {
    return (
      <Box padding="space.150">
        <Stack space="space.150">
          <Heading as="h3">{`Notchcard Kickoff — ${data.issueKey}`}</Heading>
          <Text>Lock the kickoff rubric and version 1 of the campaign brief to start tracking agency revision rounds.</Text>
          <Stack space="space.100">
            <Label labelFor="nc-camp">Campaign Name</Label>
            <Textfield id="nc-camp" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} />
            <Label labelFor="nc-agency">Agency Name</Label>
            <Textfield id="nc-agency" value={agencyName} onChange={(e) => setAgencyName(e.target.value)} />
            <Label labelFor="nc-rounds">Included Revision Rounds</Label>
            <Textfield id="nc-rounds" value={includedRounds} onChange={(e) => setIncludedRounds(e.target.value)} />
            {FIELD_META.map((f) => (
              <Stack key={f.key} space="space.050">
                <Label labelFor={`k-${f.key}`}>{f.label}</Label>
                {f.multiline ? (
                  <TextArea id={`k-${f.key}`} value={fields[f.key]} onChange={(e) => handleFieldChange(f.key, e.target.value)} />
                ) : (
                  <Textfield id={`k-${f.key}`} value={fields[f.key]} onChange={(e) => handleFieldChange(f.key, e.target.value)} />
                )}
              </Stack>
            ))}
          </Stack>
          <Button appearance="primary" isDisabled={busy} onClick={handleKickoff}>
            Lock Rubric &amp; Start Kickoff
          </Button>
          {message}
        </Stack>
      </Box>
    );
  }

  const brief = data.state.brief;
  const rubric = data.state.rubricSnapshot;
  const included = Number(brief.included_rounds);
  const burned = Number(brief.burned_rounds);
  const remaining = Math.max(0, included - burned);
  const notches = data.state.notches || [];
  const versions = data.state.versions || [];
  const pending = data.state.pendingHumanReview;
  const canEdit = versions.length > 0 && !versions[0].unavailable;
  const commentErrors = [...new Set([
    data.notification?.error,
    ...(data.state.syncFailures || []).map((failure) => failure.error),
  ].filter(Boolean))];

  const punchSlots = [];
  for (let i = 1; i <= included; i++) {
    const isBurned = i <= burned;
    punchSlots.push(
      <Lozenge key={`r-${i}`} appearance={isBurned ? 'removed' : 'success'}>
        {isBurned ? `● R${i} BURNED` : `○ R${i} OPEN`}
      </Lozenge>
    );
  }

  return (
    <Box padding="space.150">
      <Stack space="space.200">
        <Stack space="space.100">
          {Number(brief.is_demo)===1 && <SectionMessage title="Disposable demo" appearance="warning"><Text>Project administrators can reset this card and its recorded comments. Do not use it for client work.</Text></SectionMessage>}
          <Heading as="h3">{`Notchcard — ${brief.campaign_name} (${brief.agency_name})`}</Heading>
          <Inline space="space.100" shouldWrap>
            {punchSlots}
          </Inline>
          <Inline space="space.100" shouldWrap>
            <Badge appearance={remaining === 0 ? 'removed' : 'primary'}>{`${remaining}/${included} rounds left`}</Badge>
            <Badge appearance="default">{`Brief v${brief.current_brief_version}`}</Badge>
            <Lozenge appearance="inprogress">{`Rubric v${rubric?.rubric_version || '1.0.0'} LOCKED`}</Lozenge>
          </Inline>
          <Text>{`Issue: ${data.issueKey} | Baseline: Brief v${brief.baseline_brief_version}`}</Text>
          {data.llmUsageToday && <Text>{`LLM quota left: ${Math.max(0, data.llmUsageToday.cap - data.llmUsageToday.count)}/${data.llmUsageToday.cap}`}</Text>}
        </Stack>

        {commentErrors.length > 0 && (
          <SectionMessage title="Jira comment sync failed" appearance="warning">
            {commentErrors.map((error) => <Text key={error}>{error}</Text>)}
          </SectionMessage>
        )}

        {pending && (
          <SectionMessage title={`REVIEW — Brief v${pending.fromVersion} -> v${pending.toVersion}`} appearance="warning">
            <Stack space="space.100">
              <Inline space="space.100" shouldWrap>
                <Lozenge appearance="moved">REVIEW</Lozenge>
                <Text>Full verdict: NEEDS_HUMAN_REVIEW</Text>
              </Inline>
              <Text>Saving is paused until the issue assignee or a project admin resolves this review.</Text>
              <Text>{`Field: ${pending.field} — ${pending.reason}`}</Text>
              {(pending.diffs || []).map((d) => (
                <Text key={d.field}>{describeDiff(d)}</Text>
              ))}
              <Inline space="space.100" shouldWrap>
                <Button appearance="subtle" isDisabled={busy} onClick={() => handleResolveReview('COSMETIC')}>
                  {`Accept as cosmetic — keep ${remaining} rounds`}
                </Button>
                <Button appearance="warning" isDisabled={busy || remaining === 0} onClick={() => handleResolveReview('MATERIAL')}>
                  {remaining ? `Confirm material — use 1 round (${remaining-1} left)` : 'No included rounds left'}
                </Button>
              </Inline>
            </Stack>
          </SectionMessage>
        )}

        {message}
        {(pending || !canEdit) && <Button isDisabled={busy} onClick={load}>Refresh card</Button>}

        <Stack space="space.100">
          <Heading as="h4">Campaign Brief Editor (6 Versioned Fields)</Heading>
          {!canEdit && <Text>The current brief is unavailable. Refresh before editing.</Text>}
          {FIELD_META.map((f) => (
            <Stack key={f.key} space="space.050">
              <Label labelFor={`ed-${f.key}`}>{f.label}</Label>
              {f.multiline ? (
                <TextArea isDisabled={busy || !!pending || !canEdit} id={`ed-${f.key}`} value={fields[f.key]} onChange={(e) => handleFieldChange(f.key, e.target.value)} />
              ) : (
                <Textfield isDisabled={busy || !!pending || !canEdit} id={`ed-${f.key}`} value={fields[f.key]} onChange={(e) => handleFieldChange(f.key, e.target.value)} />
              )}
            </Stack>
          ))}
          <Button appearance="primary" isDisabled={busy || !!pending || !canEdit} onClick={handleSaveChanges}>
            Save &amp; Classify Change-Set
          </Button>
        </Stack>

        <Stack space="space.100">
          <Heading as="h4">{`Burned Notches (${notches.length})`}</Heading>
          {notches.length === 0 ? (
            <Text>No revision rounds burned yet.</Text>
          ) : (
            notches.map((n) => (
              <Box key={n.id} padding="space.100">
                <Stack space="space.050">
                  <Inline space="space.100" shouldWrap>
                    <Lozenge appearance="removed">{`R${n.round_number} MATERIAL`}</Lozenge>
                    <Text>{`Brief v${n.from_version} -> v${n.to_version}`}</Text>
                  </Inline>
                  <Text>{`Reason: ${n.reason}`}</Text>
                  {(n.diffs || []).map((d) => (
                    <Text key={`${n.id}-${d.field}`}>{describeDiff(d)}</Text>
                  ))}
                </Stack>
              </Box>
            ))
          )}
        </Stack>

        <Stack space="space.100">
          <Heading as="h4">Review Decisions</Heading>
          {!data.state.decisions?.length && <Text>No reviews resolved yet.</Text>}
          {(data.state.decisions || []).map((d) => (
            <Text key={d.change_set_id}>{`${d.decision} — ${d.resolved_by} on ${d.resolved_at} · Change set ${d.change_set_id}`}</Text>
          ))}
        </Stack>

        <Stack space="space.100">
          <Heading as="h4">{`Brief Version History (${versions.length})`}</Heading>
          {versions.map((v) => (
            <Box key={v.id} padding="space.050">
              <Stack space="space.050">
                <Text>{`v${v.brief_version} — ${v.created_at} by ${v.authored_by || 'user'}`}</Text>
                {v.unavailable ? (
                  <Text>Version unavailable</Text>
                ) : !v.diffs?.length ? (
                  <Text>{Number(v.brief_version) === 1 ? 'Kickoff baseline snapshot (v1)' : 'Comparison unavailable'}</Text>
                ) : (
                  v.diffs.map((d) => (
                    <Text key={`${v.id}-${d.field}`}>{describeDiff(d)}</Text>
                  ))
                )}
              </Stack>
            </Box>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);