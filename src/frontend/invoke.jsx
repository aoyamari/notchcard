import { invoke as bridgeInvoke } from '@forge/bridge';

// Resolver failures arrive as normal replies, unlike transport errors.
export async function invoke(action, payload) {
  const res = await bridgeInvoke(action, payload);
  if (!res || res.ok === false || res.conflict || res.error) {
    const detail = res?.error?.message || res?.error || res?.message || 'Please refresh and try again.';
    const conflict = res?.conflict ? 'Conflict: the card has changed. ' : '';
    throw new Error(`${conflict}${res?.code ? `${res.code}: ` : ''}${detail}`);
  }
  return res;
}
