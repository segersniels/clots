import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { setStatusBarStyle } from "expo-status-bar";
import { CameraOff, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { AppState, Linking, Modal, Pressable, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** The size of the window that the operator aims at the QR code. */
const WINDOW_SIZE = 248;

/** The width of the scrim around the window. It is a border, so the window keeps its round corners. */
const SCRIM_WIDTH = 1200;

/** How long the scanner says that a QR code is not a server address. */
const WRONG_CODE_MS = 2000;

/** How far a swipe down goes, or how fast, before it closes the scanner. */
const CLOSE_DISTANCE = 120;
const CLOSE_VELOCITY = 800;

/** Checks whether a QR code holds a web address, which is what Preferences shows for a server. */
const isServerAddress = (data: string) => /^https?:\/\/[^\s/?#]+\S*$/i.test(data.trim());

/**
 * Scans the QR code of a server, which Preferences shows on the computer that runs clots. It covers
 * the screen, and the X, the back button or a swipe down closes it.
 */
export function QrScanner({
  open,
  onClose,
  onScan,
}: {
  open: boolean;
  onClose: () => void;
  /** Takes the address in the QR code. The scanner does not close itself. */
  onScan: (address: string) => void;
}) {
  const lessMotion = useReducedMotion();

  return (
    <Modal
      visible={open}
      animationType={lessMotion ? "fade" : "slide"}
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      // The modal of iOS keeps the status bar of the screen under it, unless the style changes after it shows.
      onShow={() => setStatusBarStyle("light", true)}
    >
      <ScannerBody onClose={onClose} onScan={onScan} />
    </Modal>
  );
}

/** The content of the scanner. It mounts with each open, so a new open starts with no wrong code. */
function ScannerBody({
  onClose,
  onScan,
}: {
  onClose: () => void;
  onScan: (address: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const destructive = useCssVariable("--destructive");
  // A first open asks the phone for the camera at once. A blocked camera does not ask.
  const [permission, requestPermission, getPermission] = useCameraPermissions({ request: true });
  const [wrongCode, setWrongCode] = useState(false);
  const scanned = useRef(false);
  const lastWrongCode = useRef<string | null>(null);
  const wrongTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const offset = useSharedValue(0);

  // The operator can allow the camera in the settings of the phone, so the scanner reads the permission again on the way back.
  useMountEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      (state) => state === "active" && void getPermission(),
    );

    return () => {
      subscription.remove();
      clearTimeout(wrongTimer.current);
      setStatusBarStyle("auto", true);
    };
  });

  const scan = (data: string) => {
    // The camera reports a code many times a second, so only the first server address counts.
    if (scanned.current) {
      return;
    }

    if (isServerAddress(data)) {
      scanned.current = true;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onScan(data.trim());

      return;
    }

    // The same wrong code in view gives one error, not one each time the camera reads it.
    if (data === lastWrongCode.current) {
      return;
    }

    lastWrongCode.current = data;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setWrongCode(true);
    clearTimeout(wrongTimer.current);
    wrongTimer.current = setTimeout(() => setWrongCode(false), WRONG_CODE_MS);
  };

  const swipeDown = Gesture.Pan()
    .activeOffsetY(10)
    .onUpdate((event) => {
      offset.set(Math.max(0, event.translationY));
    })
    .onEnd((event) => {
      if (event.translationY > CLOSE_DISTANCE || event.velocityY > CLOSE_VELOCITY) {
        scheduleOnRN(onClose);

        return;
      }

      offset.set(
        withSpring(0, {
          duration: 300,
          dampingRatio: 1,
          velocity: event.velocityY,
          reduceMotion: ReduceMotion.System,
        }),
      );
    });

  const followFinger = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));

  const openSettings = () => {
    // Android asks again after one refusal. Only a camera that the phone blocks needs its settings.
    if (permission?.canAskAgain) {
      void requestPermission();

      return;
    }

    void Linking.openSettings();
  };

  let content = null;
  if (permission?.granted) {
    content = (
      <>
        <CameraView
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => scan(data)}
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
        />
        <View className="flex-1 items-center justify-center">
          <View style={{ width: WINDOW_SIZE, height: WINDOW_SIZE }}>
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: -SCRIM_WIDTH,
                left: -SCRIM_WIDTH,
                width: WINDOW_SIZE + 2 * SCRIM_WIDTH,
                height: WINDOW_SIZE + 2 * SCRIM_WIDTH,
                borderWidth: SCRIM_WIDTH,
                borderRadius: 24 + SCRIM_WIDTH,
                borderColor: "rgba(0, 0, 0, 0.55)",
              }}
            />
            <Animated.View
              className="absolute inset-0 rounded-[24px] border-2"
              style={{
                borderColor: wrongCode ? destructive : "rgba(255, 255, 255, 0.9)",
                transitionProperty: "borderColor",
                transitionDuration: 150,
                transitionTimingFunction: "ease-out",
              }}
            />
          </View>
          {/* The hint keeps two lines of room, so the window does not move when a shorter hint takes its place. */}
          <Text
            accessibilityLiveRegion="polite"
            className="mt-6 min-h-11 px-10 text-center text-[15px] leading-[22px] text-white"
          >
            {wrongCode
              ? "This QR code is not a clots server address."
              : "Scan the QR code in Preferences on the computer that runs clots."}
          </Text>
        </View>
      </>
    );
  } else if (permission?.status === "denied") {
    content = (
      <View className="flex-1 items-center justify-center px-10">
        <CameraOff size={28} color="rgba(255, 255, 255, 0.6)" />
        <Text className="mt-3 text-center text-[15px] leading-[22px] text-white/80">
          The camera is blocked by your phone.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={openSettings}
          className="mt-5 h-11 justify-center rounded-xl bg-white px-5 active:opacity-70"
        >
          <Text className="text-[15px] font-medium text-black">Open settings</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: "black" }}>
      <GestureDetector gesture={swipeDown}>
        <Animated.View className="flex-1 bg-black" style={followFinger}>
          {content}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            hitSlop={2}
            className="absolute left-4 size-10 items-center justify-center rounded-full bg-black/40 active:opacity-70"
            style={{ top: insets.top + 8 }}
          >
            <X size={22} color="white" />
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
