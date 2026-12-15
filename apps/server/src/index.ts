// @agnti/server: the Record role.
export { RecordStore, toFtsQuery } from "./record/record.ts";
export type {
  Item, Hit, Source, SaveInput, SourceInput, SearchOptions, RecordOptions,
  Kind, Origin, SourceKind, Life,
} from "./record/record.ts";
export { TABLES } from "./record/schema.ts";
export const part = "server";
export { buildContext, CONTEXT_HEADER } from "./record/context.ts";
export type { ContextPack, ContextSource } from "./record/context.ts";
export { startServer, assertOutsideRepository, checkOrigins } from "./http/server.ts";
export type { ServerOptions, Running } from "./http/server.ts";
