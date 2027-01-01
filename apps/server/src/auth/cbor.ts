const MAX_DEPTH = 16;
const MAX_ITEMS = 10_000;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

interface Reader {
  bytes: Uint8Array;
  pos: number;
  items: number;
}

function readByte(reader: Reader): number {
  if (reader.pos >= reader.bytes.length) {
    throw new Error("unexpected end of CBOR data");
  }
  return reader.bytes[reader.pos++]!;
}

function readArgument(reader: Reader, ai: number): number {
  if (ai < 24) return ai;
  if (ai === 24) return readByte(reader);
  if (ai === 25) {
    const a = readByte(reader);
    const b = readByte(reader);
    return (a << 8) | b;
  }
  if (ai === 26) {
    let value = 0;
    for (let i = 0; i < 4; i++) value = value * 256 + readByte(reader);
    return value;
  }
  if (ai === 27) {
    let value = 0n;
    for (let i = 0; i < 8; i++) value = (value << 8n) | BigInt(readByte(reader));
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("CBOR integer is too large");
    }
    return Number(value);
  }
  throw new Error("unsupported CBOR additional information");
}

function readLength(reader: Reader, ai: number): number {
  if (ai === 27) {
    let value = 0n;
    for (let i = 0; i < 8; i++) value = (value << 8n) | BigInt(readByte(reader));
    const remaining = BigInt(reader.bytes.length - reader.pos);
    if (value > remaining) {
      throw new Error("CBOR length runs past the end");
    }
    return Number(value);
  }
  const length = readArgument(reader, ai);
  if (length > reader.bytes.length - reader.pos) {
    throw new Error("CBOR length runs past the end");
  }
  return length;
}

function readItem(reader: Reader, depth: number): unknown {
  reader.items++;
  if (reader.items > MAX_ITEMS) {
    throw new Error("CBOR has too many items");
  }

  const head = readByte(reader);
  const major = head >> 5;
  const ai = head & 31;

  if (ai === 31) {
    throw new Error("indefinite CBOR lengths are not supported");
  }
  if (major === 6) {
    throw new Error("CBOR tags are not supported");
  }
  if (major === 7) {
    if (ai === 20) return false;
    if (ai === 21) return true;
    if (ai === 22) return null;
    if (ai === 25 || ai === 26 || ai === 27) {
      throw new Error("CBOR floating point values are not supported");
    }
    throw new Error("unsupported CBOR simple value");
  }

  switch (major) {
    case 0: {
      const value = readArgument(reader, ai);
      if (value > Number.MAX_SAFE_INTEGER) {
        throw new Error("CBOR integer is too large");
      }
      return value;
    }
    case 1: {
      const argument = readArgument(reader, ai);
      if (argument > Number.MAX_SAFE_INTEGER) {
        throw new Error("CBOR integer is too large");
      }
      const value = -1 - argument;
      if (value < Number.MIN_SAFE_INTEGER) {
        throw new Error("CBOR integer is too large");
      }
      return value;
    }
    case 2: {
      const length = readLength(reader, ai);
      const start = reader.pos;
      reader.pos += length;
      return new Uint8Array(reader.bytes.subarray(start, reader.pos));
    }
    case 3: {
      const length = readLength(reader, ai);
      const start = reader.pos;
      reader.pos += length;
      try {
        return utf8.decode(reader.bytes.subarray(start, reader.pos));
      } catch {
        throw new Error("invalid UTF-8 in CBOR text");
      }
    }
    case 4: {
      if (depth >= MAX_DEPTH) {
        throw new Error("CBOR nesting is too deep");
      }
      const length = readLength(reader, ai);
      const values: unknown[] = [];
      for (let i = 0; i < length; i++) {
        values.push(readItem(reader, depth + 1));
      }
      return values;
    }
    case 5: {
      if (depth >= MAX_DEPTH) {
        throw new Error("CBOR nesting is too deep");
      }
      const length = readLength(reader, ai);
      if (length * 2 > reader.bytes.length - reader.pos) {
        throw new Error("CBOR length runs past the end");
      }
      const map = new Map<number | string, unknown>();
      for (let i = 0; i < length; i++) {
        const key = readItem(reader, depth + 1);
        if (typeof key !== "number" && typeof key !== "string") {
          throw new Error("unsupported CBOR map key type");
        }
        if (map.has(key)) {
          throw new Error("repeated CBOR map key");
        }
        const value = readItem(reader, depth + 1);
        map.set(key, value);
      }
      return map;
    }
    default:
      throw new Error("unsupported CBOR major type");
  }
}

export function decodeFirst(
  bytes: Uint8Array,
  offset = 0,
): { value: unknown; end: number } {
  if (!Number.isInteger(offset) || offset < 0 || offset > bytes.length) {
    throw new Error("invalid CBOR offset");
  }
  const reader: Reader = { bytes, pos: offset, items: 0 };
  const value = readItem(reader, 0);
  return { value, end: reader.pos };
}

export function decodeCbor(bytes: Uint8Array): unknown {
  const { value, end } = decodeFirst(bytes);
  if (end !== bytes.length) {
    throw new Error("trailing bytes after CBOR item");
  }
  return value;
}
