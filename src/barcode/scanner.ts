import type { Decoded } from './decode';

type Reply = { id: number; results?: Decoded[]; error?: string };

let worker: Worker | undefined;
let seq = 0;
const pending = new Map<number, { resolve(r: Decoded[]): void; reject(e: Error): void }>();

function send(image: ImageData, thorough: boolean): Promise<Decoded[]> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Reply>) => {
      const p = pending.get(e.data.id);
      pending.delete(e.data.id);
      if (e.data.results) p?.resolve(e.data.results);
      else p?.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || 'Décodeur indisponible'));
      pending.clear();
      worker?.terminate();
      worker = undefined;
    };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage({ id, image, thorough }, [image.data.buffer]);
  });
}

/** Lecture approfondie d'une image déjà prête. */
export const read = (image: ImageData): Promise<Decoded[]> => send(image, true);

const canvas = document.createElement('canvas');
function grab(src: CanvasImageSource, w: number, h: number, max: number): ImageData {
  const k = Math.min(1, max / Math.max(w, h));
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export async function scanPhoto(file: Blob): Promise<Decoded[]> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); // respecte l'orientation EXIF
    img.src = url;
    await img.decode();
    return await send(grab(img, img.naturalWidth, img.naturalHeight, 2000), true);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const FRAME_MS = 125; // environ 8 images/s

/** Résout après deux lectures consécutives identiques, ou rejette si le signal est interrompu. */
export async function scanCamera(video: HTMLVideoElement, signal: AbortSignal): Promise<Decoded> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  try {
    signal.throwIfAborted();
    video.srcObject = stream;
    await video.play();
    let last: Decoded | undefined;
    for (;;) {
      signal.throwIfAborted();
      const t = performance.now();
      if (video.videoWidth) {
        const [hit] = await send(grab(video, video.videoWidth, video.videoHeight, 1280), false);
        if (hit) {
          if (last && same(last, hit)) {
            signal.throwIfAborted();
            return hit;
          }
          last = hit;
        }
      }
      await new Promise((r) => setTimeout(r, Math.max(0, FRAME_MS - (performance.now() - t))));
    }
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  }
}

const same = (a: Decoded, b: Decoded): boolean =>
  a.rawFormat === b.rawFormat && a.payload === b.payload && a.payloadEncoding === b.payloadEncoding && a.isGS1 === b.isGS1;
