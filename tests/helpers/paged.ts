export function paged<T>(result: { data: T[]; error: null }) {
  return { order: () => ({ range: async (from: number, to: number) => ({ ...result, data: result.data.slice(from, to + 1) }) }) };
}
