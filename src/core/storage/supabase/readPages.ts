export async function readPages<T>(read: (offset: number, size: number) => Promise<T[]>): Promise<T[]> {
  const results: T[] = [];
  for (;;) {
    const rows = await read(results.length, 500);
    if (!rows.length) return results;
    results.push(...rows);
  }
}
