/* Qué duplicados marcados se pueden borrar del teléfono. Regla: en su grupo debe quedar un archivo que sea
   con certeza otro (mismo proveedor de Android, distinto documento). Así nunca se borra la única copia. */
export function deletable(groups, marked, refOf) {
  const out = [];
  for (const { g } of groups) {
    const kept = g.filter(i => !marked(i)).map(i => ({ item: i, ref: refOf(i.file) })).filter(k => k.ref);
    for (const item of g.filter(marked)) {
      const ref = refOf(item.file);
      const keep = ref && kept.find(k => k.ref.provider === ref.provider && k.ref.doc !== ref.doc);
      if (keep) out.push({ item, ref, keep });
    }
  }
  return out;
}
