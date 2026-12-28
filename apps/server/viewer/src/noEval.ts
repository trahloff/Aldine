// Imported before everything that uses zod (the MCP App bridge does): zod
// tries whether eval is allowed, and the page's policy forbids it. It went on
// without, but browsers report each try. From zod/v4/core: bundled, the config()
// of 'zod' runs before the module it belongs to, and the page stays empty.
import { config } from 'zod/v4/core';

config({ jitless: true });
