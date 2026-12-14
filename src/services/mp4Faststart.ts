// MP4 ka "moov" (index) file ke shuru me le aata hai (faststart).
// Phone ka encoder index file ke end me likhta hai, jisse player ko pehle poori file ke
// aakhri hisse tak jaana padta hai -> 2-3 second black. Index aage hone se turant play hota hai.

interface Box { type: string; start: number; size: number; header: number }

function readBoxes(view: DataView, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  let i = start;
  while (i + 8 <= end) {
    let size = view.getUint32(i);
    const type = String.fromCharCode(view.getUint8(i + 4), view.getUint8(i + 5), view.getUint8(i + 6), view.getUint8(i + 7));
    let header = 8;
    if (size === 1) {
      if (i + 16 > end) break;
      size = Number(view.getBigUint64(i + 8));
      header = 16;
    } else if (size === 0) {
      size = end - i;
    }
    if (size < header || i + size > end) break;
    boxes.push({ type, start: i, size, header });
    i += size;
  }
  return boxes;
}

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'udta', 'mvex']);

/** moov ke andar ke saare stco/co64 chunk offsets `delta` se aage badhata hai. */
function shiftOffsets(view: DataView, start: number, end: number, delta: number): boolean {
  for (const b of readBoxes(view, start, end)) {
    const body = b.start + b.header;
    if (CONTAINERS.has(b.type)) {
      if (!shiftOffsets(view, body, b.start + b.size, delta)) return false;
    } else if (b.type === 'stco') {
      const count = view.getUint32(body + 4);
      for (let k = 0; k < count; k++) {
        const p = body + 8 + k * 4;
        const v = view.getUint32(p) + delta;
        if (v > 0xffffffff) return false;
        view.setUint32(p, v);
      }
    } else if (b.type === 'co64') {
      const count = view.getUint32(body + 4);
      for (let k = 0; k < count; k++) {
        const p = body + 8 + k * 8;
        view.setBigUint64(p, view.getBigUint64(p) + BigInt(delta));
      }
    }
  }
  return true;
}

/** Faststart MP4 lautata hai; agar zarurat nahi ya kuch samajh na aaye to wahi file. */
export async function faststartMp4(file: File): Promise<File> {
  try {
    if (file.size > 400 * 1024 * 1024) return file;
    const buf = await file.arrayBuffer();
    const view = new DataView(buf);
    const top = readBoxes(view, 0, buf.byteLength);
    const moovIdx = top.findIndex(b => b.type === 'moov');
    const mdatIdx = top.findIndex(b => b.type === 'mdat');
    if (moovIdx < 0 || mdatIdx < 0 || moovIdx < mdatIdx) return file;
    const covered = top.reduce((n, b) => n + b.size, 0);
    if (covered !== buf.byteLength) return file;

    const moov = top[moovIdx];
    const moovCopy = buf.slice(moov.start, moov.start + moov.size);
    // moov ko mdat se pehle (ftyp ke turant baad) rakhenge -> mdat moov.size bytes aage khiskega
    if (!shiftOffsets(new DataView(moovCopy), 8 + (moov.header - 8), moovCopy.byteLength, moov.size)) return file;

    const insertAt = top.findIndex(b => b.type !== 'ftyp');
    const parts: BlobPart[] = [];
    top.forEach((b, i) => {
      if (i === insertAt) parts.push(moovCopy);
      if (i !== moovIdx) parts.push(buf.slice(b.start, b.start + b.size));
    });
    return new File(parts, file.name, { type: file.type || 'video/mp4' });
  } catch {
    return file;
  }
}
