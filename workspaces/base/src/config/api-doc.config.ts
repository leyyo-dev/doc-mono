import { Config, Field } from '@leyyo/core';
import { FQN } from '../leyyo/namespace.ts';

/** How the API documents and their viewers are served (`API_DOC_*`); read when the routes are added. */
@Config(FQN, { prefix: 'API_DOC' })
export class ApiDocConfig {
  /**
   * Whether the documents and the viewers (Swagger UI, the AsyncAPI viewer) are served by the HTTP
   * server (`API_DOC_IS_SERVED`). When left out, only on a developer machine (`IS_LOCAL`) or in
   * `development` (`DEPLOY_ENV`); off everywhere else, where a document with a path is still
   * built (`document()`, the CLI) but not served.
   */
  @Field('boolean | undefined')
  isServed: boolean | undefined;
}
