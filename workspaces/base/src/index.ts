// @leyyo/core first: it loads the Symbol.metadata polyfill the decorators below need.
import { packageGuard } from '@leyyo/core';

packageGuard.register('@leyyo/doc');

export {
  DOC_CATEGORY,
  Deprecated,
  Description,
  docOf,
  Example,
  Summary,
  Tag,
  type DocInfo,
} from './decorators.ts';
export {
  ApiDocProvider,
  ApiDocSetup,
  type ApiDocOptions,
  type ApiDocSetupOptions,
} from './provider.ts';
export {
  JSON_SCHEMA_DIALECT,
  SchemaBuilder,
  schemaOf,
  type FieldSchema,
  type JsonSchema,
  type SchemaBuilderOptions,
} from './schema.ts';
export { SampleBuilder, type SampleBuilderOptions } from './sample.ts';
export { apiDocHub, type ApiDocHub, type DeclaredApiDoc } from './api-doc-hub.ts';
export { apiDocCli, type ApiDocCli, type CliDefinition, type CliRequest } from './api-doc-cli.ts';
