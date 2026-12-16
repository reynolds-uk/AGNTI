// Money in whole pence: the monthly ceiling and how much a job may still reserve.

function pence(value: number, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a whole number of pence, at least 0`);
  }
  return value;
}

export function monthKey(d: Date): string {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) {
    throw new TypeError("date must be a valid Date");
  }
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function available(ceiling: number, reserved: number, spent: number): number {
  const c = pence(ceiling, "ceiling");
  const r = pence(reserved, "reserved");
  const s = pence(spent, "spent");
  return Math.max(0, c - r - s);
}

export function canReserve(
  ceiling: number,
  reserved: number,
  spent: number,
  ask: number,
): { ok: true } | { ok: false; short: number } {
  const c = pence(ceiling, "ceiling");
  const r = pence(reserved, "reserved");
  const s = pence(spent, "spent");
  const a = pence(ask, "ask");
  const left = Math.max(0, c - r - s);
  if (a <= left) return { ok: true };
  return { ok: false, short: a - left };
}

export function settle(
  reserved: number,
  held: number,
  actual: number,
): { reserved: number; spentAdd: number; over: boolean } {
  const r = pence(reserved, "reserved");
  const h = pence(held, "held");
  const a = pence(actual, "actual");
  return {
    reserved: Math.max(0, r - h),
    spentAdd: Math.max(0, a),
    over: a > h,
  };
}
