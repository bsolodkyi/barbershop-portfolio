import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Client } from "pg";
import {
  newStaffPassword,
  staffEmail,
} from "../src/features/admin/staff-credentials.ts";

async function provisionFirstAdmin() {
  const { DATABASE_URL } = process.env;
  const email = staffEmail.safeParse(process.env.BOOKING_OWNER_EMAIL);
  const password = newStaffPassword.safeParse(
    process.env.BOOKING_OWNER_PASSWORD,
  );
  const name = process.env.BOOKING_OWNER_NAME?.trim();
  if (
    !DATABASE_URL ||
    !email.success ||
    !password.success ||
    !name ||
    name.length > 100
  ) {
    console.error(
      "Set DATABASE_URL, BOOKING_OWNER_EMAIL, BOOKING_OWNER_PASSWORD and BOOKING_OWNER_NAME.",
    );
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password.data);
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "cabinet.74/first-admin",
    ]);
    const current = await db.query(
      `SELECT 1 FROM staff_users
       WHERE (role = 'ADMIN' AND access_enabled) OR lower(email) = $1
       LIMIT 1`,
      [email.data],
    );
    if (current.rowCount) {
      await db.query("ROLLBACK");
      console.error(
        "An active administrator or an account with this email already exists.",
      );
      process.exitCode = 1;
      return;
    }

    const userId = randomUUID();
    await db.query(
      `INSERT INTO staff_users (id, name, email, role, "updatedAt")
       VALUES ($1, $2, $3, 'ADMIN', now())`,
      [userId, name, email.data],
    );
    await db.query(
      `INSERT INTO staff_accounts (id, "accountId", "providerId", "userId", password, "updatedAt")
       VALUES ($1, $2, 'credential', $2, $3, now())`,
      [randomUUID(), userId, passwordHash],
    );
    await db.query("COMMIT");
    console.log("The first administrator is ready.");
  } finally {
    await db.end();
  }
}

provisionFirstAdmin().catch(() => {
  console.error(
    "The first administrator could not be created. Check the database connection and migrations.",
  );
  process.exitCode = 1;
});
