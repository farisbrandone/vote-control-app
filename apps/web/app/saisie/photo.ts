/** Réduit la photo avant l'envoi. Le réencodage supprime aussi les métadonnées (position, modèle de téléphone). */
export async function reduire(fichier: File): Promise<{ image: Blob; petite: boolean }> {
  let source: ImageBitmap;
  try { source = await createImageBitmap(fichier, { imageOrientation: 'from-image' }); }
  catch { throw new Error('Cette image ne peut pas être lue. Reprenez la photo.'); }
  const petite = Math.max(source.width, source.height) < 1200;
  const r = Math.min(1, 2200 / Math.max(source.width, source.height));
  const c = document.createElement('canvas');
  c.width = Math.round(source.width * r); c.height = Math.round(source.height * r);
  c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height);
  source.close();
  for (const qualite of [0.75, 0.55, 0.35]) {
    const image = await new Promise<Blob | null>((f) => c.toBlob(f, 'image/jpeg', qualite));
    if (image && (image.size < 900_000 || qualite === 0.35)) return { image, petite };
  }
  throw new Error("La photo n'a pas pu être préparée. Réessayez.");
}
