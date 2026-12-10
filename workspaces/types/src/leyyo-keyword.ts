/**
 * The one custom keyword leyyo writes in JSON Schema, OpenAPI and AsyncAPI: an open object whose
 * camelCase properties say what the standard keywords cannot (`rules`, `pipes`, `relation`,
 * `filter`, `stateMachine`, `stateMachines`, `deprecatedValues`, `widget`, `group`,
 * `messageType`, ...). An unknown keyword is an annotation in JSON Schema 2020-12 and an `x-`
 * extension in OpenAPI 3.1 and AsyncAPI 3.0, so readers that do not know it ignore it.
 * @see JSON Schema 2020-12
 * @see OpenAPI 3.1 4.9
 * @see AsyncAPI 3.0 Specification Extensions
 */
export const LEYYO_KEYWORD = 'x-leyyo';
