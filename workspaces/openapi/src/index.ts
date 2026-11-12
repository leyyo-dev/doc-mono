// The HTTP contract first, it loads @leyyo/core; then the server and the api-doc area.
import '@leyyo/common-http';
import '@leyyo/server';
import '@leyyo/doc';

import { packageGuard } from '@leyyo/core';

packageGuard.register('@leyyo/doc-openapi');

export {
  ERROR_SCHEMA,
  OPENAPI_DEFAULT_PATH,
  OPENAPI_VERSION,
  RESPONSE_SUFFIX,
  OpenApiHost,
  OpenApiProvider,
  OpenApiSetup,
  type OpenApiOptions,
  type OpenApiSetupOptions,
} from './openapi.ts';
