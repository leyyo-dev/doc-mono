// The HTTP contract first, it loads @leyyo/core; then the server and the api-doc area.
import '@leyyo/common-http';
import '@leyyo/server';
import '@leyyo/doc';

import { packageGuard } from '@leyyo/core';

packageGuard.register('@leyyo/doc-asyncapi');

export {
  ASYNCAPI_DEFAULT_PATH,
  ASYNCAPI_VERSION,
  AsyncApiHost,
  AsyncApiProvider,
  AsyncApiSetup,
  type AsyncApiArea,
  type AsyncApiOptions,
  type AsyncApiSetupOptions,
} from './asyncapi.ts';
