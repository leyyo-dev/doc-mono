// The CLI entry of @leyyo/doc-asyncapi: `leyyo asyncapi [--out <file>]`, run by the leyyo CLI in
// a process of its own in the project's folder (the leyyo rule prd.4.2). It loads the built
// senders and readers of the messaging areas and the WebSocket controllers, and writes the
// document the server would serve.
import { apiDocCli } from '@leyyo/doc';
import { AsyncApiProvider } from './index.ts';

const KINDS = [
  'listener',
  'producer',
  'worker',
  'dispatcher',
  'subscriber',
  'publisher',
  'mqtt-subscriber',
  'mqtt-publisher',
  'ws-controller',
];

const request = apiDocCli.request();
await apiDocCli.load(request, KINDS);
// The groups start with the project's service (its package name without the scope).
const service = request.project.name?.replace(/^@[^/]+\//, '');
const provider = AsyncApiProvider.create()
  .doc(apiDocCli.docOptions(request))
  .asyncapi(service === undefined ? {} : { service })
  .attach();
apiDocCli.write(request, provider.document());
