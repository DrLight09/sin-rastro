/* Pistas de un MP4/MOV/M4A leídas del contenedor. Usa las funciones de lectura del motor de metadatos (globales). */
/* global mp4Mini, mp4Boxes, fourcc */
const CODECS = { avc1: 'H.264 (AVC)', avc3: 'H.264 (AVC)', hvc1: 'H.265 (HEVC)', hev1: 'H.265 (HEVC)', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4', apch: 'ProRes 422 HQ', apcn: 'ProRes 422', dvh1: 'Dolby Vision', mp4a: 'AAC / MPEG-4 audio', 'ac-3': 'Dolby Digital', 'ec-3': 'Dolby Digital Plus', Opus: 'Opus', alac: 'Apple Lossless', fLaC: 'FLAC', sowt: 'PCM sin comprimir', twos: 'PCM sin comprimir', lpcm: 'PCM sin comprimir', samr: 'AMR (voz)' };
export async function mp4Tracks(file) {
  const u = (await mp4Mini(file)).mini, dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const kids = b => mp4Boxes(u, b.start + b.hs, b.end), find = (b, t) => b && kids(b).find(x => x.type === t);
  const moov = mp4Boxes(u, 0, u.length).find(b => b.type === 'moov'); if (!moov) return [];
  return kids(moov).filter(b => b.type === 'trak').map(tr => {
    try {
      const mdia = find(tr, 'mdia'), hd = find(mdia, 'hdlr'), md = find(mdia, 'mdhd'), stbl = find(find(mdia, 'minf'), 'stbl');
      const type = fourcc(u, hd.start + hd.hs + 8), p = md.start + md.hs, v1 = u[p] === 1;
      const ts = dv.getUint32(p + (v1 ? 20 : 12)), d = v1 ? Number(dv.getBigUint64(p + 24)) : dv.getUint32(p + 16), secs = ts ? d / ts : 0;
      const sd = find(stbl, 'stsd'), e = sd.start + sd.hs + 8, code = fourcc(u, e + 4), t = { type, code, codec: CODECS[code] || code.trim(), secs };
      const sz = find(stbl, 'stsz');
      if (sz) {
        const q0 = sz.start + sz.hs + 4, fixed = dv.getUint32(q0), n = dv.getUint32(q0 + 4); let bytes = fixed * n;
        if (!fixed) for (let i = 0; i < n && q0 + 12 + 4 * i <= sz.end; i++) bytes += dv.getUint32(q0 + 8 + 4 * i);
        t.samples = n;
        /* en PCM antiguo stsz cuenta muestras de 1 byte: ahí no sirve para la tasa de bits */
        if (secs && bytes && !(type === 'soun' && fixed === 1)) t.rate = bytes * 8 / secs;
      }
      if (type === 'vide') {
        t.w = dv.getUint16(e + 32); t.h = dv.getUint16(e + 34);
        for (const b of mp4Boxes(u, e + 86, e + dv.getUint32(e))) if (b.type === 'colr' && fourcc(u, b.start + 8).startsWith('ncl')) { const tf = dv.getUint16(b.start + 14); t.hdr = tf === 16 ? 'HDR (PQ)' : tf === 18 ? 'HDR (HLG)' : 'SDR'; }
      }
      if (type === 'soun') { t.ch = dv.getUint16(e + 24); t.sr = dv.getUint32(e + 32) >>> 16; }
      return t;
    } catch (err) { return null; }
  }).filter(Boolean);
}

