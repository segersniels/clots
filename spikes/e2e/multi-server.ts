/**
 * Proves that a bot on one clots server messages a bot on a linked server, and gets the answer back.
 * Start two servers first. Test servers have no tailnet address, so this script links each side by
 * hand, which is what `LinkServer` with its link-back does between two servers on the tailnet.
 *
 * Usage:
 *   bun multi-server.ts setup <A url> <A database> <B url> <B database>
 *     Links the servers, creates a project "Spike" on each and one bot on each, then runs the exchange.
 *   bun multi-server.ts offline <A url> <A database>
 *     Asks A's bot to message B's bot while B is stopped.
 */
import { makeClotsClient } from "@clots/client-runtime";
import { Database } from "bun:sqlite";

const [mode, aUrl, aDatabase, bUrl, bDatabase] = process.argv.slice(2) as [
  string,
  string,
  string,
  string,
  string,
];

/** Reads a bot's thread from a server's database, oldest first, without the tool traces. */
const threadOf = (database: string, name: string) =>
  new Database(database, { readonly: true })
    .query<{ role: string; text: string }, [string]>(
      `SELECT messages.role, messages.text FROM messages
       JOIN threads ON threads.id = messages.thread_id
       JOIN bots ON bots.id = threads.bot_id
       WHERE bots.name = ? AND messages.role != 'trace' ORDER BY messages.sequence`,
    )
    .all(name);

/** Waits until the check passes, for at most four minutes. */
const waitFor = async (check: () => boolean) => {
  const until = Date.now() + 240_000;

  while (!check()) {
    if (Date.now() > until) {
      throw new Error("Timed out");
    }

    await Bun.sleep(2000);
  }
};

const print = (label: string, database: string, name: string) => {
  console.log(`--- ${label}: @${name}`);
  for (const message of threadOf(database, name)) {
    console.log(`${message.role}: ${message.text}`);
  }
};

const a = makeClotsClient(aUrl);

if (mode === "setup") {
  const b = makeClotsClient(bUrl);
  await a.linkServer(bUrl, false);
  await b.linkServer(aUrl, false);

  // Two projects with the same name and different ids: linked servers match them by name.
  const [aProject, bProject] = await Promise.all([
    a.createProject("Spike", null),
    b.createProject("Spike", null),
  ]);

  const alpha = await a.createBot({
    name: "Alpha",
    instructions:
      "You are a test bot. Keep each answer to one short line. When a message from another bot arrives, reply 'received' in plain text and use no tools.",
    color: "red",
    shape: "drop",
    projectId: aProject.id,
  });
  const beta = await b.createBot({
    name: "Beta",
    instructions:
      "You are a test bot. When a bot asks you something, answer it with send_bot_message in one short line. Do nothing else.",
    color: "orange",
    shape: "bean",
    projectId: bProject.id,
  });
  await Promise.all([a.setBotModel(alpha.id, "haiku"), b.setBotModel(beta.id, "haiku")]);

  // The linked servers' bot lists arrive over their streams, so A must see Beta before Alpha looks it up.
  await Bun.sleep(4000);
  await a.sendMessage(
    alpha.id,
    crypto.randomUUID(),
    "Use send_bot_message to ask @Beta: 'Reply with the word pong.' Do nothing else.",
  );

  await waitFor(() => threadOf(aDatabase, "Alpha").some((message) => message.role === "bot"));
  await waitFor(() => threadOf(aDatabase, "Alpha").at(-1)?.role === "assistant");
  print("A", aDatabase, "Alpha");
  print("B", bDatabase, "Beta");
  await b.dispose();
}

if (mode === "offline") {
  const alphaId = new Database(aDatabase, { readonly: true })
    .query<{ id: string }, []>("SELECT id FROM bots WHERE name = 'Alpha'")
    .get()!.id;
  const before = threadOf(aDatabase, "Alpha").length;

  await a.sendMessage(
    alphaId as never,
    crypto.randomUUID(),
    "Use send_bot_message to send @Beta the text 'ping'. Then repeat the tool result word for word.",
  );
  await waitFor(() => {
    const thread = threadOf(aDatabase, "Alpha");

    return thread.length > before + 1 && thread.at(-1)?.role === "assistant";
  });
  print("A", aDatabase, "Alpha");
}

await a.dispose();
