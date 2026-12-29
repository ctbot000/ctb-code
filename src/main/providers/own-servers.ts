import { fileName } from '@shared/servers'
import { EFFORTS, type ModelServer, type ProviderKind, type ServerModel, type ServerStatus } from '@shared/types'
import { isWindowedCopy } from './ollama-window'
import { EXPORT_KEY, keyIn } from './registry'

// What a server of your own says of itself, for Settings and the start page:
// whether it answers and takes the key, which models it runs, and which API
// formats it speaks. Nothing here makes a model write anything.

/** What servers say of a model beyond its name. Each has its own fields. */
interface Listed {
  id: string
  /** vLLM and oMLX. */
  max_model_len?: number | null
  /** oMLX. */
  model_type?: string | null
  max_tokens?: number | null
  /** llama.cpp: what one request may take, on a server that runs one model and on one that runs several. */
  meta?: { n_ctx?: number } | null
  context_length?: number | null
  owned_by?: string
}

/** What llama.cpp's server says of the model it runs, as far as we read it. */
interface Props {
  chat_template_caps?: { reasoning_effort_levels?: string[] }
}

export async function askServer(server: ModelServer): Promise<ServerStatus> {
  const { id, url, apiKeyEnv } = server
  const failed = (detail: string): ServerStatus => ({ id, ok: false, detail, models: [], formats: [] })
  const key = keyIn(apiKeyEnv)
  if (apiKeyEnv && !key) return failed(`The environment variable ${apiKeyEnv}, which holds its key, is not set. ${EXPORT_KEY}`)

  const ask = (path: string, body?: string) =>
    fetch(url + path, {
      ...(body ? { method: 'POST', body } : {}),
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      signal: AbortSignal.timeout(5000)
    })
  /** The JSON at a path that not every server has, or null. */
  const maybe = async <T>(path: string): Promise<T | null> => ask(path).then((res) => (res.ok ? (res.json() as Promise<T>) : null)).catch(() => null)

  let res: Response
  try {
    res = await ask('/v1/models')
  } catch {
    return failed(`Not reachable at ${url}. Is it running, and is this computer in its network?`)
  }
  if (res.status === 401 || res.status === 403) {
    return failed(key ? `${url} rejects the key in ${apiKeyEnv}.` : `${url} asks for a key. Put it in an environment variable, and type that variable's name here.`)
  }
  const body = (await res.json().catch(() => null)) as { data?: Listed[] } | null
  const list = Array.isArray(body?.data) ? body.data : null
  if (!res.ok || !list) return failed(`Something answers at ${url}, but not with a list of models at /v1/models (HTTP ${res.status}).`)

  const [version, more, props, messages] = await Promise.all([
    maybe<{ version?: unknown }>('/api/version'),
    maybe<{ models?: Listed[] }>('/v1/models/status'),
    maybe<Props>('/props'),
    // An empty request: refused, but where nobody speaks Anthropic's format it is not even understood.
    ask('/v1/messages', '{}').then((r) => r.status >= 400 && r.status !== 404 && r.status !== 405, () => false)
  ])
  const levels = props?.chat_template_caps?.reasoning_effort_levels
  const models = list
    .filter((m) => canChat(m) && !isWindowedCopy(m.id))
    .map((m) => ({ ...known({ ...m, ...more?.models?.find((other) => other.id === m.id) }), ...(levels ? { efforts: EFFORTS.filter((e) => levels.includes(e)) } : {}) }))
  // Ollama's own API is the one that lets a lane choose its window (ollama-window.ts).
  const formats: ProviderKind[] = [typeof version?.version === 'string' ? 'ollama' : 'openai', ...(messages ? (['anthropic'] as const) : [])]
  return { id, ok: true, detail: `${url} · ${named(models.map((m) => m.id))}`, models, formats }
}

/** Some list their models for speech or search too. Most do not say what a model is for. */
const canChat = (model: Listed): boolean => !model.model_type || /^(llm|vlm)$/.test(model.model_type)

function known({ id, owned_by, max_model_len, context_length, meta, max_tokens: maxOutputTokens }: Listed): ServerModel {
  const contextWindow = max_model_len || context_length || meta?.n_ctx
  // llama.cpp's server runs the one model it was started with, whatever name a
  // request gives, and takes the memory for the whole window when it starts.
  const llamaCpp = owned_by === 'llamacpp'
  return {
    id: llamaCpp ? fileName(id) : id,
    ...(contextWindow ? { contextWindow, ...(llamaCpp ? { reserved: true } : {}) } : {}),
    ...(maxOutputTokens ? { maxOutputTokens } : {})
  }
}

function named(models: string[]): string {
  if (!models.length) return 'It answers, but lists no models.'
  const rest = models.length - 8
  return `${models.length} model(s): ${models.slice(0, 8).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`
}
