/**
 * Shows the app icon on the app's background while the app starts its server behind it. It says
 * nothing, so a start after an app update looks like any other start and not like a new setup.
 */
export function Splash() {
  return (
    <div className="flex h-dvh items-center justify-center bg-background select-none [-webkit-app-region:drag]">
      <div className="relative size-28">
        {/**
         * The dark half of the icon matches the dark background, so a faint ring shows the tile's
         * edge. The ring is the icon's own shape, 1 px larger, under the icon, so it follows the
         * rounded corners exactly. The style holds the mask, so its address resolves from the page.
         */}
        <span
          aria-hidden
          className="absolute -inset-px hidden bg-white/10 dark:block"
          style={{ maskImage: "url(icon.svg)", maskSize: "100% 100%" }}
        />
        <img src="icon.svg" alt="" draggable={false} className="relative size-full" />
      </div>
    </div>
  );
}
