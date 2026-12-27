// The converter that Qwen4-35B-A3B wrote on 2026-12-28 and called "verified
// working": its converter.js, word for word, but for the types and for the page,
// which is given to it here. The figure TypeOrSet runs it.

export type Name = 'celsius' | 'fahrenheit'

/** What it uses of a field on a page. */
interface Field {
  value: string
  addEventListener(type: 'input' | 'blur', listener: () => void): void
}

export function qwenConverter(document: { getElementById(id: string): Field }): void {
  const celsiusInput = document.getElementById("celsius");
  const fahrenheitInput = document.getElementById("fahrenheit");

  const toFahrenheit = (c: number) => c * 9 / 5 + 32;
  const toCelsius = (f: number) => (f - 32) * 5 / 9;

  // Round to 2 decimals but strip trailing zeros: 212, 37.5, 33.33
  const format = (n: number) => Number(n.toFixed(2)).toString();

  let activeField: string | null = null; // which field the user is typing in

  celsiusInput.addEventListener("input", () => {
    if (activeField === "celsius") return; // don't fight the typist
    activeField = "celsius";
    const c = parseFloat(celsiusInput.value);
    fahrenheitInput.value = Number.isNaN(c) ? "" : format(toFahrenheit(c));
  });

  fahrenheitInput.addEventListener("input", () => {
    if (activeField === "fahrenheit") return;
    activeField = "fahrenheit";
    const f = parseFloat(fahrenheitInput.value);
    celsiusInput.value = Number.isNaN(f) ? "" : format(toCelsius(f));
  });

  // When focus leaves a field, allow the other one to drive again.
  celsiusInput.addEventListener("blur", () => { activeField = null; });
  fahrenheitInput.addEventListener("blur", () => { activeField = null; });
}

/** What the other field should show, worked out apart from Qwen's code. */
export function rightFor(name: Name, value: string): string {
  const n = parseFloat(value)
  if (Number.isNaN(n)) return ''
  return String(Math.round((name === 'celsius' ? n * 1.8 + 32 : (n - 32) / 1.8) * 100) / 100)
}

/** Whether a field shows what it should, give or take the last decimal. */
export const isRight = (shown: string, right: string): boolean => (shown && right ? Math.abs(Number(shown) - Number(right)) < 0.015 : shown === right)
