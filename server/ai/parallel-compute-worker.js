import { parentPort, workerData } from 'node:worker_threads';
import crypto from 'node:crypto';

const iterations = workerData.iterations;
let digest = workerData.seed;
for (let i = 0; i < iterations; i += 1) {
  digest = crypto.createHash('sha256').update(digest).update(String(i)).digest('hex');
}
parentPort.postMessage({ digest, iterations });
