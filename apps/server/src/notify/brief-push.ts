import type { Brief } from '../brief/morning.ts';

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
