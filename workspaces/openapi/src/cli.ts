// The CLI entry of @leyyo/doc-openapi: `leyyo openapi [--out <file>] [--context-path <path>]`,
// run by the leyyo CLI in a process of its own in the project's folder (the leyyo rule prd.4.2).
// It loads the built controllers and writes the document the server would serve.
import { apiDocCli } from '@leyyo/doc';
import { MemoryHttpProvider } from '@leyyo/server';
import { OpenApiProvider } from './index.ts';

const request = apiDocCli.request();
const contextPath = apiDocCli.flag(request, 'context-path');
if (contextPath !== undefined) {
  // The paths are written below the context path of the server, as it serves them.
  MemoryHttpProvider.create().http({ contextPath }).attach();
}
await apiDocCli.load(request, ['controller']);
const provider = OpenApiProvider.create().doc(apiDocCli.docOptions(request)).attach();
apiDocCli.write(request, provider.document());
