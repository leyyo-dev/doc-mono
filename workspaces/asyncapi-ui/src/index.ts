// The HTTP contract first, it loads @leyyo/core; then the server and the AsyncAPI provider.
import '@leyyo/common-http';
import '@leyyo/server';
import '@leyyo/doc-asyncapi';

import { packageGuard } from '@leyyo/core';

packageGuard.register('@leyyo/doc-asyncapi-ui');

export {
  ASYNCAPI_UI_DEFAULT_PATH,
  AsyncApiUiHost,
  asyncApiUi,
  type AsyncApiUi,
  type AsyncApiUiOptions,
} from './asyncapi-ui.ts';
