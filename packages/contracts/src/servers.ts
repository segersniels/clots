/**
 * Builds the form of a server address that identifies the server: scheme and host in lowercase, with
 * no path or trailing slash. An address without a scheme is `https`. Two spellings of one address give
 * the same string. Contracts run without the `URL` global, so this reads the address by hand.
 */
export const normalizeServerUrl = (address: string) => {
  const trimmed = address.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const [scheme = "", rest = ""] = withScheme.split("://");
  const [host = ""] = rest.split(/[/?#]/);

  return `${scheme.toLowerCase()}://${host.toLowerCase()}`;
};
