/** The memory behind every array in a message, so that it can move between workers instead of being copied. */
export function buffersIn(message: unknown): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>();
  const look = (v: unknown): void => {
    if (ArrayBuffer.isView(v)) found.add(v.buffer as ArrayBuffer);
    else if (v && typeof v === 'object') Object.values(v).forEach(look);
  };
  look(message);
  return [...found];
}
