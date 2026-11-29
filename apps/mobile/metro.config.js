const { sep } = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withReactNativeCSS } = require("react-native-css/metro");

const defaultConfig = getDefaultConfig(__dirname);

/**
 * This is what `withNativewind` does, but with the app's own copy of react-native-css. Bun can
 * install a second copy for nativewind, and the resolver then takes the components of the app's
 * copy for foreign code, sends their `react-native` import back to themselves, and the app
 * crashes with "Maximum call stack size exceeded".
 */
const config = withReactNativeCSS(defaultConfig, {
  globalClassNamePolyfill: true,
  // The default is 14. With 16, a class gives the same size here as in the web client.
  inlineRem: 16,
  typescriptEnvPath: "nativewind-env.d.ts",
});

const resolveWithCss = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  /**
   * react-native-css gives foreign code its own copy of `react-native`, and that copy has no
   * `AssetRegistry`. expo-asset needs it to load a file, such as the font of the app, so
   * expo-asset gets the real `react-native`.
   */
  if (
    moduleName === "react-native" &&
    context.originModulePath.includes(`${sep}expo-asset${sep}`)
  ) {
    const resolveWithoutCss = defaultConfig.resolver.resolveRequest ?? context.resolveRequest;

    return resolveWithoutCss(context, moduleName, platform);
  }

  return resolveWithCss(context, moduleName, platform);
};

module.exports = config;
