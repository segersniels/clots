import { addFailureText, SELF_HOSTING_GUIDE, type AddServerFailure } from "@clots/client-runtime";
import { SERVER_PATH } from "@clots/contracts";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ArrowUpRight, Globe, RotateCw, ScanQrCode, X } from "lucide-react-native";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Alert, Linking, Pressable, ScrollView, Text as ReactNativeText, View } from "react-native";
import { KeyboardAvoidingView, KeyboardEvents } from "react-native-keyboard-controller";
import Animated, { Easing, FadeIn, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Character } from "@/components/character";
import { Spinner } from "@/components/ui/spinner";
import { MONO_FAMILY, Text, TextInput } from "@/components/ui/text";
import { registerPhone } from "@/components/bot-notifications";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { addServer, WorkTogetherCheckbox } from "@/screens/account/servers";
import { connectToServer, server, toServerOrigin } from "@/utils/server";
import { translucent } from "@/utils/translucent";

/** Where the screen is in a connection to the server that the operator entered. */
type Connection =
  | { readonly name: "idle" }
  | { readonly name: "connecting" }
  /** `code` is the cause of a server that did not answer. A server that answered but cannot be added has none. */
  | { readonly name: "failed"; readonly title: string; readonly code: string | null };

/** How long the screen waits for an answer of the server. */
const ANSWER_TIMEOUT_MS = 10_000;

/** Brings the failure in with a fade only. */
const FAILURE_IN = FadeIn.duration(150)
  .easing(Easing.bezier(0.23, 1, 0.32, 1))
  .reduceMotion(ReduceMotion.System);

/** Reduces an address such as `https://clots.example.ts.net/` to its host, for the field and the error message. */
const hostOf = (address: string) => address.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

/** Checks whether a QR code holds a web address, which is what Preferences shows for a server. */
const isServerAddress = (data: string) => /^https?:\/\/[^\s/?#]+\S*$/i.test(data);

/** Splits a typed address into its scheme, such as `http://`, and the rest. An address with no scheme has none. */
const splitScheme = (address: string) => {
  const [, scheme, rest] = /^(https?:\/\/)?(.*)$/.exec(address) as unknown as [
    string,
    string | undefined,
    string,
  ];

  return { scheme, rest };
};

/** Asks the server for its descriptor. Returns what went wrong, or `null` when a clots server answered. */
async function findConnectionError(origin: string) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), ANSWER_TIMEOUT_MS);

  try {
    const response = await fetch(origin + SERVER_PATH, { signal: timeout.signal });

    if (response.status === 403) {
      const body = await response.text().catch(() => "");

      return body.includes("not admitted")
        ? "This Tailscale account is not admitted"
        : "Access denied (HTTP 403)";
    }

    if (response.status === 502 || response.status === 503) {
      return `Server not reachable behind Tailscale (HTTP ${response.status})`;
    }

    if (!response.ok) {
      return `HTTP ${response.status}`;
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const descriptor = (await response.json().catch(() => null)) as { name?: unknown } | null;

      return typeof descriptor?.name === "string" ? null : "Not a clots server";
    }

    // Older clots servers without `/server` fall back to the SPA shell.
    const html = await response.text().catch(() => "");

    return html.includes("<title>Clots</title>") ? null : "Not a clots server";
  } catch (error) {
    if (timeout.signal.aborted) {
      return "No answer in 10 seconds";
    }

    const message = error instanceof Error ? error.message : String(error);

    // Android names the cause in a long sentence, such as `java.net.UnknownHostException: Unable to…`.
    return /\w+Exception/.exec(message)?.[0] ?? message;
  } finally {
    clearTimeout(timer);
  }
}

/** Shows a piece of code in a line of text. */
function Code({ children, size }: { children: string; size: number }) {
  return (
    <ReactNativeText style={{ fontFamily: MONO_FAMILY, fontSize: size }}>
      {children}
    </ReactNativeText>
  );
}

/**
 * Connects the app to a clots server. It is the first screen of a phone with no server, and the
 * screen that adds another server from the account.
 */
