import './guard.ts';

export {
  DOC_CATEGORY,
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- kept exported until 3.0 (doc-152)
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
  DEPRECATED_VALUES_KEYWORD,
  JSON_SCHEMA_DIALECT,
  SchemaBuilder,
  schemaOf,
  STATE_MACHINES_KEYWORD,
  type FieldSchema,
  type JsonSchema,
  type SchemaBuilderOptions,
} from './schema.ts';
export {
  SampleBuilder,
  sampleOf,
  type SampleBuilderOptions,
  type SampleOfOptions,
} from './sample.ts';
export { apiDocHub, type ApiDocHub, type DeclaredApiDoc } from './api-doc-hub.ts';
export { apiDocCli, type ApiDocCli, type CliDefinition, type CliRequest } from './api-doc-cli.ts';
export { ApiDocConfig } from './api-doc.config.ts';
export {
  apiDocServing,
  type ApiDocBuild,
  type ApiDocPrepare,
  type ApiDocReply,
  type ApiDocRoute,
  type ApiDocServing,
  type ApiDocViewer,
  type ApiDocViewerFile,
} from './serving.ts';
