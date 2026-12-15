import { describe, expect, it } from 'vitest'
import { permits } from '../e2e/live-permits'

// How the live test answers permission prompts: allow what stays inside its
// temp folder, deny the rest.

const root = '/var/folders/xy/T/ctb-live-abc123'
const roots = [root, `/private${root}`]
const work = `${root}/home/workspaces/s1/lane`

describe('permits', () => {
  it('allows running the test and looking around inside the temp folder', () => {
    expect(permits('Bash', { command: 'node test.js', description: 'Run the test suite' }, roots)).toBe(true)
    expect(permits('Bash', { command: 'node test.js 2>&1 | head -20' }, roots)).toBe(true)
    expect(permits('Bash', { command: `cd "${work}" && ls -la math.js test.js 2>/dev/null` }, roots)).toBe(true)
    expect(permits('Bash', { command: 'git log --oneline -3 && git diff HEAD~1' }, roots)).toBe(true)
    expect(permits('Edit', { file_path: `/private${work}/math.js`, old_string: "require('/x')", new_string: 'a + b' }, roots)).toBe(true)
  })

  it('denies paths outside it', () => {
    expect(permits('Bash', { command: 'find /Users/someone -maxdepth 4 -name "math.js" 2>/dev/null' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'cd /Users/someone/other-project && git log --oneline -5' }, roots)).toBe(false)
    expect(permits('Edit', { file_path: '/Users/someone/other-project/src/math.js', old_string: 'x', new_string: 'y' }, roots)).toBe(false)
    expect(permits('Read', { file_path: `${root}-other/math.js` }, roots)).toBe(false)
    expect(permits('Read', { file_path: '../other/math.js' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'cat ~/.ssh/config' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'ls $HOME' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'cd && sed -i s/a/b/ .zshrc' }, roots)).toBe(false)
    expect(permits('WebFetch', { url: 'https://example.com/math.js' }, roots)).toBe(false)
  })

  it('denies commands it cannot vouch for', () => {
    expect(permits('Bash', { command: 'npm install -g left-pad' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'rm -rf build' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'git config --global user.name x' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'node -e "$(cat payload)"' }, roots)).toBe(false)
    expect(permits('Bash', { command: 'for f in a b; do cat $f; done' }, roots)).toBe(false)
  })
})
