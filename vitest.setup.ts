import { vitestKit } from '@leyyo/test/vitest';

// Test workers write nothing to stdout. The default log writer of leyyo/core writes there, and
// Vitest captures only console output, not stdout; its own reports come from the main process,
// so they are not affected. Tests of a writer give it a stream of their own.
process.stdout.write = () => true;

// Every test file gets a temp folder of its own as `os.tmpdir()` (it reads TMPDIR at each call),
// so the folders its tests make (`testKit.tempFolder`, the fake servers) are inside it, and it is
// removed with all of them when the file ends; a run cut short leaves its folder, swept a day later
// (`vitestKit.useTempRoot` of @leyyo/test).
vitestKit.useTempRoot(import.meta.url);

// The documents and viewers are served only in `development` unless API_DOC_IS_SERVED says so,
// and Vitest runs with NODE_ENV=test; the serving tests turn it on, the tests of the default
// load a config of their own.
process.env['API_DOC_IS_SERVED'] = 'true';
