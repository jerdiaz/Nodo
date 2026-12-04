import { getScriptDb } from './lib/admin';
import { resolverCiudad } from '../src/lib/catalogo/ciudades';
import { esCategoria, inferirCategoria } from '../src/lib/catalogo/categorias';
import { limpiarEtiquetas } from '../src/lib/catalogo/etiquetas';

const aplicar = process.argv.includes('--apply');
const db = getScriptDb();
const snapshot = await db.collection('events').get();
const noResueltas = new Map<string, number>();
const filas: Record<string, unknown>[] = [];
let cambiarias = 0;
let batch = db.batch();
let enLote = 0;

for (const doc of snapshot.docs) {
  const data = doc.data();
  const tagsAntes = Array.isArray(data.tags) ? data.tags.filter((tag): tag is string => typeof tag === 'string') : [];
  const tags = limpiarEtiquetas(tagsAntes);
  const ciudad = typeof data.city === 'string' ? data.city : undefined;
  const country = typeof data.country === 'string' ? data.country : undefined;
  const cityId = resolverCiudad(ciudad, country)?.id;
  if (ciudad && !cityId) noResueltas.set(ciudad, (noResueltas.get(ciudad) ?? 0) + 1);
  const category = esCategoria(data.category) ? data.category : inferirCategoria({
    tags, title: typeof data.title === 'string' ? data.title : '',
    description: typeof data.description === 'string' ? data.description : '',
  });
  const cambios: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData> = {};
  if (data.originType === undefined) cambios.originType = 'native';
  if (data.moderationStatus === undefined) cambios.moderationStatus = 'published';
  if (cityId && data.cityId !== cityId) cambios.cityId = cityId;
  if (category && data.category !== category) cambios.category = category;
  if (JSON.stringify(tagsAntes) !== JSON.stringify(tags)) cambios.tags = tags;
  if (Object.keys(cambios).length === 0) continue;
  cambiarias += 1;
  filas.push({ slug: data.slug ?? doc.id, ciudad: `${ciudad ?? ''} -> ${cityId ?? ''}`,
    categoria: `${data.category ?? ''} -> ${category ?? ''}`, tagsAntes: tagsAntes.join(', '), tagsDespues: tags.join(', ') });
  if (aplicar) {
    batch.update(doc.ref, cambios);
    enLote += 1;
    if (enLote === 400) { await batch.commit(); batch = db.batch(); enLote = 0; }
  }
}
if (aplicar && enLote) await batch.commit();
console.table(filas);
console.log({ total: snapshot.size, cambiarian: cambiarias, aplicado: aplicar });
console.table([...noResueltas].map(([ciudad, conteo]) => ({ ciudad, conteo })));
