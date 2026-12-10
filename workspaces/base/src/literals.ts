// The literals of the package get their FQNs here (the literal files hold only their
// lists): their texts are under these FQNs, and they are `literal` stereotypes.
import { defineLiteral } from '@leyyo/core';
import { FormLayoutItems } from './form-layout.ts';
import { WidgetTypeItems } from './widget-type.ts';

defineLiteral(FormLayoutItems, 'leyyo.doc.FormLayout');
defineLiteral(WidgetTypeItems, 'leyyo.doc.WidgetType');
