import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const schema = "prisma/booking/schema.prisma";
const args = [
  "node_modules/prisma/build/index.js",
  "generate",
  "--config",
  "prisma.booking.config.ts",
];
let workersSchema;

try {
  if (process.env.CABINET_CLOUDFLARE_WORKERS === "1") {
    const source = readFileSync(schema, "utf8");
    const workersSource = source.replace(
      /(runtime\s*=\s*)"nodejs"/,
      '$1"workerd"',
    );
    if (source === workersSource) {
      throw new Error("Expected the booking Prisma runtime to be nodejs.");
    }
    workersSchema = `prisma/booking/.workers-${randomUUID()}.prisma`;
    writeFileSync(workersSchema, workersSource, { flag: "wx" });
    args.push("--schema", workersSchema);
  }

  const result = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (workersSchema) rmSync(workersSchema, { force: true });
}
