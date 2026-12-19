// What a model keeps for every token it reads: a key and a value per
// attention head that looks back at the whole text (The window and the cache).

export interface KvShape {
  /** Layers whose attention looks back at every earlier token. */
  fullLayers: number
  /** Key/value heads in each of those layers. */
  kvHeads: number
  /** Numbers in one key (and in one value). */
  headDim: number
  /** Bytes a number: 2 at 16 bits, 1 at 8 bits. */
  bytes: number
}

/** ornith-1.5:9b, as Ollama shows it: 8 of its 32 layers use full attention. */
export const ORNITH_KV: KvShape = { fullLayers: 8, kvHeads: 4, headDim: 256, bytes: 2 }

export function kvBytesPerToken(shape: KvShape): number {
  return 2 * shape.fullLayers * shape.kvHeads * shape.headDim * shape.bytes
}

export function kvBytes(shape: KvShape, tokens: number): number {
  return kvBytesPerToken(shape) * tokens
}
