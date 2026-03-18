import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build } from "esbuild";

const uiEntry = fileURLToPath(new URL("../src/ui.ts", import.meta.url));
const uiOutfile = fileURLToPath(new URL("../dist/ui.js", import.meta.url));
const distDir = fileURLToPath(new URL("../dist/", import.meta.url));

await mkdir(distDir, { recursive: true });

await build({
  entryPoints: [uiEntry],
  bundle: true,
  format: "iife",
  minify: true,
  outfile: uiOutfile,
});

const htmlTemplate = await readFile(
  new URL("../src/ui.html", import.meta.url),
  "utf8",
);
const uiJs = (await readFile(new URL("../dist/ui.js", import.meta.url), "utf8")).replaceAll(
  "</script",
  "<\\/script",
);
const finalHtml = htmlTemplate.replace("__UI_BUNDLE__", uiJs);

await writeFile(new URL("../dist/ui.html", import.meta.url), finalHtml, "utf8");

const codeJs = [
  `const uiHtml = ${JSON.stringify(finalHtml)};`,
  "figma.showUI(uiHtml, { width: 960, height: 720 });",
  "figma.ui.onmessage = (message) => {",
  '  if (message.type === "notify" && message.message) {',
  "    figma.notify(message.message);",
  "  }",
  "};",
  "",
].join("\n");

await writeFile(new URL("../dist/code.js", import.meta.url), codeJs, "utf8");
