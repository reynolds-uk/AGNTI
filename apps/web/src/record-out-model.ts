// The quiet block at the foot of System's Status page: how to take the whole record out as plain files.
export const RECORD_OUT_TITLE = "Your record is yours to take";

export const RECORD_OUT_LEAD =
  "The whole record comes out as plain files, or as notes. Run the command from the repository root on the machine that holds the record.";

export const RECORD_OUT_CONFIDENTIAL =
  "Confidential items are left out unless the command asks for them with --include-confidential.";

export const RECORD_OUT_COMMAND =
  "AGNTI_DATA_DIR=<data folder> node apps/server/src/record/export-all-cli.ts --to <folder> [--as notes] [--include-confidential]";

export const RECORD_OUT_DOCS_HREF = "/run/export/";
export const RECORD_OUT_DOCS_LABEL = "How to take your record out";
