// The CLI entry of @leyyo/doc, run by the leyyo CLI in a process of its own in the project's folder
// (the leyyo rules prd.4.2 and cli.4). It loads the built DTOs: `leyyo ui [--check] [--out <path>]`
// writes their UI descriptors (`uiOf`) where front ends take them from, and the kind `schema` of
// `leyyo sync` makes their JSON Schemas (`schemaOf`), which the CLI registers or writes to a file.
import { apiDocCli } from './api-doc-cli.ts';
import { schemaDocument } from './schema-document.ts';
import { uiFiles } from './ui-files.ts';

const request = apiDocCli.request();
await (request.kind === 'schema' && request.result !== undefined
  ? schemaDocument.run({ ...request, result: request.result })
  : uiFiles.run(request));
