import { api } from './api';
import { type Group, type Split, groupUpdate, normGroup } from './feed';
import type { FFGroup, One } from './firefly';

/* ================= Saving a change to a transaction that came from a list =================
   A list filtered by category, budget, tag, bill, payee or search only holds the parts of a split that match, and Firefly
   deletes every part a save leaves out. So the whole transaction is read right before it is saved, and the change is
   applied to that. The edit form does the same (features/txform.ts loads the transaction it opens). */
// Resolves to the transaction as it was before the save, or null when patch changed none of its parts (nothing is sent).
export async function saveParts(id: string, patch: (s: Split) => Record<string, unknown> | null | undefined, extra: Record<string, unknown> = {}): Promise<Group | null> {
  const g = normGroup((await api<One<FFGroup>>('/transactions/' + id, { fresh: true })).data);
  let changed = false;
  const body = groupUpdate(g, s => { const p = patch(s); if (p) changed = true; return p; }, extra);
  if (!changed) return null;
  await api('/transactions/' + id, { method: 'PUT', body });
  return g;
}
