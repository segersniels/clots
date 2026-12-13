"use client";

import { ArrowUpRight, Download } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { RELEASE_URL, REPOSITORY_URL } from "@/lib/site";

/** The app download for each supported desktop platform. */
const DOWNLOADS = {
  mac: { label: "Download for macOS", url: `${RELEASE_URL}/Clots.dmg` },
  linuxX64: { label: "Download for Linux", url: `${RELEASE_URL}/Clots-x86_64.AppImage` },
  linuxArm64: { label: "Download for Linux", url: `${RELEASE_URL}/Clots-arm64.AppImage` },
};

/** The browser API that names the CPU. Chromium has it, and its user agent says x86_64 on every Linux CPU. */
interface UserAgentData {
  getHighEntropyValues: (hints: ReadonlyArray<string>) => Promise<{ architecture?: string }>;
}

/** Set when the browser reports an ARM CPU. Firefox says so in its user agent, Chromium only through `userAgentData`. */
let armCpu = false;

/** Picks the app download for the visitor's system. Every other system gets the macOS app. */
const visitorDownload = () => {
  const { userAgent } = navigator;

  if (!userAgent.includes("Linux") || userAgent.includes("Android")) {
    return DOWNLOADS.mac;
  }

  return armCpu || /aarch64|arm64/.test(userAgent) ? DOWNLOADS.linuxArm64 : DOWNLOADS.linuxX64;
};

/** Asks Chromium for the CPU once, and shows the arm64 download when it reports ARM. */
const subscribeToCpu = (onChange: () => void) => {
  const userAgentData = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;

  void userAgentData?.getHighEntropyValues(["architecture"]).then(({ architecture }) => {
    armCpu = architecture === "arm";
    onChange();
  });

  return () => undefined;
};

/** Draws the GitHub mark. Lucide no longer ships brand icons. */
export function GitHubIcon({ className = "size-[17px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.4-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

/** Renders the OS-aware download button and secondary GitHub link. */
export function DownloadActions({
  onHoverDownload,
  compact = false,
}: {
  onHoverDownload?: () => void;
  compact?: boolean;
}) {
  // The static page renders the macOS link, and the browser swaps in the Linux download when appropriate.
  const download = useSyncExternalStore(subscribeToCpu, visitorDownload, () => DOWNLOADS.mac);

  if (compact) {
    return (
      <div className="inline-flex flex-col items-center gap-3.5">
        <Button
          nativeButton={false}
          render={<a href={download.url} />}
          onPointerEnter={onHoverDownload}
          className="h-11 gap-2 rounded-full pr-5 pl-4 text-sm transition-[opacity,scale] hover:bg-primary hover:opacity-90 focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention"
        >
          <Download className="size-4" />
          {download.label}
        </Button>
        <a
          href={REPOSITORY_URL}
          className="inline-flex items-center gap-1.5 rounded-full text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention"
        >
          <GitHubIcon className="size-4" />
          GitHub
          <ArrowUpRight className="size-3" />
        </a>
      </div>
    );
  }

  return (
    <>
      <Button
        nativeButton={false}
        render={<a href={download.url} />}
        onPointerEnter={onHoverDownload}
        className="mt-9 h-[54px] gap-2.5 rounded-full pr-[26px] pl-[22px] text-base transition-[opacity,scale] hover:bg-primary hover:opacity-90 focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention"
      >
        <Download className="size-[19px]" />
        {download.label}
      </Button>
      <div>
        <a
          href={REPOSITORY_URL}
          className="mt-[18px] inline-flex items-center gap-2 rounded-full text-[15px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention"
        >
          <GitHubIcon />
          Open source on GitHub
          <ArrowUpRight className="size-[13px]" />
        </a>
      </div>
    </>
  );
}
