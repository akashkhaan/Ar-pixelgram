// Upload se pehle MP4/MOV ko "streaming-friendly" banata hai — bina re-encode, quality same.
// Kuch phones awaaz aur video ko file me alag-alag door hisson me likhte hain (10-30 MB gap).
// Aisi reel chalte waqt player ko baar-baar aage-peeche download karna padta hai -> har second atakti hai.
// Yahan samples ko waqt ke hisaab se ~0.5s ke tukdon me milakar (interleave) rakhte hain aur
// index (moov) ko shuru me (faststart). Video/audio ke bytes bilkul wahi rehte hain.
// Sirf moov memory me padhte hain; media bytes Blob slices se aate hain, isliye badi file bhi chalegi.
// Kuch bhi samajh na aaye to original file hi lautate hain.

interface Box { type: string; start: number; size: number; header: number }

async function readBytes(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

async function topLevelBoxes(blob: Blob): Promise<Box[] | null> {
  const boxes: Box[] = [];
  let i = 0;
  while (i < blob.size) {
    if (i + 8 > blob.size) return null;
    const v = await readBytes(blob, i, Math.min(blob.size, i + 16));
    let size = v.getUint32(0);
    const type = String.fromCharCode(v.getUint8(4), v.getUint8(5), v.getUint8(6), v.getUint8(7));
    let header = 8;
    if (size === 1) {
      if (v.byteLength < 16) return null;
      size = Number(v.getBigUint64(8));
      header = 16;
    } else if (size === 0) size = blob.size - i;
    if (size < header || i + size > blob.size) return null;
    boxes.push({ type, start: i, size, header });
    i += size;
  }
  return boxes;
}

// In-memory box tree (sirf moov ke andar)
interface Node { type: string; children?: Node[]; data?: Uint8Array }
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

function parseChildren(bytes: Uint8Array, start: number, end: number): Node[] | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Node[] = [];
  let i = start;
  while (i + 8 <= end) {
    let size = v.getUint32(i);
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    let header = 8;
    if (size === 1) { size = Number(v.getBigUint64(i + 8)); header = 16; }
    else if (size === 0) size = end - i;
    if (size < header || i + size > end) return null;
    if (CONTAINERS.has(type)) {
      const kids = parseChildren(bytes, i + header, i + size);
      if (!kids) return null;
      out.push({ type, children: kids });
    } else {
      out.push({ type, data: bytes.subarray(i + header, i + size) });
    }
    i += size;
  }
  return i === end ? out : null;
}

function nodeSize(n: Node): number {
  return 8 + (n.children ? n.children.reduce((s, c) => s + nodeSize(c), 0) : n.data!.byteLength);
}

function writeNode(n: Node, out: Uint8Array, at: number): number {
  const v = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const size = nodeSize(n);
  v.setUint32(at, size);
  for (let k = 0; k < 4; k++) out[at + 4 + k] = n.type.charCodeAt(k);
  let p = at + 8;
  if (n.children) for (const c of n.children) p = writeNode(c, out, p);
  else { out.set(n.data!, p); p += n.data!.byteLength; }
  return p;
}

const find = (n: Node, type: string) => n.children?.find(c => c.type === type);
const dv = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
function hasType(n: Node, types: Set<string>): boolean {
  return types.has(n.type) || Boolean(n.children?.some(c => hasType(c, types)));
}

interface Track {
  stbl: Node;
  sizes: number[];      // har sample ka size
  offsets: number[];    // har sample ka original file offset
  dts: number[];        // seconds
  sdi: number[];        // sample description index
}

