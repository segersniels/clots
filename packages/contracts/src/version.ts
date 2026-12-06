/** Splits a version such as `1.2.3` or `1.2.3-preview.4` into its numbers and its preview number. */
const parseVersion = (version: string) => {
  const [release = "", preview] = version.split("-");

  return {
    parts: release.split(".").map(Number),
    preview: preview === undefined ? undefined : Number(preview.split(".").at(-1)),
  };
};

/**
 * Tells whether version `a` is newer than version `b`. Both have the form `1.2.3`, and a preview
 * build adds a suffix such as `1.2.3-preview.4`. A preview comes before the release of its number,
 * and a later preview is newer.
 */
export const isNewerVersion = (a: string, b: string) => {
  const left = parseVersion(a);
  const right = parseVersion(b);

  for (let index = 0; index < 3; index++) {
    const difference = (left.parts[index] ?? 0) - (right.parts[index] ?? 0);

    if (difference !== 0) {
      return difference > 0;
    }
  }

  // The same number: the release is newer than each of its previews.
  if (left.preview === undefined || right.preview === undefined) {
    return left.preview === undefined && right.preview !== undefined;
  }

  return left.preview > right.preview;
};
