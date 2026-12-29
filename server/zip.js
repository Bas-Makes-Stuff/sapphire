import zlib from 'node:zlib';

/** Packs [{path, content}] into a plain .zip file. */
export function zip(files) {
  const parts = [];
  const dir = [];
  let offset = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = Buffer.from(f.path);
    const raw = Buffer.from(f.content);
    const data = zlib.deflateRawSync(raw);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x0800, 2); h.writeUInt16LE(8, 4);
    h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8); h.writeUInt32LE(zlib.crc32(raw), 10);
    h.writeUInt32LE(data.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), h, name, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, name);
    offset += 30 + name.length + data.length;
  }
  const central = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}
