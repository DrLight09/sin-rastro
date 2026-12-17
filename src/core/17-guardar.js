/* =====================================================================
   GUARDAR — descargar conservando (si la persona quiere) los metadatos y la fecha del original.
   Visor.save(blob, nombre, { src, zip })   descarga; con zip, la entrega en un .zip cuya fecha es la del archivo original
   Visor.meta.carry(blob, mime, srcFile, { w, h })   copia el EXIF del original (fecha, cámara, GPS…) a una imagen nueva JPG/PNG/WebP

   Por qué así: un navegador NO puede cambiar la «fecha de modificación» de un archivo que descarga. Lo que sí puede:
     · escribir la fecha original dentro del EXIF (así ordenan las fotos Google Fotos, la galería de Android y Fotos de iPhone), y
     · meter el archivo en un .zip con la fecha original: al extraerlo, casi todos los programas la restauran.
   ===================================================================== */
(() => {
  'use strict';
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = crcT[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const bin = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };
  const unbin = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
  const ascii = (u, o, n) => String.fromCharCode(...u.subarray(o, o + n));
  const be32 = (u, o) => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0;
  const le32 = (u, o) => (u[o] | (u[o + 1] << 8) | (u[o + 2] << 16) | (u[o + 3] << 24)) >>> 0;
  const put32be = (v) => new Uint8Array([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
  const put32le = (v) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]);
  const cat = parts => { const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };

  /* ---- leer el bloque EXIF (formato TIFF) del original ---- */
  async function readTiff(file) {
    if (!file || file.size > 120 * 2 ** 20) return null;
    const b = new Uint8Array(await file.arrayBuffer());
    if (b[0] === 0xFF && b[1] === 0xD8) {                                                   // JPEG: segmento APP1 «Exif»
      for (let i = 2; i + 4 < b.length;) {
        if (b[i] !== 0xFF) break; const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
        if (m === 0xDA) break;
        if (m === 0xE1 && ascii(b, i + 4, 6) === 'Exif\0\0') return b.slice(i + 10, i + 2 + len);
        i += 2 + len;
      }
      return null;
    }
    if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') {                                         // PNG: chunk eXIf
      for (let i = 8; i + 12 <= b.length;) { const len = be32(b, i), type = ascii(b, i + 4, 4); if (type === 'eXIf') return b.slice(i + 8, i + 8 + len); if (type === 'IEND') break; i += 12 + len; }
      return null;
    }
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {                            // WebP: chunk EXIF
      for (let i = 12; i + 8 <= b.length;) { const len = le32(b, i + 4), type = ascii(b, i, 4); if (type === 'EXIF') { const d = b.slice(i + 8, i + 8 + len); return ascii(d, 0, 6) === 'Exif\0\0' ? d.slice(6) : d; } i += 8 + len + (len & 1); }
    }
    return null;
  }
  const pad2 = n => String(n).padStart(2, '0');
  const exifDate = d => d.getFullYear() + ':' + pad2(d.getMonth() + 1) + ':' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  const offset = d => { const o = -d.getTimezoneOffset(), s = o < 0 ? '-' : '+'; return s + pad2(Math.floor(Math.abs(o) / 60)) + ':' + pad2(Math.abs(o) % 60); };

  /* ---- EXIF nuevo: el del original, con lo que cambió al editar (orientación, tamaño, miniatura) puesto al día ---- */
  function buildExif(tiff, o) {
    let ex = null;
    if (tiff && typeof piexif !== 'undefined') { try { ex = piexif.load('Exif\0\0' + bin(tiff)); } catch (e) { ex = null; } }
    ex = ex || { '0th': {}, Exif: {}, GPS: {}, Interop: {}, '1st': {} };
    for (const k of ['0th', 'Exif', 'GPS', 'Interop', '1st']) ex[k] = ex[k] || {};
    delete ex.thumbnail; ex['1st'] = {};
    ex['0th'][piexif.ImageIFD.Orientation] = 1;                                              // el navegador ya giró los píxeles
    if (o.w && o.h) { ex.Exif[piexif.ExifIFD.PixelXDimension] = o.w; ex.Exif[piexif.ExifIFD.PixelYDimension] = o.h; }
    if (o.date && !ex.Exif[piexif.ExifIFD.DateTimeOriginal]) {                               // el original no traía fecha: se usa la del archivo
      const s = exifDate(o.date);
      ex['0th'][piexif.ImageIFD.DateTime] = s; ex.Exif[piexif.ExifIFD.DateTimeOriginal] = s; ex.Exif[piexif.ExifIFD.DateTimeDigitized] = s;
      ex.Exif[36880] = ex.Exif[36881] = ex.Exif[36882] = offset(o.date);
    }
    for (let tries = 0; tries < 6; tries++) {                                                // si alguna etiqueta rara estorba, se descarta y se reintenta
      try { return piexif.dump(ex); }
      catch (e) { const m = /(\d+)/.exec(e && e.message || ''); let dropped = false; if (m) for (const k of ['0th', 'Exif', 'GPS', 'Interop']) if (ex[k][m[1]] !== undefined) { delete ex[k][m[1]]; dropped = true; } if (!dropped) { ex.Exif = {}; ex.GPS = {}; ex.Interop = {}; } }
    }
    return piexif.dump({ '0th': { 274: 1 }, Exif: {}, GPS: {}, Interop: {}, '1st': {} });
  }

  /* ---- meter el EXIF en la imagen nueva ---- */
  function injectJpeg(u8, seg) { return unbin(piexif.insert(seg, bin(u8))); }
  function injectPng(u8, tiff) {
    const type = new Uint8Array([0x65, 0x58, 0x49, 0x66]), body = cat([type, tiff]);
    const chunk = cat([put32be(tiff.length), body, put32be(crc32(body))]), at = 8 + 12 + be32(u8, 8);   // justo después de IHDR
    return cat([u8.subarray(0, at), chunk, u8.subarray(at)]);
  }
  function injectWebp(u8, tiff) {
    const chunks = []; for (let i = 12; i + 8 <= u8.length;) { const len = le32(u8, i + 4); chunks.push([ascii(u8, i, 4), u8.subarray(i + 8, i + 8 + len)]); i += 8 + len + (len & 1); }
    const mk = (type, d) => cat([new TextEncoder().encode(type), put32le(d.length), d, d.length & 1 ? new Uint8Array(1) : new Uint8Array(0)]);
    let vp8x = chunks.find(c => c[0] === 'VP8X'), parts = [];
    if (vp8x) { const d = vp8x[1].slice(); d[0] |= 0x08; parts.push(mk('VP8X', d)); for (const c of chunks) if (c[0] !== 'VP8X') parts.push(mk(c[0], c[1])); }
    else {
      const first = chunks.find(c => /^VP8[ L]$/.test(c[0])); if (!first) return u8;
      let w, h, alpha = chunks.some(c => c[0] === 'ALPH');
      if (first[0] === 'VP8L') { const d = first[1], v = d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24); w = (v & 0x3FFF) + 1; h = ((v >>> 14) & 0x3FFF) + 1; alpha = alpha || !!((v >>> 28) & 1); }
      else { const d = first[1]; w = (d[6] | (d[7] << 8)) & 0x3FFF; h = (d[8] | (d[9] << 8)) & 0x3FFF; }
      const d = new Uint8Array(10); d[0] = 0x08 | (alpha ? 0x10 : 0); d[4] = (w - 1) & 255; d[5] = ((w - 1) >> 8) & 255; d[6] = ((w - 1) >> 16) & 255; d[7] = (h - 1) & 255; d[8] = ((h - 1) >> 8) & 255; d[9] = ((h - 1) >> 16) & 255;
      parts.push(mk('VP8X', d)); for (const c of chunks) parts.push(mk(c[0], c[1]));
    }
    parts.push(mk('EXIF', tiff));
    const body = cat(parts), head = cat([new TextEncoder().encode('RIFF'), put32le(body.length + 4), new TextEncoder().encode('WEBP')]);
    return cat([head, body]);
  }

  /* carry: copia metadatos del original a la imagen nueva (blob) y devuelve otro blob */
  async function carry(blob, mime, srcFile, o = {}) {
    if (typeof piexif === 'undefined') throw new Error('falta la librería de metadatos');
    const tiff0 = await readTiff(srcFile).catch(() => null);
    const date = srcFile && srcFile.lastModified ? new Date(srcFile.lastModified) : null;
    const seg = buildExif(tiff0, { w: o.w, h: o.h, date }), tiff = unbin(seg.slice(seg.indexOf('Exif\0\0') + 6));
    const u8 = new Uint8Array(await blob.arrayBuffer());
    const out = mime === 'image/jpeg' ? injectJpeg(u8, seg) : mime === 'image/png' ? injectPng(u8, tiff) : mime === 'image/webp' ? injectWebp(u8, tiff) : u8;
    return new Blob([out], { type: mime });
  }

  /* ---- descargar ---- */
  function plain(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
  /* JSZip guarda los campos de fecha tal cual en UTC, y el formato ZIP los interpreta como hora local: se compensa para que no cambie la hora */
  const zipDate = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000); };
  async function save(blob, name, o = {}) {
    const want = o.zip != null ? o.zip : !!(window.Visor && Visor.prefs && Visor.prefs.get('zipDate'));
    if (want && o.src && o.src.lastModified && typeof JSZip !== 'undefined') {
      const z = new JSZip(); z.file(name, blob, { date: zipDate(o.src.lastModified) });
      plain(await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }), name.replace(/\.[^.]+$/, '') + '.zip'); return 'zip';
    }
    plain(blob, name); return 'plain';
  }
  Visor.save = save; Visor.zipDate = zipDate;
  Visor.meta = { carry, readTiff };
})();
