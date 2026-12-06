import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmdirSync } from "node:fs";
import { join } from "node:path";

const target = process.argv[2];
if (target !== "preview" && target !== "production") {
  throw new Error("Use the preview or production Worker build.");
}
const args = ["run", "workers:build"];
if (target === "production") {
  args.push("--", "--config", "wrangler.production.jsonc");
}

// The old hosting probes pull in a second Prisma client. Keep them available
// for the spike build and leave them out of release bundles.
mkdirSync(".wrangler", { recursive: true });
const stash = mkdtempSync(".wrangler/hosting-probes-");
const probes = [
  { route: "src/app/hosting-check", dir: join(stash, "pages") },
  { route: "src/app/api/hosting-check", dir: join(stash, "api") },
];
const moved = [];
try {
  for (const probe of probes) {
    renameSync(probe.route, probe.dir);
    moved.push(probe);
  }
  const result = spawnSync("npm", args, {
    env: {
      ...process.env,
      CABINET_CLOUDFLARE_WORKERS: "1",
      CABINET_CLOUDFLARE_PREVIEW: target === "preview" ? "1" : "0",
    },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  for (const probe of moved.reverse()) renameSync(probe.dir, probe.route);
  rmdirSync(stash);
}
