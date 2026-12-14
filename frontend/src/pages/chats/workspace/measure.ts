import { currentProfile } from '../../../lib/profileScope';

const empty = { eligible:0, rejected:0, rendered:0, interacted:0 };
type Stage = keyof typeof empty;
const key = (profile:string) => `astra.cards.v1:${encodeURIComponent(profile)}`;
const seen = new Set<string>();
export function counts(profile=currentProfile) {
  const result = {...empty};
  try {
    const stored = JSON.parse(localStorage.getItem(key(profile)) ?? '{}');
    for (const stage of Object.keys(empty) as Stage[]) {
      if (Number.isSafeInteger(stored?.[stage]) && stored[stage]>=0) result[stage]=stored[stage];
    }
  } catch { /* Privacy mode: no persistent metrics. */ }
  return result;
}
// Deduplicate remounts in this document. Persist only four aggregate counts.
export function record(stage:Stage,id:string) {
  const token = `${stage}:${id}`;
  if (seen.has(token)) return;
  if (seen.size>=10000) seen.delete(seen.values().next().value!);
  seen.add(token);
  const data=counts(); data[stage]++;
  try { localStorage.setItem(key(currentProfile), JSON.stringify(data)); } catch { /* optional */ }
}
