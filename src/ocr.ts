import { createWorker, type Worker } from 'tesseract.js';
import type { ReceiptOcrProvider } from './types';

export interface OcrProgress {
  progress: number; // 0..100
  status: string;
}

const STATUS_LABELS: Record<string, string> = {
  'loading tesseract core': 'Завантаження рушія OCR...',
  'initializing tesseract': 'Ініціалізація OCR...',
  'loading language traineddata': 'Завантаження мов (UKR + ENG)...',
  'initializing api': 'Підготовка розпізнавання...',
  'recognizing text': 'Розпізнавання тексту чека...',
};

let cachedWorkerPromise: Promise<Worker> | null = null;
let progressCallback: ((info: OcrProgress) => void) | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!cachedWorkerPromise) {
    cachedWorkerPromise = createWorker(['ukr', 'eng', 'deu'], 1, {
      logger: (msg) => {
        if (!progressCallback) return;
        const pct = Math.max(0, Math.min(100, Math.round((msg.progress || 0) * 100)));
        progressCallback({
          progress: pct,
          status: STATUS_LABELS[msg.status] ?? 'Обробка зображення...',
        });
      },
    });
  }
  return cachedWorkerPromise;
}

export async function disposeOcrWorker(): Promise<void> {
  if (!cachedWorkerPromise) return;
  const worker = await cachedWorkerPromise;
  cachedWorkerPromise = null;
  await worker.terminate();
}

// Зменшує великі фото з телефону та підвищує контраст термочеків
async function preprocessReceiptImage(
  input: File | Blob | string
): Promise<File | Blob | string> {
  if (typeof document === 'undefined' || typeof input === 'string') {
    return input;
  }

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(input);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не вдалося декодувати зображення'));
      el.src = objectUrl;
    });

    const maxWidth = 1800;
    const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return input;

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    // Відтінки сірого + легке підсилення контрасту (1.35)
    const contrast = 1.35;
    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const enhanced = Math.max(0, Math.min(255, (gray - 128) * contrast + 128));
      data[i] = enhanced;
      data[i + 1] = enhanced;
      data[i + 2] = enhanced;
    }
    ctx.putImageData(imageData, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );
    return blob ?? input;
  } catch {
    return input;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export function createTesseractOcrProvider(
  onProgress?: (info: OcrProgress) => void
): ReceiptOcrProvider {
  return {
    async recognize(input) {
      progressCallback = onProgress ?? null;
      try {
        onProgress?.({ progress: 5, status: 'Підготовка зображення чека...' });
        const prepared = await preprocessReceiptImage(input);
        const worker = await getOcrWorker();
        const { data } = await worker.recognize(prepared);
        onProgress?.({ progress: 100, status: 'Готово' });
        return data.text;
      } finally {
        progressCallback = null;
      }
    },
  };
}