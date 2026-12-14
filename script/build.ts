import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile, copyFile, readdir, writeFile } from "fs/promises";
import { gzipSync } from "node:zlib";

// server deps to bundle to reduce openat(2) syscalls
// which helps cold start times
const allowlist = [
  "@google/generative-ai",
  "axios",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "stripe",
  "uuid",
  "ws",
  "xlsx",
  "zod",
  "zod-validation-error",
];

async function buildAll() {
  await rm("dist", { recursive: true, force: true });

  console.log("building client...");
  await viteBuild();

  // Compress the hashed bundles once, instead of on each app launch.
  const assets = "dist/public/assets";
  for (const name of await readdir(assets)) {
    if (!/\.(js|css)$/.test(name)) continue;
    const file = assets + "/" + name;
    await writeFile(file + ".gz", gzipSync(await readFile(file), { level: 9 }));
  }

  console.log("building server...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  await esbuild({
    entryPoints: ["server/index.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: "dist/index.cjs",
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });

  // Copy Python PDF generator into dist so it's available at runtime
  console.log("copying pdf_generator.py...");
  await copyFile("server/pdf_generator.py", "dist/pdf_generator.py");
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
