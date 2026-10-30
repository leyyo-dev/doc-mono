// @leyyo/server first: it loads @leyyo/core and the HTTP contract; @leyyo/doc the api-doc area.
import '@leyyo/server';
import '@leyyo/doc';

import { packageGuard } from '@leyyo/core';

packageGuard.register('@leyyo/doc-openapi');

export {
  ERROR_SCHEMA,
  OPENAPI_VERSION,
  OpenApiHost,
  OpenApiProvider,
  OpenApiSetup,
  PAGINATION_SCHEMA,
  type OpenApiOptions,
  type OpenApiSetupOptions,
} from './openapi.ts';
