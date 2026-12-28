// The CLI entry of @leyyo/doc, run by the leyyo CLI in a process of its own in the project's folder
// (the leyyo rule prd.4.2). It loads the built DTOs and writes what others read of them:
// `leyyo ui [--check] [--out <folder>]` their UI descriptors (`uiOf`) where front ends take them
// from, `leyyo schemas [--out <file>]` their JSON Schemas (`schemaOf`), which `leyyo sync schemas`
// registers with a server.
import { apiDocCli } from './api-doc-cli.ts';
import { schemaDocument } from './schema-document.ts';
import { uiFiles } from './ui-files.ts';

const request = apiDocCli.request();
await (request.command === 'schemas' ? schemaDocument : uiFiles).run(request);
