/** El cursor usa una columna inmutable. No supone que PostgREST respeta el tamaño pedido. */
export async function readById<T extends { id: string }>(
  page: (after: string | null, size: number) => Promise<T[]>,
) {
  const rows: T[] = [];
  let cursor: string | null = null;
  for (;;) {
    const batch = await page(cursor, 1000);
    if (!batch.length) return rows;
    const next = batch[batch.length - 1].id;
    if (!next || (cursor && next <= cursor)) throw new Error("La página de conversaciones no avanzó.");
    rows.push(...batch);
    cursor = next;
  }
}
