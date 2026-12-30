import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { createSHA1 } from 'hash-wasm';

const HASH_CHUNK_SIZE = 5 * 1024 * 1024;

type WasmHasher = Awaited<ReturnType<typeof createSHA1>>;

let cachedWasmHasherPromise: Promise<WasmHasher> | undefined;

const getWasmHasher = (): Promise<WasmHasher> => {
  cachedWasmHasherPromise ??= createSHA1().catch((error) => {
    cachedWasmHasherPromise = undefined;
    throw error;
  });
  return cachedWasmHasherPromise;
};

export async function hashFileWasm(file: File): Promise<string> {
  const sha1Hasher = await getWasmHasher();
  const hasher = sha1Hasher.init();

  for (let offset = 0; offset < file.size; offset += HASH_CHUNK_SIZE) {
    const slice = file.slice(offset, Math.min(offset + HASH_CHUNK_SIZE, file.size));
    const buffer = await slice.arrayBuffer();
    hasher.update(new Uint8Array(buffer));
  }

  return hasher.digest();
}

export async function hashFileJs(file: File): Promise<string> {
  const hasher = sha1.create();

  for (let offset = 0; offset < file.size; offset += HASH_CHUNK_SIZE) {
    const slice = file.slice(offset, Math.min(offset + HASH_CHUNK_SIZE, file.size));
    const buffer = await slice.arrayBuffer();
    hasher.update(new Uint8Array(buffer));
  }

  return bytesToHex(hasher.digest());
}

export async function hashFile(file: File): Promise<string> {
  try {
    return await hashFileWasm(file);
  } catch {
    return hashFileJs(file);
  }
}

type HashWorkerRequest = File | { id: number; file: File };

addEventListener('message', (event: MessageEvent<HashWorkerRequest>) => {
  const payload = event.data;
  const isEnvelope = !(payload instanceof File) && typeof payload === 'object' && payload !== null && 'file' in payload;
  const targetFile = isEnvelope ? payload.file : payload;
  const requestId = isEnvelope ? payload.id : undefined;

  void hashFile(targetFile)
    .then((result) => postMessage(requestId === undefined ? { result } : { id: requestId, result }))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      postMessage(requestId === undefined ? { error: message } : { id: requestId, error: message });
    });
});
