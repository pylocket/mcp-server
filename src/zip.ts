/** Read a zip's list of files, and its entries as streams, without unpacking it. */
import { createReadStream } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream";
import { createInflateRaw } from "node:zlib";

const END = 0x06054b50;
const END64_LOCATOR = 0x07064b50;
const END64 = 0x06064b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_LIST = 256 * 1024 * 1024;

export interface ZipEntry {
  /** With forward slashes. A folder's ends in one. */
  name: string;
  method: number;
  packedSize: number;
  offset: number;
}

async function read(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/** The entries of a zip, or undefined if the file is not one. */
export async function zipEntries(file: FileHandle, size: number): Promise<ZipEntry[] | undefined> {
  const tailStart = Math.max(0, size - 65_557); // the end record and the longest comment
  const tail = await read(file, tailStart, size - tailStart);
  let at = tail.length - 22;
  while (at >= 0 && !(tail.readUInt32LE(at) === END && at + 22 + tail.readUInt16LE(at + 20) <= tail.length)) at--;
  if (at < 0) return undefined;

  let listSize = tail.readUInt32LE(at + 12);
  let listStart = tail.readUInt32LE(at + 16);
  let listEnd = tailStart + at;
  if (at >= 20 && tail.readUInt32LE(at - 20) === END64_LOCATOR) {
    const end64At = Number(tail.readBigUInt64LE(at - 20 + 8));
    const end64 = await read(file, end64At, 56);
    if (end64.length < 56 || end64.readUInt32LE(0) !== END64) return undefined;
    listSize = Number(end64.readBigUInt64LE(40));
    listStart = Number(end64.readBigUInt64LE(48));
    listEnd = end64At;
  }
  // Bytes before the zip (a zipapp's first line) shift every offset, unless
  // the tool that wrote it counted them.
  const shift = listEnd - listSize - listStart;
  if (listSize > MAX_LIST || shift < 0) return undefined;

  const list = await read(file, listStart + shift, listSize);
  const entries: ZipEntry[] = [];
  for (let p = 0; p + 46 <= list.length && list.readUInt32LE(p) === ENTRY; ) {
    const nameEnd = p + 46 + list.readUInt16LE(p + 28);
    const extraEnd = nameEnd + list.readUInt16LE(p + 30);
    let packedSize = list.readUInt32LE(p + 20);
    let offset = list.readUInt32LE(p + 42);
    // Sizes and offsets over 4 GB are in the extra field, in this order.
    const large = [list.readUInt32LE(p + 24), packedSize, offset].map((n) => n === 0xffffffff);
    for (let x = nameEnd; x + 4 <= extraEnd && large.includes(true); x += 4 + list.readUInt16LE(x + 2)) {
      if (list.readUInt16LE(x) !== 1) continue;
      let field = x + 4 + (large[0] ? 8 : 0);
      if (large[1] && field + 8 <= extraEnd) packedSize = Number(list.readBigUInt64LE(field));
      if (large[1]) field += 8;
      if (large[2] && field + 8 <= extraEnd) offset = Number(list.readBigUInt64LE(field));
      break;
    }
    entries.push({
      name: list.toString("utf8", p + 46, nameEnd).replaceAll("\\", "/"),
      method: list.readUInt16LE(p + 10),
      packedSize,
      offset: offset + shift,
    });
    p = extraEnd + list.readUInt16LE(p + 32);
  }
  return entries;
}

/** An entry's bytes, unpacked. Undefined if its packing is not one Node reads. */
export async function openEntry(path: string, file: FileHandle, entry: ZipEntry): Promise<Readable | undefined> {
  const local = await read(file, entry.offset, 30);
  if (local.length < 30 || local.readUInt32LE(0) !== LOCAL || ![0, 8].includes(entry.method)) return undefined;
  if (entry.packedSize === 0) return undefined;
  const start = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
  const packed = createReadStream(path, { start, end: start + entry.packedSize - 1 });
  // A broken entry ends the stream with its error, which the reader gets.
  return entry.method === 0 ? packed : pipeline(packed, createInflateRaw(), () => {});
}
