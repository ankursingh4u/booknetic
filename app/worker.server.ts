import PgBoss from "pg-boss";
import { getRawClient } from "./core/db/client.server";
import { processDueNotifications } from "./modules/comms/dispatch.server";
import { resendEmailSender } from "./modules/comms/send.server";

async function tick(): Promise<void> {
  const client = getRawClient();
  const send = resendEmailSender(process.env.RESEND_API_KEY);
  const summary = await processDueNotifications(client, new Date(), send);
  if (summary.sent || summary.failed) console.log("Booknetic notifications:", summary);
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required to start the worker");

  const boss = new PgBoss(databaseUrl);
  boss.on("error", (error) => console.error("Booknetic worker (pg-boss) error:", error));
  await boss.start();
  await boss.createQueue("notifications-tick");
  await boss.schedule("notifications-tick", "* * * * *", {});
  await boss.work("notifications-tick", async () => { await tick(); });
  console.log("Booknetic worker started");
}

main().catch((error) => {
  console.error("Booknetic worker crashed:", error);
  process.exit(1);
});
