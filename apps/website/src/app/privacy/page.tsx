import type { Metadata } from "next";

import { JsonLd } from "@/components/json-ld";
import { MarkdownView } from "@/components/markdown-view";
import { PageHeader } from "@/components/page-header";
import { parseMarkdown } from "@/lib/markdown";
import { buildBreadcrumbJsonLd, buildPageMetadata, REPOSITORY_URL } from "@/lib/site";

export const metadata: Metadata = buildPageMetadata({
  title: "Privacy policy",
  description:
    "What the Clots apps store, what they send, and who receives it. Clots has no accounts, no ads and no analytics, and your chats stay on your own server.",
  path: "/privacy",
});

/** Holds the text of the policy. Change it together with what the apps, the server or the push relay send. */
const POLICY = parseMarkdown(`
Last updated: December 22, 2026

This policy covers the Clots apps for phone and desktop, the Clots server, the push relay at push.clots.app, and this website. Clots is an open source project by Niels Segers.

## What we do not do

- We have no accounts, so we never ask for your name, email address or password.
- We show no ads, use no analytics, and do not track you.
- We do not sell your data.

## Your chats and files

You run the Clots server yourself, on your own computer. Your bots, messages, files and routines are stored there. The apps connect straight to that server, usually over your own Tailscale network. We cannot see any of it.

## Claude and Anthropic

Your bots are Claude Code sessions. When you send a message or a file to a bot, your server sends it to Anthropic, the company behind Claude, under your own Claude account. The bot also sends what it reads while it works, such as files and web pages. The [privacy policy of Anthropic](https://www.anthropic.com/legal/privacy) covers that data. If you do not want to share something with Anthropic, do not send it to a bot.

## What the app keeps on your phone

The app stores the addresses of your servers, your preferences, your unsent drafts, and the last known list of your bots with one line of their latest message. It removes that list when you remove the server, and all of it when you delete the app.

The app uses the camera only to scan the QR code of a server. It opens only the photos and files that you choose, and sends them only to your server.

## Notifications

Notifications are optional. When you allow them, your phone gets a push token, which is an address for notifications, and gives it to your server. For each notification, your server sends these to our push relay:

- the push token
- the name and ID of the bot
- one line of text: up to 300 characters of the latest message, what the bot does, or that it needs you
- the number for the badge on the app icon

The relay runs on Cloudflare. It passes the notification on to Expo, which passes it on to Apple or Google. These companies can technically read that text.

The relay does not save notifications. It keeps a push token in memory for at most 24 hours, and uses the IP address of your server to limit how many requests it can send. Expo stores push tokens so that it can deliver notifications, and [does not store their text](https://docs.expo.dev/push-notifications/faq/) after delivery.

To stop this, turn off **Notifications** in the preferences of the app. Your server then forgets the push token of your phone.

## App updates

The phone app asks Expo for updates. That request contains your operating system and a random token that does not identify you. [Expo explains it here](https://expo.dev/privacy-explained). The desktop app and the server ask GitHub for new versions.

## Pull requests

When you open a pull request in the app, your phone loads profile pictures from GitHub. GitHub then sees the IP address of your phone.

## This website

This website sets no cookies and has no analytics. It runs on Vercel, and the footer loads one badge from opensourcealternatives.to. Both see your IP address when you visit.

## Deleting your data

Delete a bot to remove its chat from your server, and delete the app to remove its data from your phone. We hold no account or chats that we could delete for you.

## Changes and questions

When this policy changes, we update this page and its date. For questions, [open an issue on GitHub](${REPOSITORY_URL}/issues). Issues are public, so leave out anything private.
`);

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-[1040px] px-5 pt-14 pb-24">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Privacy policy", path: "/privacy" },
        ])}
      />

      <PageHeader
        eyebrow="Privacy"
        title="Privacy policy"
        lead="Your chats stay on your own server. This page says what leaves it, and who receives it."
      />

      <div className="mt-12 max-w-[42rem]">
        <MarkdownView blocks={POLICY.blocks} />
      </div>
    </main>
  );
}
