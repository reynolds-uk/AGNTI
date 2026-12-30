// Writes a .zip file, for which Node has nothing of its own: PKWARE's APPNOTE, the part of it that every program reads.
// Each file is packed whole, one after the other, so only one of them is held in memory twice.
import { writeFileSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";

/** A file larger than this, or a place further in, needs a form that some programs cannot read. */
const MOST_BYTES = 0xffff_ffff;
/** With more files than this their number is written in the newer form, which today's programs read. */
const MOST_FILES = 0xffff;
const WRITE_AT = 1024 * 1024;
const NAMES_ARE_UTF8 = 0x0800, STORED = 0, DEFLATED = 8;
/** Made on Unix, so that the rights of a file are read as such. */
const MADE_BY = (3 << 8) | 20;

export class ZipTooLarge extends Error {
  constructor() { super("The file would be larger than 4 GB."); }
}

/** The day and the time as MS-DOS kept them: by the clock on the wall, in steps of two seconds, and not before 1980. */
function dosTime(at: Date): { day: number; time: number } {
  const year = Math.min(127, at.getFullYear() - 1980);
  if (!(year >= 0)) return { day: (1 << 5) | 1, time: 0 };
  return { day: (year << 9) | ((at.getMonth() + 1) << 5) | at.getDate(), time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1) };
}

/** A name that could lead out of the folder it is unpacked in is never written. */
function nameBytes(name: string): Buffer {
  const bytes = Buffer.from(name, "utf8");
  if (name === "" || bytes.length > 0xffff || /[\\\0]/.test(name) || name.startsWith("/") || name.split("/").some((p) => p === "." || p === "..")) throw new Error("That name can't stand in a .zip file.");
  return bytes;
}

export class ZipFile {
  private readonly fd: number;
  private readonly at: { day: number; time: number };
  private readonly most: { bytes: number; files: number };
  private waiting: Buffer[] = [];
  private held = 0;
  /** How many bytes stand before the next one. */
  private size = 0;
  private readonly list: Buffer[] = [];

  /** `fd` is an empty file that is open for writing. `most` is smaller in tests only. */
  constructor(fd: number, at: Date, most: { bytes: number; files: number } = { bytes: MOST_BYTES, files: MOST_FILES }) {
    this.fd = fd;
    this.at = dosTime(at);
    this.most = most;
  }

  folder(name: string): void { const none = Buffer.alloc(0); this.entry(nameBytes(`${name}/`), none, none, 0o40700, 0x10); }

  /** Words are packed. Bytes go in as they are: here they are pictures, which are packed already. */
  add(name: string, content: string | Buffer): void {
    const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
    if (bytes.length > this.most.bytes) throw new ZipTooLarge();
    // Each call sets as much room aside as it is told, whatever it needs: many short notes would take a hundred megabytes.
    const packed = typeof content === "string" ? deflateRawSync(bytes, { chunkSize: Math.min(Math.max(bytes.length, 64), 64 * 1024) }) : bytes;
    // A word or two only gets longer.
    this.entry(nameBytes(name), bytes, packed.length < bytes.length ? packed : bytes, 0o100600, 0);
  }

  /** Writes the list of what is in it, and gives the size of the whole. */
  end(): number {
    const start = this.size, files = this.list.length;
    for (const one of this.list) this.put(one);
    const length = this.size - start;
    if (files >= this.most.files) this.put(this.newerEnd(files, length, start));
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Math.min(files, MOST_FILES), 8);
    end.writeUInt16LE(Math.min(files, MOST_FILES), 10);
    end.writeUInt32LE(length, 12);
    end.writeUInt32LE(start, 16);
    this.put(end);
    this.flush();
    return this.size;
  }

  private entry(name: Buffer, content: Buffer, body: Buffer, rights: number, dos: number): void {
    // The same in both places, from the version it takes to read it up to the length of the name.
    const facts = Buffer.alloc(24);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(NAMES_ARE_UTF8, 2);
    facts.writeUInt16LE(body === content ? STORED : DEFLATED, 4);
    facts.writeUInt16LE(this.at.time, 6);
    facts.writeUInt16LE(this.at.day, 8);
    facts.writeUInt32LE(crc32(content), 10);
    facts.writeUInt32LE(body.length, 14);
    facts.writeUInt32LE(content.length, 18);
    facts.writeUInt16LE(name.length, 22);
    const listed = Buffer.alloc(46);
    listed.writeUInt32LE(0x02014b50, 0);
    listed.writeUInt16LE(MADE_BY, 4);
    facts.copy(listed, 6);
    listed.writeUInt32LE(((rights << 16) | dos) >>> 0, 38);
    listed.writeUInt32LE(this.size, 42);
    this.list.push(Buffer.concat([listed, name]));
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    facts.copy(head, 4);
    this.put(head);
    this.put(name);
    this.put(body);
  }

  /** The end in the newer form (ZIP64), and where it stands. It goes before the old one. */
  private newerEnd(files: number, length: number, start: number): Buffer {
    const b = Buffer.alloc(76);
    b.writeUInt32LE(0x06064b50, 0);
    b.writeBigUInt64LE(44n, 4);
    b.writeUInt16LE((3 << 8) | 45, 12);
    b.writeUInt16LE(45, 14);
    b.writeBigUInt64LE(BigInt(files), 24);
    b.writeBigUInt64LE(BigInt(files), 32);
    b.writeBigUInt64LE(BigInt(length), 40);
    b.writeBigUInt64LE(BigInt(start), 48);
    b.writeUInt32LE(0x07064b50, 56);
    b.writeBigUInt64LE(BigInt(start + length), 64);
    b.writeUInt32LE(1, 72);
    return b;
  }

  private put(bytes: Buffer): void {
    if (this.size + bytes.length > this.most.bytes) throw new ZipTooLarge();
    this.size += bytes.length;
    this.held += bytes.length;
    this.waiting.push(bytes);
    if (this.held >= WRITE_AT) this.flush();
  }

  private flush(): void {
    // With the number of an open file this goes on where the last one ended, and writes all of it.
    if (this.held > 0) writeFileSync(this.fd, Buffer.concat(this.waiting));
    this.waiting = [];
    this.held = 0;
  }
}
