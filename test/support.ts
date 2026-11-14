// Helpers the tests of every workspace share; each test file imports what it needs.
import { onTestFinished } from 'vitest';
import type { AnyClass, Lifecycle } from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';

/** Starts a lifecycle of `classes`; it stops when the test finishes, also when it fails. */
export async function startLifecycle(classes: readonly AnyClass[]): Promise<Lifecycle> {
  const lifecycle = testTool.lifecycle(classes);
  onTestFinished(async () => {
    await lifecycle.stop();
  });
  await lifecycle.start();
  return lifecycle;
}
