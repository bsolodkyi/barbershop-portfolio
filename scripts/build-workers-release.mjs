import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { neon } from "@neondatabase/serverless";

const target = process.argv[2];
if (target !== "preview" && target !== "production") {
  throw new Error("Use the preview or production Worker build.");
}
const args = ["run", "workers:build"];
if (target === "production") {
  args.push("--", "--config", "wrangler.production.jsonc");
}

const catalogUrl =
  target === "preview" && process.env.PREVIEW_CATALOG_DATABASE_URL;
const catalogDb = catalogUrl ? neon(catalogUrl) : undefined;

async function readCatalogRevision() {
  const [row] = await catalogDb`
    SELECT revision FROM public_content_revision WHERE id = 1
  `;
  if (!row) throw new Error("The preview catalog database needs migrations.");
  return row.revision;
}

function copyPage(route) {
  const file = route === "/" ? "index.html" : `${route.slice(1)}.html`;
  const dest = join(".open-next/assets", file);
  const source = join(".next/server/app", file);
  const { status = 200 } = JSON.parse(
    readFileSync(source.replace(/\.html$/, ".meta"), "utf8"),
  );
  if (status !== 200) {
    throw new Error(`The prerender for ${route} returned HTTP ${status}.`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(source, dest);
}

function verifyCatalogArtifacts() {
  const password = decodeURIComponent(new URL(catalogUrl).password);
  const values = [catalogUrl, password].filter(Boolean);
  for (const entry of readdirSync(".open-next", {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const bytes = readFileSync(join(entry.parentPath, entry.name));
    if (values.some((value) => bytes.includes(value))) {
      throw new Error("A preview catalog credential was found in the bundle.");
    }
  }
}

const initialRevision = catalogDb ? await readCatalogRevision() : undefined;
if (catalogDb) {
  // Next can reuse database HTTP responses from a previous build.
  rmSync(".next/cache/fetch-cache", { recursive: true, force: true });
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
      ...(target === "preview" && {
        PUBLIC_SITE_URL:
          process.env.PUBLIC_SITE_URL ||
          "https://cabinet74-preview.barbershop-project.workers.dev",
      }),
      CABINET_CLOUDFLARE_WORKERS: "1",
      CABINET_CLOUDFLARE_PREVIEW: target === "preview" ? "1" : "0",
      CABINET_STATIC_CATALOG: catalogDb ? "1" : "0",
      ...(catalogDb && { DATABASE_URL: catalogUrl }),
    },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
  if (target === "preview" && result.status === 0) {
    copyPage("/booking");
    if (catalogDb) {
      if ((await readCatalogRevision()) !== initialRevision) {
        throw new Error(
          "The preview catalog changed during the build. Rebuild to publish one revision.",
        );
      }
      for (const route of ["/", "/services", "/barbers", "/reviews"]) {
        copyPage(route);
      }
      const manifest = JSON.parse(
        readFileSync(".next/prerender-manifest.json", "utf8"),
      );
      for (const route of Object.keys(manifest.routes)) {
        if (/^\/services\/[1-9]\d*$/.test(route)) copyPage(route);
      }
      verifyCatalogArtifacts();
    }
  }
} finally {
  for (const probe of moved.reverse()) renameSync(probe.dir, probe.route);
  rmdirSync(stash);
}