function readTrack(trak: Node): Track | null | 'skip' {
  const mdia = find(trak, 'mdia');
  const mdhd = mdia && find(mdia, 'mdhd');
  const stbl = mdia && find(find(mdia, 'minf') || { type: '' }, 'stbl');
  if (!mdia || !mdhd?.data || !stbl) return null;
  const stsz = find(stbl, 'stsz'), stsc = find(stbl, 'stsc'), stts = find(stbl, 'stts');
  const stco = find(stbl, 'stco'), co64 = find(stbl, 'co64');
  if (!stsz?.data || !stsc?.data || !stts?.data || !(stco?.data || co64?.data)) return null;
  if (find(stbl, 'stz2')) return null;

  const mh = dv(mdhd.data);
  const timescale = mh.getUint8(0) === 1 ? mh.getUint32(20) : mh.getUint32(12);
  if (!timescale) return null;

  const sz = dv(stsz.data);
  const fixed = sz.getUint32(4), count = sz.getUint32(8);
  const sizes: number[] = new Array(count);
  for (let k = 0; k < count; k++) sizes[k] = fixed || sz.getUint32(12 + k * 4);
  if (count === 0) return 'skip';

  const chunkOffsets: number[] = [];
  if (stco?.data) { const c = dv(stco.data); const n = c.getUint32(4); for (let k = 0; k < n; k++) chunkOffsets.push(c.getUint32(8 + k * 4)); }
  else { const c = dv(co64!.data!); const n = c.getUint32(4); for (let k = 0; k < n; k++) chunkOffsets.push(Number(c.getBigUint64(8 + k * 8))); }

  const sc = dv(stsc.data); const scN = sc.getUint32(4);
  const offsets: number[] = new Array(count);
  const sdi: number[] = new Array(count);
  let s = 0;
  for (let e = 0; e < scN; e++) {
    const first = sc.getUint32(8 + e * 12) - 1;
    const per = sc.getUint32(12 + e * 12);
    const desc = sc.getUint32(16 + e * 12);
    const nextFirst = e + 1 < scN ? sc.getUint32(8 + (e + 1) * 12) - 1 : chunkOffsets.length;
    for (let ch = first; ch < nextFirst && s < count; ch++) {
      let off = chunkOffsets[ch];
      for (let j = 0; j < per && s < count; j++) { offsets[s] = off; sdi[s] = desc; off += sizes[s]; s++; }
    }
  }
  if (s !== count) return null;

  const tt = dv(stts.data); const ttN = tt.getUint32(4);
  const dts: number[] = new Array(count);
  let t = 0; s = 0;
  for (let e = 0; e < ttN && s < count; e++) {
    const n = tt.getUint32(8 + e * 8), delta = tt.getUint32(12 + e * 8);
    for (let j = 0; j < n && s < count; j++) { dts[s++] = t / timescale; t += delta; }
  }
  while (s < count) dts[s++] = t / timescale;
  return { stbl, sizes, offsets, dts, sdi };
}

const CHUNK_SECONDS = 0.5;

function isVideoFile(file: Blob & { name?: string }): boolean {
  const type = (file.type || '').toLowerCase();
  if (type === 'video/mp4' || type === 'video/quicktime' || type === 'video/x-m4v' || type === 'video/3gpp') return true;
  return /\.(mp4|mov|m4v|3gp)$/i.test(file.name || '');
}

