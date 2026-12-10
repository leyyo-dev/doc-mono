// The CLI entry of @leyyo/doc: `leyyo ui [--check] [--out <folder>]`, run by the leyyo CLI in a
// process of its own in the project's folder (the leyyo rule prd.4.2). It loads the built DTOs
// and writes their UI descriptors (`uiOf`) where front ends take them from.
import { apiDocCli } from './api-doc-cli.ts';
import { uiFiles } from './ui-files.ts';

const request = apiDocCli.request();
await uiFiles.run(request);
