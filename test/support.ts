// Helpers the tests of every workspace share; each test file imports what it needs.
import { onTestFinished } from 'vitest';
import { Container, DeveloperError, Lifecycle, Registry, type AnyClass } from '@leyyo/core';

/**
 * The code of the developer error `call` throws: the text of any other value it throws, or
 * `undefined` when it throws nothing.
 */
export function codeOf(call: () => unknown): string | undefined {
  try {
    call();
  } catch (e) {
    return e instanceof DeveloperError ? e.code : String(e);
  }
  return undefined;
}

/** Starts a lifecycle of `classes`; it stops when the test finishes, also when it fails. */
export async function startLifecycle(classes: readonly AnyClass[]): Promise<Lifecycle> {
  const lifecycle = new Lifecycle({
    container: new Container({ classes: [...classes] }),
    registry: new Registry(),
  });
  onTestFinished(async () => {
    await lifecycle.stop();
  });
  await lifecycle.start();
  return lifecycle;
}
