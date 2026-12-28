import type { Brief } from '../brief/morning.ts';
import { gateNotice } from './notice-rules.ts';
import type { NoticeGateOptions } from './notice-rules.ts';

export function briefPushText(b: Brief): { title: string; body: string } {
  const title = 'Your morning brief';
  const parts: string[] = [];
  let more = 0;

  for (const section of b.sections) {
    const count = section.lines.length;
    if (count === 0) continue;

    switch (section.title) {
      case 'Needs your yes':
        parts.push(`${count} need your yes`);
        break;
      case 'Finished since yesterday':
        parts.push(`${count} finished`);
        break;
      case 'Due today':
        parts.push(`${count} due today`);
        break;
      case 'Overdue':
        parts.push(`${count} overdue`);
        break;
      default:
        more += count;
        break;
    }
  }

  if (more > 0) parts.push(`${more} more`);

  return {
    title,
    body: parts.length > 0 ? parts.join(' · ') : 'Nothing needs you this morning.',
  };
}

export type BriefNotice = { title: string; body: string };
export type BriefPush = (notice: BriefNotice) => void | Promise<unknown>;

/** Sends one brief notice. A failed or missing push service is reported as false, never thrown. */
export async function sendBriefPush(
  push: BriefPush | null | undefined,
  brief: Brief,
  options: NoticeGateOptions = {},
): Promise<boolean> {
  if (typeof push !== 'function') return false;
  return gateNotice('brief', options, async () => {
    try {
      await push(briefPushText(brief));
      return true;
    } catch {
      return false;
    }
  });
}
