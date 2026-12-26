import { config } from '~/config';
import { getStorageErrorCode } from '~/lib/storage';
import { AppError, type Actor, type Context } from './context';
import { getFamily, loadFamily, readerFamily, requireRole } from './families';
import { findAsk } from './people';
import { sniffImage, stripMetadata } from './image';

/** Stores 1 photo and returns its key. The photo row is saved as a change. */
export async function uploadPhoto(context: Context, actor: Actor | null, familyId: string, file: File) {
  await requireRole(context.db, actor, familyId, 'relative');
  if (!config.features.photos) throw new AppError('Photos are switched off.', 'not-allowed');
  if (file.size > config.limits.photoBytes) throw new AppError('Photos can be up to 10 MB.', 'limit');
  const raw = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(raw);
  if (!type) throw new AppError('Use a JPEG, PNG, or WebP photo.');
  let bytes: Uint8Array;
  try {
    bytes = stripMetadata(raw, type);
  } catch {
    throw new AppError('This photo looks damaged. Try saving it again first.');
  }
  const key = `families/${familyId}/${crypto.randomUUID()}.${type.slice(6).replace('jpeg', 'jpg')}`;
  try {
    await context.storage.put(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { contentType: type });
  } catch (error) {
    const code = getStorageErrorCode(error);
    if (code === 'StorageQuotaExceeded') throw new AppError('Photo storage is full. Remove some photos and try again.', 'limit');
    if (code === 'FileTooLarge') throw new AppError('Photos can be up to 10 MB.', 'limit');
    throw error;
  }
  return { key };
}

export type PhotoPass = { reader?: string; ask?: string };

/** Finds a photo's file for someone who may see it, or returns null. */
export async function photoFile(context: Context, actor: Actor | null, familyId: string, photoId: string, pass: PhotoPass) {
  let key = '';
  if (pass.reader) {
    // Photos with a living person in them aren't in this view at all.
    const view = await readerFamily(context, pass.reader).catch(() => null);
    key = view?.family.photo.find((photo) => photo.id === photoId)?.file ?? '';
  } else if (pass.ask) {
    const ask = await findAsk(context, pass.ask);
    if (ask?.questions.some((question) => question.photoId === photoId)) {
      key = (await loadFamily(context.db, ask.familyId)).family.photo.find((photo) => photo.id === photoId)?.file ?? '';
    }
  } else {
    const view = await getFamily(context, actor, familyId).catch(() => null);
    key = view?.family.photo.find((photo) => photo.id === photoId)?.file ?? '';
  }
  return key.startsWith('families/') ? context.storage.get(key) : null;
}
