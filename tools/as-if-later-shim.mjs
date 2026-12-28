// Runs a test suite as if the machine's clock were N days ahead (SHIFT_DAYS), to find tests
// that pass only on the day they were written. Dates made here are ordinary Date objects.
const days = Number(process.env.SHIFT_DAYS ?? "0");
const shift = days * 86400000;
if (shift !== 0) {
  const Real = Date;
  function Shifted(...args) {
    if (!new.target) return new Real(Real.now() + shift).toString();
    return args.length === 0 ? new Real(Real.now() + shift) : new Real(...args);
  }
  Shifted.prototype = Real.prototype;
  Shifted.now = () => Real.now() + shift;
  Shifted.parse = Real.parse;
  Shifted.UTC = Real.UTC;
  globalThis.Date = Shifted;
}
