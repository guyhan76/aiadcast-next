// The limit applies to each original on the device. The AI request still uses reduced JPEGs.
export const detailPhotoMB = 50;
export const detailPhotoBytes = detailPhotoMB * 1024 * 1024;
export const detailPhotoSizeError = `사진 한 장은 ${detailPhotoMB}MB 이하로 올려 주세요.`;

export async function withDetailPhoto<T>(file: Blob, consume: (image: HTMLImageElement) => T): Promise<T> {
  if (file.size > detailPhotoBytes) throw Error('PHOTO_TOO_LARGE');
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(Error('PHOTO_UNREADABLE'));
      img.src = url;
    });
    return consume(img);
  } finally {
    img.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
