export async function loadCover(file: File): Promise<HTMLImageElement> {
  if (file.size > 20 * 1024 * 1024)
    throw new Error("请选择不超过 20 MB 的图片");
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const magic = String.fromCharCode(...bytes);
  if (
    !magic.startsWith("\xff\xd8\xff") &&
    !magic.startsWith("\x89PNG\r\n\x1a\n") &&
    !(magic.startsWith("RIFF") && magic.slice(8) === "WEBP")
  ) {
    throw new Error("请选择 JPG、PNG 或 WebP 图片");
  }
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
  } catch {
    throw new Error("无法读取图片，请重新选择");
  } finally {
    URL.revokeObjectURL(image.src);
  }
  if (image.naturalWidth * image.naturalHeight > 40_000_000) {
    throw new Error("图片分辨率过高，请先缩小到 4000 万像素以内");
  }
  return image;
}

// x and y are the desired crop centre in source pixels.
export function cropRect(
  image: HTMLImageElement,
  zoom: number,
  x = image.naturalWidth / 2,
  y = image.naturalHeight / 2,
) {
  const width =
    Math.min(image.naturalWidth, (image.naturalHeight * 16) / 9) / zoom;
  const height = (width * 9) / 16;
  return {
    left: Math.max(0, Math.min(image.naturalWidth - width, x - width / 2)),
    top: Math.max(0, Math.min(image.naturalHeight - height, y - height / 2)),
    width,
    height,
    zoom,
  };
}

export function encodeCover(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob?.type === "image/jpeg" && blob.size) resolve(blob);
        else reject(new Error("封面生成失败，请更换图片"));
      },
      "image/jpeg",
      0.92,
    );
  });
}
