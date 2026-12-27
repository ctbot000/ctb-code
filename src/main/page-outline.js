function outline(most) {
  // What a page shows, as text: a line for each block, and in brackets what can
  // be used, with its id. An element with an id is named even when it is empty,
  // because that is where a page puts its messages. This file is not part of
  // CTB Code's own code: its text runs in the page (open-page.ts).
  const lines = []
  let line = ''
  const end = () => {
    const text = line.replace(/\s+/g, ' ').trim()
    if (text) lines.push(text)
    line = ''
  }
  const short = (text, length = 80) => {
    const all = (text ?? '').replace(/\s+/g, ' ').trim()
    return all.length > length ? `${all.slice(0, length)}…` : all
  }
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) line += node.nodeValue
    if (node.nodeType !== Node.ELEMENT_NODE || /^(script|style|noscript|template)$/.test(node.localName)) return
    if (!node.checkVisibility({ visibilityProperty: true })) return
    const id = node.id ? ` #${node.id}` : ''
    const mark = (what, text = '') => {
      const state = [node.disabled && 'disabled', node.checked && 'checked', node.ariaPressed === 'true' && 'pressed', node.ariaSelected === 'true' && 'selected']
      line += ` [${[what + id, text, ...state].filter(Boolean).join(' ')}]`
    }
    const label = `"${short(node.ariaLabel || node.textContent)}"`
    const tag = node.localName
    if (tag === 'input' || tag === 'textarea') {
      const value = /^(checkbox|radio)$/.test(node.type) ? '' : `= "${short(node.value)}"${node.placeholder ? ` hint "${short(node.placeholder)}"` : ''}`
      mark(tag === 'input' ? `${node.type} field` : 'text field', value)
    } else if (tag === 'select') mark('choice', `= "${short(node.selectedOptions[0]?.textContent)}" of ${node.options.length}`)
    else if (tag === 'button' || node.role === 'button') mark('button', label)
    else if (tag === 'a' && node.href) mark('link', `${label} to ${short(node.getAttribute('href'))}`)
    else if (tag === 'img') mark('picture', `"${short(node.alt)}"${node.complete && !node.naturalWidth ? ' broken' : ''}`)
    else if (tag === 'canvas') mark('canvas', `${node.width}x${node.height}`)
    else if (tag === 'svg') {
      if (id || node.ariaLabel) mark('picture', node.ariaLabel ? `"${short(node.ariaLabel)}"` : '')
    } else {
      const block = !getComputedStyle(node).display.startsWith('inline')
      if (block) end()
      if (id && !node.children.length) line += ` #${node.id}: ${short(node.textContent, 2000) || '(empty)'} `
      else for (const child of node.localName === 'slot' && node.assignedNodes().length ? node.assignedNodes() : (node.shadowRoot ?? node).childNodes) walk(child)
      if (block) end()
    }
  }
  if (document.title) lines.push(`Title: ${document.title}`)
  if (document.body) walk(document.body)
  end()
  return lines.join('\n').slice(0, most)
}
