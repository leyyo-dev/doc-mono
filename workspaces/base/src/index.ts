import './guard.ts';
import './literals.ts';

export {
  DOC_CATEGORY,
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- kept exported until 3.0 (doc-152)
  Deprecated,
  Description,
  docOf,
  Example,
  Summary,
  Tag,
  Widget,
  type DocInfo,
  type FieldWidget,
  type FormWidget,
  type WidgetOptions,
} from './decorators.ts';
export { FormLayoutItems, type FormLayout } from './form-layout.ts';
export { WidgetTypeItems, type WidgetType } from './widget-type.ts';
export { LEYYO_KEYWORD, leyyoKeyword, type LeyyoKeyword } from './leyyo-keyword.ts';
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
