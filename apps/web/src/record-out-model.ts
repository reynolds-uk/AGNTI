// The quiet block at the foot of System's Status page: how to take the whole record out as plain files.
import { guide } from "./guide.ts";

export const RECORD_OUT_TITLE = "Your notes are yours to take";

export const RECORD_OUT_LEAD =
  "All of it comes out as plain files, or as notes. Run this in AGNTI's folder, on the computer it runs on.";

export const RECORD_OUT_CONFIDENTIAL =
  "Confidential notes are left out, unless you add --include-confidential.";

export const RECORD_OUT_COMMAND =
  "AGNTI_DATA_DIR=<data folder> node apps/server/src/record/export-all-cli.ts --to <folder> [--as notes] [--include-confidential]";

export const RECORD_OUT_DOCS_HREF = guide("export");
export const RECORD_OUT_DOCS_LABEL = "How to take everything out";
