/** Checks whether a failed call carries the typed error of the contract with this tag. */
export const hasErrorTag = (error: unknown, tag: string) =>
  typeof error === "object" && error !== null && "_tag" in error && error._tag === tag;
