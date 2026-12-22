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

  // Expo hashes only the package.json of a library, so it does not see a change of its native code.
  extraSources: [{ type: "dir", filePath: "../../patches", reasons: ["patchedDependencies"] }],
};

module.exports = config;
