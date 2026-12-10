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

defineLiteral(FormLayoutItems, 'leyyo.doc.FormLayout');
defineLiteral(WidgetTypeItems, 'leyyo.doc.WidgetType');
defineLiteral(UiModeItems, 'leyyo.doc.UiMode');
defineLiteral(UiAccessItems, 'leyyo.doc.UiAccess');
defineLiteral(CardSlotItems, 'leyyo.doc.CardSlot');
