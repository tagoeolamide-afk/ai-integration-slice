/**
 * User-facing wording for work in progress and failures that are on our side.
 * The UI never shows attempt counts, model names or provider errors; those stay in the
 * server logs and the receipt_attempts table for us.
 */

import { config } from "@config";

/** Processing that has run this long AND is on a retry gets the "issue on our end" notice. */
export const DELAY_NOTICE_MS = config.ui.delayNoticeMs;

export const DELAY_NOTICE = "There was an issue on our end. Please hold on a few minutes while we sort it out.";

export const OUR_SIDE_RECEIPT =
  "Something went wrong on our end, so we couldn’t read this receipt. It isn’t a problem with your file.";

export const OUR_SIDE_SUMMARY = "Something went wrong on our end while writing the summary.";
