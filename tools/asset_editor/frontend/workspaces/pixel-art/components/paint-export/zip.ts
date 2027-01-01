// PNG data is already compressed. Store entries directly in a standard ZIP32 archive.
const table = Uint32Array.from({length: 256}, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});

export async function archive(files: Map<string, Blob>) {
  const data: BlobPart[] = [], directory: BlobPart[] = [];
  let offset = 0, size = 0;
  for (const [name, file] of files) {
    const path = new TextEncoder().encode(name);
    let crc = -1;
    for (const byte of new Uint8Array(await file.arrayBuffer())) crc = table[(crc ^ byte) & 255]! ^ (crc >>> 8);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x800, true);
    local.setUint16(12, 33, true); // 1980-01-01
    local.setUint32(14, ~crc, true);
    local.setUint32(18, file.size, true);
    local.setUint32(22, file.size, true);
    local.setUint16(26, path.length, true);
    data.push(local.buffer, path, file);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
    entry.setUint32(42, offset, true);
    directory.push(entry.buffer, path);
    size += 46 + path.length;
    offset += 30 + path.length + file.size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.size, true);
  end.setUint16(10, files.size, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...data, ...directory, end.buffer], {type: "application/zip"});
}
