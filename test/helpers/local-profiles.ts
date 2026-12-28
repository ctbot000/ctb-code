import { DEFAULT_OLLAMA_URL } from '@shared/models'
import { blankProfile, ollamaProfile, onServer, withAddress, withModel } from '@shared/profiles'
import type { ModelProfile } from '@shared/types'

// Profiles for a model on this computer, in Ollama, as you would add them in
// Settings: one on CTB Code's own loop, and one in Claude Code's harness.

export const LOCAL_MODEL = 'qwen4:8b'

export const LOCAL: ModelProfile = { ...ollamaProfile(LOCAL_MODEL), baseUrl: DEFAULT_OLLAMA_URL, contextWindow: 32768, maxOutputTokens: 16384 }

const blank = blankProfile()
export const LOCAL_CLAUDE_CODE: ModelProfile = {
  ...withModel(withAddress(onServer(blank, blank, 'claude-agent-sdk', 'anthropic'), DEFAULT_OLLAMA_URL), LOCAL_MODEL),
  id: 'claude-code-local',
  label: `Claude Code harness · ${LOCAL_MODEL}`
}
