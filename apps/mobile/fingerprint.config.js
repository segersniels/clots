/**
 * Decides which changes give the app a new runtime version, so that an update reaches only the
 * builds it fits. A config replaces the skips of the default "balanced" preset, so this list keeps
 * them, and adds the package.json scripts: a script such as typecheck never goes in the app.
 *
 * @type {import("expo/fingerprint").Config}
 */
const config = {
  sourceSkips: [
    "ExpoConfigVersions",
    "ExpoConfigRuntimeVersionIfString",
    "EasJson",
    "Easignore",
    "AutolinkingConfigPaths",
    "PackageJsonScriptsAll",
  ],
};

module.exports = config;
