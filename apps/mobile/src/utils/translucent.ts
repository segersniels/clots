/**
 * Gives a color token an opacity, because an opacity modifier on a token class has no effect on a
 * phone. The build shortens a token such as `#111111` to `#111`, so this accepts both forms.
 */
export function translucent(hexColor: string, opacity: number) {
  const digits = hexColor.slice(1);
  const sixDigits =
    digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  const alpha = Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0");

  return `#${sixDigits}${alpha}`;
}
