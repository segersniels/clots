# Remote access with Tailscale

The clots server binds strictly to loopback (`127.0.0.1`). To reach your bots from your phone, laptop, or another desktop, clots runs a lightweight sidecar on your [Tailscale](https://tailscale.com) network. There is no hosted server, no clots account, and no router ports to open.

## How it works

The sidecar (`apps/sidecar`) is a small Go binary built on [tsnet](https://tailscale.com/kb/1244/tsnet). When remote access is enabled, the server launches it automatically:

1. Joins your tailnet as its own node named `clots`.
2. Serves HTTPS at `https://clots.<your-tailnet>.ts.net` using an automatic Tailscale certificate.
3. Identifies each incoming caller via Tailscale `WhoIs` and admits or rejects the request.
4. Proxies admitted traffic to the clots server on `127.0.0.1:4587`.

You never need to run or configure the sidecar manually.

## Set up on a standalone server

Run `clots up` on your server (see [Installing & building](./install.md)). It prints a Tailscale sign-in link and QR code—open the link and approve the `clots` node.

Your tailnet must have HTTPS certificates enabled. If they aren't enabled yet, `clots up` will let you know. Turn them on in the Tailscale admin console under **DNS → HTTPS Certificates**: <https://login.tailscale.com/admin/dns>.

Once ready, `clots up` prints your server's URL and a QR code. Open that URL in a browser on any device connected to your tailnet, connect to it from the mobile app, or enter it in the [Clots desktop app](./desktop.md) under **On another machine**:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/setup-remote-dark.png" />
  <img src="./assets/setup-remote-light.png" alt="The Clots app connects to a clots server on another machine: the server address field with Connect, and the steps for a new server" width="70%" />
</picture>

## Turn it on in the app

When you set up the desktop app with **On this machine**, remote access starts off. To enable it from that Mac:

1. Click the account icon at the bottom of the sidebar and open **Preferences**.
2. Turn on **Expose over Tailscale**.
3. Click **Sign in**, log in to Tailscale in your browser, and approve the `clots` node (only needed the first time).

Once connected, **Preferences** displays your server URL along with a QR code button for your phone. Your choice is saved in `~/.clots/remote-access` and persists across restarts and updates.

> [!NOTE]
> The URL stays reachable only while the Clots app is running and your Mac is awake. Also, you can only turn remote access off from the host machine itself so a remote client cannot accidentally lock itself out.

## Access control

By default, the sidecar uses `tailscale_owner` admission mode: only the Tailscale user who authenticated the `clots` node is allowed to connect. Other users on the tailnet and tagged devices receive `403 Forbidden`.

The sidecar also supports `--admission tailscale_identified` to allow any authenticated user on the tailnet, though the clots server does not expose a setting for this yet.

For every admitted request, the sidecar sets the `Clots-User-Login` header to the caller's Tailscale login (stripping any client-supplied value).

The server also checks the address that each request is for. It accepts only a loopback address (`127.0.0.1`, `localhost`) or its own Tailscale name. Any other address receives `403 Forbidden`, with the message "clots: this page may not use this server". This blocks DNS rebinding attacks. It also blocks setups that reach the server under another name, such as the Android emulator on `10.0.2.2`, or a reverse proxy with your own domain while `CLOTS_TAILNET=off`.

## Sidecar state and cleanup

The sidecar stores its Tailscale state in `~/.clots/tailscale/` and writes `status.json`, which `clots up`, `clots status`, and **Preferences** read:

| `state` | Meaning |
| --- | --- |
| `starting` | The sidecar is connecting to Tailscale or provisioning its HTTPS certificate |
| `needs_login` | Open `authUrl` to authenticate the `clots` node (or approve it in the admin console when Device Approval is on) |
| `needs_https` | Enable MagicDNS and HTTPS certificates in your Tailscale DNS settings |
| `ready` | The server is reachable at `url` |

To use a custom Tailscale node name (useful when running clots on multiple machines), set `CLOTS_TAILNET_HOSTNAME` before running `clots up` or `clots serve`. Set `CLOTS_TAILNET_DEBUG=1` to include verbose `tsnet` logs in stderr.

To remove the node completely and sign in fresh, delete it in the Tailscale admin console and run `clots tailscale reset` (which clears `~/.clots/tailscale/`).
