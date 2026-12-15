// @agnti/server: the Record role.
export { RecordStore, toFtsQuery } from "./record/record.ts";
export type {
  Item, Hit, Source, SaveInput, SourceInput, SearchOptions, RecordOptions,
  Kind, Origin, SourceKind, Life,
} from "./record/record.ts";
export { TABLES } from "./record/schema.ts";
export const part = "server";
