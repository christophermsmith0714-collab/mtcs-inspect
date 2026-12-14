import express, { type Express } from "express";
import fs from "fs";
import path from "path";

export function serveStatic(app: Express) {
  const distPath = path.resolve(__dirname, "public");
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  // Block direct access to sensitive files — always 404, never serve or fallthrough
  const blockedPaths = /^\/(\.|spcc\.db|data\/|server\/)/i;
  app.use((req, res, next) => {
    if (blockedPaths.test(req.path)) {
      return res.status(404).json({ error: "Not found" });
    }
    next();
  });

  // Only hashed Vite assets are immutable. HTML and service workers must
  // continue to revalidate so installed clients can discover new releases.
  const assetsPath = path.join(distPath, "assets");
  const assets = new Set(fs.readdirSync(assetsPath));
  app.get(/^\/assets\/[\w.-]+\.(js|css)$/, (req, res, next) => {
    const name = path.basename(req.path);
    if (!assets.has(name)) return next();
    const gzip = assets.has(name + ".gz") && req.acceptsEncodings("gzip", "identity") === "gzip";
    res.vary("Accept-Encoding");
    res.type(path.extname(name));
    if (gzip) res.setHeader("Content-Encoding", "gzip");
    res.sendFile(path.join(assetsPath, gzip ? name + ".gz" : name), { immutable: true, maxAge: "1y" });
  });

  app.use(express.static(distPath));

  // fall through to index.html if the file doesn't exist
  app.use("/{*path}", (_req, res) => {
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
