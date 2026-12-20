import { prepareZXingModule } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { decode } from './decode';

// Servi par l'application : aucun appel à jsDelivr.
void prepareZXingModule({ overrides: { locateFile: () => wasmUrl }, fireImmediately: true });

onmessage = async (e: MessageEvent<{ id: number; image: ImageData; thorough: boolean }>) => {
  const { id, image, thorough } = e.data;
  try {
    postMessage({ id, results: await decode(image, thorough) });
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};
