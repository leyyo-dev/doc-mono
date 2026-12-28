// The literals of the package and of @leyyo/doc-types get their FQNs here (the literal files hold only their
// lists): their texts are under these FQNs, and they are `literal` stereotypes.
import { defineLiteral } from '@leyyo/core';
import {
  CardSlotItems,
  FormLayoutItems,
  UiAccessItems,
  UiModeItems,
  WidgetTypeItems,
} from '@leyyo/doc-types';
import { FQN } from './leyyo/namespace.ts';

defineLiteral(FormLayoutItems, FQN.of('FormLayout'));
defineLiteral(WidgetTypeItems, FQN.of('WidgetType'));
defineLiteral(UiModeItems, FQN.of('UiMode'));
defineLiteral(UiAccessItems, FQN.of('UiAccess'));
defineLiteral(CardSlotItems, FQN.of('CardSlot'));
