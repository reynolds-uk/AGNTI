export function greeting(now: Date): string {
  const hours = now.getHours();
  if (hours < 12) return "Good morning";
  if (hours < 18) return "Good afternoon";
  return "Good evening";
}

export function emptyLine(counts: { running: number; finishedToday: number }): string {
  if (counts.running === 0 && counts.finishedToday === 0) {
    return "Nothing needs you. Start a job from Work.";
  }
  if (counts.running > 0) {
    if (counts.running === 1) return "Nothing needs you. 1 job running.";
    return `Nothing needs you. ${counts.running} running.`;
  }
  if (counts.finishedToday === 1) return "Nothing needs you. 1 finished today.";
  return `Nothing needs you. ${counts.finishedToday} finished today.`;
}
