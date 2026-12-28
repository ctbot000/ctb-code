/**
 * Commands that only look at things, which the gate lets run without asking.
 * Anything with redirection, chaining or substitution is excluded: `cat a > b`
 * writes, and `ls; rm -rf x` does more than list.
 */
export function isReadOnlyCommand(command: string): boolean {
  const c = command.trim()
  if (/[;&|<>`]|\$\(/.test(c)) return false
  return /^(ls|pwd|cat|head|tail|wc|which|file|stat|tree|du|df|echo|date|whoami|uname|rg|grep|git (status|diff|log|show|branch|rev-parse|ls-files|blame))(\s|$)/.test(c) ||
    (/^find(\s|$)/.test(c) && !/\s-(delete|exec|execdir|ok|fprint)/.test(c))
}
