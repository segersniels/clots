/** Writes a color token with six hex digits. The build shortens a token such as `#111111` to `#111`. */
function sixDigitsOf(hexColor: string) {
  const digits = hexColor.slice(1);

  return digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
}

/**
 * Gives a color token an opacity, because an opacity modifier on a token class has no effect on a
 * phone. The build shortens a token such as `#111111` to `#111`, so this accepts both forms.
 */
export function translucent(hexColor: string, opacity: number) {
  const alpha = Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0");

  return `#${sixDigitsOf(hexColor)}${alpha}`;
}

/**
 * Mixes a share of one color token into another, such as a state color into the sheet color. The
 * result is opaque, so it also covers what lies under it.
 */
export function mixColors(hexColor: string, baseColor: string, share: number) {
  const channels = (color: string) =>
    [0, 2, 4].map((start) => parseInt(sixDigitsOf(color).slice(start, start + 2), 16));
  const base = channels(baseColor);
  const mixed = channels(hexColor).map((channel, index) =>
    Math.round(channel * share + base[index]! * (1 - share))
      .toString(16)
      .padStart(2, "0"),
  );

  return `#${mixed.join("")}`;
}
