# Changelog

## 2.0.66 (2026-12-30)

doc: needs doc-types 2.0.17, which has the names of the added widgets

## 2.0.65 (2026-12-30)

doc: widgetTypes.define, a widget of an application's own, and fallbackWidget in the UI descriptor (doc-t264 to doc-t267)

## 2.0.64 (2026-12-28)

leyyo sync schema replaces leyyo schemas; the CLI entries follow contract 1 of the CLI

## 2.0.63 (2026-12-28)

leyyo schemas writes the JSON Schemas of the DTOs and entities; schemaOf takes the side

## 2.0.62 (2026-12-28)

leyyo build and leyyo extract in place of the build chain and leyyo gen (cli-1087)

## 2.0.61 (2026-12-28)

the names of the core and of caller-geo (common-2286); leyyo extract in the hints (cli-1087)

## 2.0.60 (2026-12-28)

the leyyo files stand in src/leyyo/ and names are FQN.of (fil.2); the system files are the ones every repository shares (tol.3.1); every lint rule of leyyo is on

## 2.0.58 (2026-12-25)

doc: a time zone of @leyyo/core takes the widget time-zone (doc-t259)

## 2.0.57 (2026-12-25)

doc: a text a leyyo rule checks takes the widget of the rule; a password is never shown (doc-t259)

## 2.0.56 (2026-12-25)

doc: utility types and inherited fields of the DTOs in the API document

## 2.0.53 (2026-12-23)

a provider attached after the host mounted joins (ws, grpc) or is refused with a named error (api-doc) (record-39)

## 2.0.52 (2026-12-23)

doc: the viewers list their files in leyyo.bundleFiles and the fix of viewer.not-installed names it (common-1550)

## 2.0.51 (2026-12-16)

API documents load their lazy classes first: prepare(), the AsyncAPI readers and the hub declaration (doc-146)

## 2.0.50 (2026-12-16)

API documents name the pages that show them (doc-150)

## 2.0.49 (2026-12-16)

Class rules of a DTO in its schema; a whole-class body is a $ref (doc-8, doc-132)

## 2.0.48 (2026-12-16)

Remove @leyyo/doc's own Deprecated; core's marks the documents (doc-152)

## 2.0.47 (2026-12-14)

The CLI entry reads its request from its first argument, not process.env (template-3)

## 2.0.46 (2026-12-11)

doc: @Widget({ isDerived }) for a field the backend computes: shown only in view and the list

## 2.0.45 (2026-12-11)

doc: the fiscal-wide widget (selected, country); doc: -wide widget types

## 2.0.44 (2026-12-11)

doc: a @ServerSet field is readOnly, so a request schema leaves it out

## 2.0.43 (2026-12-10)

doc: fileFields of a wrapped file in the UI descriptor (doc-209)

## 2.0.42 (2026-12-10)

doc: value types, deprecated values and descriptions in the UI descriptor (doc-201, doc-205, doc-206)

## 2.0.41 (2026-12-10)

doc: rules, pipes and typed widget options in the UI descriptor (doc-200, doc-207)

## 2.0.40 (2026-12-10)

doc: the peer range of doc-types covers UiRelation

## 2.0.39 (2026-12-10)

doc: relations, kept fields and conditional fields in the UI descriptor (doc-202, doc-204)

## 2.0.38 (2026-12-10)

doc: the transitions of a field in the UI descriptor (doc-203)

## 2.0.37 (2026-12-10)

doc: the default of a field in the UI descriptor, from its default pipes or a fixed initializer (doc-199)

## 2.0.36 (2026-12-10)

doc: designer overlays and the widget choices of a field in the UI descriptor

## 2.0.35 (2026-12-10)

doc: UI descriptor modes, card places, placeholder and nested sections; @Widget texts are true flags

## 2.0.34 (2026-12-10)

doc: leyyo ui warns about the export only for a published package

## 2.0.33 (2026-12-10)

doc: leyyo ui writes the UI descriptors of the DTOs

## 2.0.32 (2026-12-10)

doc: uiOf, the UI descriptor of a DTO (doc-types: its types)

## 2.0.31 (2026-12-10)

doc-types: the browser-safe types of x-leyyo, widgets and form layouts; doc re-exports them

## 2.0.30 (2026-12-10)

doc: WidgetType follows the approved widget catalog

## 2.0.29 (2026-12-10)

doc: widget names are a literal (WidgetType), with multi-money

## 2.0.28 (2026-12-10)

doc: one custom keyword x-leyyo (rules, pipes, pii, deprecatedValues, widget, ...), @Widget for fields and forms
