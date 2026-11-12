// The HTTP contract first, it loads @leyyo/core; then the server and the OpenAPI provider.
import '@leyyo/common-http';
import '@leyyo/server';
import '@leyyo/doc-openapi';

import { packageGuard } from '@leyyo/core';

packageGuard.register('@leyyo/doc-swagger-ui');

export {
  SWAGGER_UI_DEFAULT_PATH,
  SwaggerUiHost,
  swaggerUi,
  type SwaggerUi,
  type SwaggerUiOptions,
} from './swagger-ui.ts';
