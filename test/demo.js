// TEST ONLY: runs Sapphire with stand-in AIs and a throwaway data folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SAPPHIRE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sapphire-demo-'));
process.env.MOCK_DELAY ||= '30';
const { startMock } = await import('./mock.js');
const { start } = await import('../server/index.js');
await startMock();
console.log((await start(Number(process.env.PORT || 4871))).open, '(test AIs, keys: test-key-1234)');
