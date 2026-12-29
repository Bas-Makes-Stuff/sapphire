// Runs the app's server on a fixed port for development.
import { start } from './index.js';

const { open } = await start(Number(process.env.PORT || 4870));
console.log(`Open Sapphire at ${open}`);
