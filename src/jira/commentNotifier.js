import api, { route } from '@forge/api';

function truncate(str, max = 140) {
  const s = String(str ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Builds an English Atlassian Document Format (ADF) comment for Jira/JSM
 * with per-field diff, verdict, rubric reason, remaining rounds, brief version, and dedupe key.
 */
export function buildNotificationAdf({
  verdict,
  roundBurned,
  roundsExhausted,
  includedRounds,
  burnedRounds,
  fromVersion,
  toVersion,
  rubricVersion,
  reason,
  diffs,
  dedupeKey,
}) {
  const remaining = Math.max(0, includedRounds - burnedRounds);
  let headline = `Notchcard: Brief Update (v${fromVersion} -> v${toVersion})`;
  if (verdict === 'MATERIAL' && roundBurned) {
    headline = `Notchcard: Revision Round R${roundBurned} Burned (MATERIAL)`;
  } else if (verdict === 'MATERIAL' && roundsExhausted) {
    headline = `Notchcard: Material Change — Included Rounds Exhausted (${burnedRounds}/${includedRounds})`;
  } else if (verdict === 'NEEDS_HUMAN_REVIEW') {
    headline = `Notchcard: Human Review Needed (Brief v${fromVersion} -> v${toVersion})`;
  }

  const diffItems = (diffs || []).map((d) => ({
    type: 'listItem',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: `${d.field}: `, marks: [{ type: 'strong' }] },
          { type: 'text', text: `"${truncate(d.oldText)}" -> "${truncate(d.newText)}"` },
        ],
      },
    ],
  }));

  const content = [
    {
      type: 'heading',
      attrs: { level: 4 },
      content: [{ type: 'text', text: headline }],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Verdict: ', marks: [{ type: 'strong' }] },
        { type: 'text', text: `${verdict} | ` },
        { type: 'text', text: 'Rounds Remaining: ', marks: [{ type: 'strong' }] },
        { type: 'text', text: `${remaining} / ${includedRounds} | ` },
        { type: 'text', text: 'Brief Version: ', marks: [{ type: 'strong' }] },
        { type: 'text', text: `v${fromVersion} -> v${toVersion}` },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: `Rubric v${rubricVersion} Reason: `, marks: [{ type: 'strong' }] },
        { type: 'text', text: String(reason || 'Classified against locked kickoff rubric.') },
      ],
    },
  ];

  if (diffItems.length > 0) {
    content.push({ type: 'bulletList', content: diffItems });
  }

  content.push({
    type: 'paragraph',
    content: [
      {
        type: 'text',
        text: `Notchcard-Key: ${dedupeKey}`,
        marks: [{ type: 'code' }],
      },
    ],
  });

  return { type: 'doc', version: 1, content };
}

function isCommentId(id) {
  return (typeof id === 'string' && /^[0-9]+$/.test(id)) || (Number.isSafeInteger(id) && id > 0);
}

// The caller owns notification deduplication; comment text is not proof of ownership.
export async function postNotchcardComment(params, client = api) {
  const failure = { posted: false, error: 'Could not post Jira comment.' };
  try {
    if (!params?.issueKey) return failure;
    const body = buildNotificationAdf(params);
    const response = await client.asApp().requestJira(route`/rest/api/3/issue/${params.issueKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    if (!response.ok) return failure;
    const { id } = await response.json();
    if (!isCommentId(id)) return failure;
    return { posted: true, deduped: false, commentId: String(id) };
  } catch {
    return failure;
  }
}

export async function deleteNotchcardComments(issueKey, ids, client = api) {
  const result = { deletedCount: 0 };
  if (!issueKey || !Array.isArray(ids)) return result;
  for (const id of new Set(ids.filter(isCommentId).map(String))) {
    try {
      const response = await client.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${id}`, {
        method: 'DELETE',
      });
      if (response.status === 404) continue;
      if (response.ok || response.status === 204) {
        result.deletedCount++;
        continue;
      }
    } catch {
      // Keep processing the remaining recorded IDs after a transport failure.
    }
    result.error = 'Could not delete some Jira comments.';
  }
  return result;
}
