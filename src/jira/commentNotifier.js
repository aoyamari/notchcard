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

/**
 * Checks recent comments on the issue for an existing Notchcard dedupe key so we never spam duplicates.
 */
async function findExistingCommentByDedupeKey(issueKey, dedupeKey) {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=20`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) return null;
  const data = await res.json();
  const comments = data?.comments || [];
  for (const c of comments) {
    const raw = JSON.stringify(c.body || '');
    if (raw.includes(`Notchcard-Key: ${dedupeKey}`)) {
      return c.id;
    }
  }
  return null;
}

/**
 * Posts a deduped Jira/JSM comment when a notch burns or when NEEDS_HUMAN_REVIEW occurs.
 */
export async function postNotchcardComment(params) {
  const { issueKey, dedupeKey } = params;
  if (!issueKey) return { posted: false, skipped: true, reason: 'Missing issueKey' };

  const existingId = await findExistingCommentByDedupeKey(issueKey, dedupeKey);
  if (existingId) {
    return { posted: false, deduped: true, commentId: String(existingId) };
  }

  const body = buildNotificationAdf(params);
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body }),
  });

  const text = await res.text();
  if (!res.ok) {
    return { posted: false, status: res.status, error: text.slice(0, 300) };
  }
  const parsed = JSON.parse(text);
  return { posted: true, deduped: false, commentId: String(parsed.id) };
}

/**
 * Deletes all Notchcard-authored comments (tagged with `Notchcard-Key:`) on a Jira issue.
 * Called during Reset Demo so stale comments never drift out of sync with Forge SQL state.
 */
export async function deleteNotchcardComments(issueKey) {
  if (!issueKey) return { deletedCount: 0, deletedIds: [] };
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/comment?maxResults=100`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) {
    return { deletedCount: 0, deletedIds: [], error: `GET comments HTTP ${res.status}` };
  }
  const data = await res.json();
  const comments = data?.comments || [];
  const deletedIds = [];
  for (const c of comments) {
    const raw = JSON.stringify(c.body || '');
    if (raw.includes('Notchcard-Key:')) {
      const del = await api
        .asApp()
        .requestJira(route`/rest/api/3/issue/${issueKey}/comment/${c.id}`, {
          method: 'DELETE',
        });
      if (del.ok || del.status === 204) {
        deletedIds.push(String(c.id));
      }
    }
  }
  return { deletedCount: deletedIds.length, deletedIds };
}
