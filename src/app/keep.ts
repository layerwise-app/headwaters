// Moves a family from this browser into an account. Safe to run again: the
// family keeps its ID, and photos that already went up are skipped.

import { addOp, editOp } from '~/domain/changes';
import { TABLES, newId, type Op } from '~/domain/types';
import { fetchFamily, sendChange, sendPhoto, startFamily } from '~/server/functions';
import { clearLocal, readLocal } from './local';

export type KeepResult = { familyId: string; lostPhotos: number } | null;

export async function keepLocalFamily(onStep?: (text: string) => void): Promise<KeepResult> {
  const local = await readLocal();
  if (!local || !local.family.person.length) return null;
  const { family, me } = local;
  const ops: Op[] = TABLES.flatMap((table) => family[table].map((row) => addOp(table, (table === 'photo' && (row as { file: string }).file.startsWith('data:') ? { ...row, file: 'missing:photo' } : row) as never)));
  onStep?.('Saving your river…');
  const reply = await startFamily({ data: { id: family.id, name: family.name, ops: JSON.stringify(ops), personId: me } });
  if (!reply.ok) throw new Error(reply.message);
  const familyId = reply.data.id;
  const saved = await fetchFamily({ data: { familyId } });
  if (!saved.ok) throw new Error(saved.message);
  const photos = family.photo.filter((photo) => photo.file.startsWith('data:') && saved.data.family.photo.some((row) => row.id === photo.id && row.file.startsWith('missing:')));
  let lostPhotos = 0;
  for (const [n, photo] of photos.entries()) {
    onStep?.(`Sending photo ${n + 1} of ${photos.length}…`);
    try {
      const form = new FormData();
      form.set('familyId', familyId);
      form.set('file', new File([await (await fetch(photo.file)).blob()], 'photo', { type: photo.file.slice(5, photo.file.indexOf(';')) }));
      const sent = await sendPhoto({ data: form });
      if (!sent.ok) throw new Error(sent.message);
      const row = saved.data.family.photo.find((item) => item.id === photo.id)!;
      const op = editOp('photo', row, { file: sent.data.key });
      const change = await sendChange({ data: { familyId, id: newId(), summary: 'Brought a photo along', ops: JSON.stringify(op ? [op] : []) } });
      if (!change.ok || !change.data.saved) throw new Error('not saved');
    } catch {
      lostPhotos += 1;
    }
  }
  // Only forget the browser's copy once everything in it is safe.
  if (!lostPhotos) await clearLocal();
  return { familyId, lostPhotos };
}