/** Reel/video/story ko upload-ready banata hai. Zarurat na ho ya format ajeeb ho to wahi file lautata hai. */
export async function optimizeMp4ForStreaming<T extends Blob & { name?: string }>(file: T): Promise<T | File> {
  try {
    if (!isVideoFile(file) || file.size < 64 * 1024) return file;
    const top = await topLevelBoxes(file);
    if (!top) return file;
    if (top.some(b => b.type === 'moof' || b.type === 'mfra')) return file; // fragmented: chhodo
    const moovBox = top.find(b => b.type === 'moov');
    if (!moovBox || top.filter(b => b.type === 'moov').length !== 1 || moovBox.size > 64 * 1024 * 1024) return file;
    if (!top.some(b => b.type === 'mdat')) return file;

    const moovBytes = new Uint8Array(await file.slice(moovBox.start + moovBox.header, moovBox.start + moovBox.size).arrayBuffer());
    const kids = parseChildren(moovBytes, 0, moovBytes.byteLength);
    if (!kids) return file;
    const moov: Node = { type: 'moov', children: kids };
    // Jin boxes me khud file offsets hote hain unhe hum safely nahi badal sakte
    if (hasType(moov, new Set(['iloc', 'saio', 'mvex']))) return file;

    const traks = kids.filter(k => k.type === 'trak');
    const tracks: Track[] = [];
    for (const tr of traks) {
      const r = readTrack(tr);
      if (r === null) return file;
      if (r !== 'skip') tracks.push(r);
    }
    if (!tracks.length) return file;

    // Naye chunks: har track me ~0.5s ke tukde (sample description badle to naya tukda)
    interface Chunk { track: number; first: number; count: number; time: number; bytes: number }
    const chunks: Chunk[] = [];
    tracks.forEach((tr, ti) => {
      let k = 0;
      while (k < tr.sizes.length) {
        const start = k, t0 = tr.dts[k];
        let bytes = 0;
        do { bytes += tr.sizes[k]; k++; }
        while (k < tr.sizes.length && tr.sdi[k] === tr.sdi[start] && tr.dts[k] - t0 < CHUNK_SECONDS);
        chunks.push({ track: ti, first: start, count: k - start, time: t0, bytes });
      }
    });
    chunks.sort((a, b) => a.time - b.time || a.track - b.track);

    // Pehle se hi theek hai? (moov aage + file me chunks waqt ke kram me, chhote gap) -> kuch mat chhedo
    const moovFirst = top.findIndex(b => b.type === 'moov') < top.findIndex(b => b.type === 'mdat');
    if (moovFirst) {
      let ok = true, last = -1;
      for (const c of chunks) {
        const off = tracks[c.track].offsets[c.first];
        if (off < last - 2 * 1024 * 1024) { ok = false; break; }
        last = Math.max(last, off);
      }
      if (ok) return file;
    }

    const dataSize = chunks.reduce((s, c) => s + c.bytes, 0);
    const keepTop = top.filter(b => !['moov', 'mdat', 'free', 'skip', 'wide'].includes(b.type));
    if (!keepTop.length || keepTop[0].type !== 'ftyp') return file;
    if (keepTop.some(b => b.size > 8 * 1024 * 1024)) return file;
    const keepBytes = keepTop.reduce((s, b) => s + b.size, 0);

    const per = tracks.map(() => [] as Chunk[]);
    for (const c of chunks) per[c.track].push(c);

    // Offsets 4 GB se badi ho sakti hain to co64, warna stco. moov size offsets par nirbhar hai, isliye do pass.
    const build = (mediaStart: number) => {
      const positions = new Map<Chunk, number>();
      let p = mediaStart;
      for (const c of chunks) { positions.set(c, p); p += c.bytes; }
      const use64 = p > 0xffffffff;
      tracks.forEach((tr, ti) => {
        const list = per[ti];
        // stsc: lagataar same (samples, sdi) wale chunks ek entry
        const entries: number[][] = [];
        list.forEach((c, idx) => {
          const desc = tr.sdi[c.first];
          const prev = entries[entries.length - 1];
          if (!prev || prev[1] !== c.count || prev[2] !== desc) entries.push([idx + 1, c.count, desc]);
        });
        const stsc = new Uint8Array(8 + entries.length * 12);
        const scv = dv(stsc); scv.setUint32(4, entries.length);
        entries.forEach((e, k) => { scv.setUint32(8 + k * 12, e[0]); scv.setUint32(12 + k * 12, e[1]); scv.setUint32(16 + k * 12, e[2]); });
        const co = new Uint8Array(8 + list.length * (use64 ? 8 : 4));
        const cov = dv(co); cov.setUint32(4, list.length);
        list.forEach((c, k) => use64 ? cov.setBigUint64(8 + k * 8, BigInt(positions.get(c)!)) : cov.setUint32(8 + k * 4, positions.get(c)!));
        const children = tr.stbl.children!.filter(n => n.type !== 'stco' && n.type !== 'co64');
        const scIdx = children.findIndex(n => n.type === 'stsc');
        children[scIdx] = { type: 'stsc', data: stsc };
        const szIdx = children.findIndex(n => n.type === 'stsz');
        children.splice(szIdx + 1, 0, { type: use64 ? 'co64' : 'stco', data: co });
        tr.stbl.children = children;
      });
      return use64;
    };

    const mdatHeader = dataSize + 8 > 0xffffffff ? 16 : 8;
    build(keepBytes + nodeSize(moov) + mdatHeader); // pass 1: size pata karo
    const moovSize = nodeSize(moov);
    build(keepBytes + moovSize + mdatHeader);       // pass 2: final offsets
    if (nodeSize(moov) !== moovSize) return file;

    const moovOut = new Uint8Array(moovSize);
    writeNode(moov, moovOut, 0);
    const mdatHead = new Uint8Array(mdatHeader);
    const mv = dv(mdatHead);
    if (mdatHeader === 16) { mv.setUint32(0, 1); mv.setBigUint64(8, BigInt(dataSize + 16)); }
    else mv.setUint32(0, dataSize + 8);
    for (let k = 0; k < 4; k++) mdatHead[4 + k] = 'mdat'.charCodeAt(k);

    const parts: BlobPart[] = keepTop.map(b => file.slice(b.start, b.start + b.size));
    parts.push(moovOut, mdatHead);
    for (const c of chunks) {
      const tr = tracks[c.track];
      // Ek chunk ke samples original file me lagataar ho to ek slice, warna sample-by-sample
      let runStart = tr.offsets[c.first], runEnd = runStart;
      for (let k = c.first; k < c.first + c.count; k++) {
        if (tr.offsets[k] !== runEnd) { parts.push(file.slice(runStart, runEnd)); runStart = tr.offsets[k]; runEnd = runStart; }
        runEnd += tr.sizes[k];
      }
      parts.push(file.slice(runStart, runEnd));
    }
    const out = new File(parts, file.name || 'video.mp4', { type: file.type || 'video/mp4' });
    if (out.size !== keepBytes + moovSize + mdatHeader + dataSize) return file;
    return out;
  } catch (error) {
    console.warn('MP4 optimize skipped:', error);
    return file;
  }
}
