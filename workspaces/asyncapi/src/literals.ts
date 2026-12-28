// The literals of the package get their FQNs here (the literal files hold only their
// lists): their texts are under these FQNs, and they are `literal` stereotypes.
import { defineLiteral } from '@leyyo/core';
import { AsyncApiAreaItems } from './asyncapi-area.ts';
import { FQN } from './leyyo/namespace.ts';

defineLiteral(AsyncApiAreaItems, FQN.of('AsyncApiArea'));
