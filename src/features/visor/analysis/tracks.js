/* Lo que dice el contenedor, sin decodificar: si hay pista de audio y el instante exacto de cada cuadro.
   Se lee una vez por archivo. null = este formato no se pudo leer (no significa «no»). */
import { Input, BlobSource, EncodedPacketSink, MP4, QTFF, MATROSKA, WEBM, MPEG_TS, OGG } from 'mediabunny';

const once = read => {
  const memo = new WeakMap();
  return file => {
    if (!memo.has(file)) memo.set(file, run(file, read).catch(() => { memo.delete(file); return null; }));
    return memo.get(file);
  };
};
async function run(file, read) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, MATROSKA, WEBM, MPEG_TS, OGG] });
  try { return await read(input); } finally { input.dispose(); }
}

export const hasAudio = once(async input => (await input.getAudioTracks()).length > 0);

/* segundos desde el primer cuadro, en orden de presentación (sirve con cuadros B y con frecuencia variable) */
export const frameTimes = once(async input => {
  const track = await input.getPrimaryVideoTrack();
  if (!track) return null;
  const times = [];
  for await (const p of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) times.push(p.timestamp);
  if (times.length < 2) return null;
  times.sort((a, b) => a - b);
  const zero = times[0];
  return Float64Array.from(times, t => t - zero);
});

export const averageFps = times => Math.round(100 * (times.length - 1) / times[times.length - 1]) / 100;
