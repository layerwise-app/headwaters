// Photos are drawn again at a smaller size before they leave the device.
// Drawing keeps only the picture: place, camera, and time never go along.

import { config } from '~/config';

export type ReadyPhoto = { blob: Blob; width: number; height: number };

export async function preparePhoto(file: File, side: number = config.limits.photoSide): Promise<ReadyPhoto> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPEG, PNG, or WebP photo.');
  if (file.size > config.limits.photoBytes) throw new Error('Photos can be up to 10 MB.');
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This file could not be opened as a photo. Try saving it again first.');
  }
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not read the photo.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  image.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  if (!blob) throw new Error('This browser could not read the photo.');
  return { blob, width, height };
}