export function Connect() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ add?: string }>();
  // The account pushes this screen over the bot list to add a server. A phone with no server opens it with nothing under it.
  const [current] = useState(() => (params.add === "true" ? server.get() : null));
  const adding = current !== null;
  const [scheme, setScheme] = useState("https://");
  const [address, setAddress] = useState("");
  const [together, setTogether] = useState(true);
  const [connection, setConnection] = useState<Connection>({ name: "idle" });
  const [keyboardShown, setKeyboardShown] = useState(false);
  const [, requestCameraPermission] = useCameraPermissions();
  const scanSubscription = useRef<ReturnType<typeof CameraView.onModernBarcodeScanned> | null>(
    null,
  );
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const muted = useCssVariable("--muted");
  const mutedForeground = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const primaryForeground = useCssVariable("--primary-foreground");
  const destructive = useCssVariable("--destructive");
  const attention = useCssVariable("--attention");
  const fieldFill = translucent(muted, 0.6);
  const connecting = connection.name === "connecting";
  const failed = connection.name === "failed";
  const empty = address.trim() === "";
  // An operator who adds a server has a server already. The keyboard takes the room of the help.
  const showsHelp = !adding && !keyboardShown;

  useMountEffect(() => {
    const shows = KeyboardEvents.addListener("keyboardWillShow", () => setKeyboardShown(true));
    const hides = KeyboardEvents.addListener("keyboardWillHide", () => setKeyboardShown(false));

    return () => {
      shows.remove();
      hides.remove();
      scanSubscription.current?.remove();
    };
  });

  const fail = (title: string, code: string | null) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setConnection({ name: "failed", title, code });
  };

  /** Connects to the address in the field, or to a scanned address, which the field does not hold yet. */
  const connect = async (typed = scheme + address) => {
    if (hostOf(typed).trim() === "" || connecting) {
      return;
    }

    const origin = toServerOrigin(typed);
    setConnection({ name: "connecting" });
    const error = await findConnectionError(origin);

    if (error !== null) {
      fail(`Could not reach ${hostOf(origin)}`, error);

      return;
    }

    if (adding) {
      try {
        await addServer(current.client, origin, together);
      } catch (failure) {
        fail(addFailureText(failure as AddServerFailure, hostOf(origin)), null);

        return;
      }

      // The preferences open again, so the operator sees the new server and its link.
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
      router.push("/preferences");

      return;
    }

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    connectToServer(origin);
    // The operator just chose this server, so now is the moment to ask for its notifications.
    registerPhone(server.get()!.client, true).catch(() => undefined);
    router.replace("/");
  };

  /** Opens the scanner of the system: VisionKit on iOS and the Google code scanner on Android. */
  const scan = async () => {
    // The scanner of iOS needs the camera, and the Google code scanner of Android needs no permission.
    if (process.env.EXPO_OS === "ios") {
      const permission = await requestCameraPermission();

      if (!permission.granted) {
        Alert.alert(
          "Camera is off",
          "Allow the camera for Clots in Settings to scan the QR code of a server.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "Open Settings", onPress: () => void Linking.openSettings() },
          ],
        );

        return;
      }
    }

    // An operator who closed the last scanner left its listener, so a new scan replaces it.
    scanSubscription.current?.remove();
    scanSubscription.current = CameraView.onModernBarcodeScanned(({ data }) => takeScan(data));

    try {
      await CameraView.launchScanner({ barcodeTypes: ["qr"] });
    } catch {
      scanSubscription.current.remove();
      scanSubscription.current = null;
      fail("This phone cannot scan QR codes", null);
    }
  };

  /** Shows a scanned address in the field, as if the operator typed it, and connects to it at once. */
  const takeScan = (data: string) => {
    // The scanner reports a code many times a second, so only the first one of a scan counts.
    if (scanSubscription.current === null) {
      return;
    }

    scanSubscription.current.remove();
    scanSubscription.current = null;
    void CameraView.dismissScanner();
    const scanned = data.trim();

    if (!isServerAddress(scanned)) {
      fail("This QR code is not a clots server address", null);

      return;
    }

    const typed = splitScheme(scanned);
    setScheme(typed.scheme ?? scheme);
    setAddress(typed.rest.replace(/\/+$/, ""));
    void connect(scanned);
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      // The class name layer does not reach this component, so its size is a style.
      style={{ flex: 1 }}
    >
      <Stack.Screen options={{ headerShown: adding }} />
      <ScrollView
        ref={scroller}
        keyboardShouldPersistTaps="handled"
        // The field, the button and the failure stay above the keyboard when the block is higher than the room.
        onContentSizeChange={() => keyboardShown && scroller.current?.scrollToEnd()}
        className="bg-background"
        contentContainerClassName="grow px-4"
        contentContainerStyle={{
          paddingTop: adding ? 0 : insets.top,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <View className={`flex-1 ${keyboardShown ? "justify-end pb-4" : "justify-center"}`}>
          <View className="mb-6 flex-row items-end justify-center gap-4">
            <Character shape="trio" color="red" size={44} />
            <Character shape="tumble" color="pink" size={56} />
            <Character shape="grape" color="blue" size={44} />
          </View>
          <Text className="text-center text-[24px] leading-[30px] font-semibold tracking-[-0.36px] text-foreground">
            Connect to your clots server
          </Text>
          <Text className="mt-2 text-center text-[15px] leading-[22px] text-muted-foreground">
            Enter the address of the clots server on your tailnet. This phone must be signed in to
            the same Tailscale network.
          </Text>

          <View className="mt-7 gap-2">
            <Text className="text-sm font-medium text-foreground">Server address</Text>
            <View
              className={`h-11 flex-row items-center gap-2 rounded-xl px-3 ${connecting ? "opacity-50" : ""}`}
              style={{
                backgroundColor: fieldFill,
                borderWidth: 1,
                borderColor: failed ? destructive : "transparent",
              }}
            >
              <Globe size={16} color={mutedForeground} />
              <Text className="text-[15px] text-muted-foreground">{scheme}</Text>
              <TextInput
                value={address}
                // A scheme that the operator types moves to the label before the field.
                onChangeText={(text) => {
                  const typed = splitScheme(text);
                  setScheme(typed.scheme ?? scheme);
                  setAddress(typed.rest);
                }}
                onSubmitEditing={() => void connect()}
                accessibilityLabel="Server address"
                placeholder="clots.your-tailnet.ts.net"
                placeholderTextColor={mutedForeground}
                selectionColor={attention}
                cursorColor={attention}
                editable={!connecting}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                keyboardType="url"
                returnKeyType="go"
                className="flex-1 text-[15px] text-foreground"
                // Android gives a text field a padding of its own, which would move the text off the middle.
                style={{ padding: 0 }}
              />
              {!connecting && CameraView.isModernBarcodeScannerAvailable && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Scan QR code"
                  onPress={() => void scan()}
                  hitSlop={13}
                  className="active:opacity-70"
                >
                  <ScanQrCode size={18} color={foreground} />
                </Pressable>
              )}
            </View>
            <Text className="text-sm text-muted-foreground">
              Find it in Preferences on the computer that runs clots, or scan its QR code.
            </Text>
            {adding && <WorkTogetherCheckbox checked={together} onChange={setTogether} />}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: empty || connecting, busy: connecting }}
            disabled={empty || connecting}
            onPress={() => void connect()}
            pressRetentionOffset={12}
            className="mt-4"
          >
            {({ pressed }) => (
              <Animated.View
                className={`h-11 flex-row items-center justify-center gap-2 rounded-xl bg-primary ${empty || connecting ? "opacity-50" : ""}`}
                style={{
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                  transitionProperty: "transform",
                  transitionDuration: 100,
                  transitionTimingFunction: "ease-out",
                }}
              >
                {connecting && <Spinner size={16} color={primaryForeground} />}
                <Text className="text-[15px] font-medium text-primary-foreground">Connect</Text>
              </Animated.View>
            )}
          </Pressable>

          {failed && (
            <Animated.View entering={FAILURE_IN} className="mt-5 flex-row gap-3">
              <View className="mt-0.5 size-5 items-center justify-center rounded-full bg-destructive">
                <X size={14} color="#ffffff" strokeWidth={3} />
              </View>
              <View className="shrink">
                <Text className="text-[15px] leading-[22px] font-medium text-destructive">
                  {connection.title}
                </Text>
                {connection.code !== null && (
                  <Text className="mt-1 text-sm text-muted-foreground">
                    Check that the clots server runs, and that this phone is signed in to Tailscale.
                  </Text>
                )}
                {/* A failed scan leaves the field empty, so there is no address to try again. */}
                {(!empty || connection.code !== null) && (
                  <View className="mt-3 flex-row flex-wrap items-center gap-2">
                    {!empty && (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void connect()}
                        hitSlop={6}
                        className="h-8 flex-row items-center gap-1.5 rounded-[10px] bg-secondary px-2.5 active:opacity-70"
                      >
                        <RotateCw size={14} color={foreground} />
                        <Text className="text-sm font-medium text-foreground">Try again</Text>
                      </Pressable>
                    )}
                    {connection.code !== null && (
                      <View className="rounded-md px-2 py-1" style={{ backgroundColor: fieldFill }}>
                        <ReactNativeText
                          selectable
                          style={{ fontFamily: MONO_FAMILY, fontSize: 12, color: foreground }}
                        >
                          {connection.code}
                        </ReactNativeText>
                      </View>
                    )}
                  </View>
                )}
              </View>
            </Animated.View>
          )}

          {/* The help follows the form, so the two stay together in the middle of a tall screen. */}
          {showsHelp && (
            <View className="mt-10">
              <Text className="text-sm font-medium text-foreground">No server yet?</Text>
              <View className="mt-2 gap-1.5">
                <HelpStep number={1}>
                  On the machine that will run your bots, follow the self-hosting guide.
                </HelpStep>
                <HelpStep number={2}>
                  Run{" "}
                  <ReactNativeText style={{ backgroundColor: fieldFill }}>
                    {"\u2009"}
                    <Code size={13}>clots up</Code>
                    {"\u2009"}
                  </ReactNativeText>
                  . It prints a Tailscale login link and then the server address.
                </HelpStep>
                <HelpStep number={3}>Enter that address above.</HelpStep>
              </View>
              <Pressable
                accessibilityRole="link"
                onPress={() => void WebBrowser.openBrowserAsync(SELF_HOSTING_GUIDE)}
                hitSlop={12}
                className="mt-3 flex-row items-center gap-1 self-start active:opacity-70"
              >
                <Text className="text-sm font-medium text-foreground underline">
                  Read the self-hosting guide
                </Text>
                <ArrowUpRight size={14} color={foreground} />
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** One numbered step of the help. */
function HelpStep({ number, children }: { number: number; children: ReactNode }) {
  return (
    <View className="flex-row">
      <Text className="w-5 text-sm text-muted-foreground">{number}.</Text>
      <Text className="shrink text-sm text-muted-foreground">{children}</Text>
    </View>
  );
}
