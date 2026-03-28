import { mkdtemp, readFile, rm, writeFile, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const packageDir = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(
  await readFile(path.join(packageDir, "package.json"), "utf8"),
);

const extensionId = `${pkg.publisher}.${pkg.name}`;
const version = pkg.version;
const tempRoot = await mkdtemp(path.join(tmpdir(), "scenario-vsix-"));
const extensionDir = path.join(tempRoot, "extension");
const outputName = `${pkg.name}-${version}.vsix`;
const outputPath = path.join(packageDir, outputName);

await cp(path.join(packageDir, "dist"), path.join(extensionDir, "dist"), {
  recursive: true,
});
await cp(path.join(packageDir, "resources"), path.join(extensionDir, "resources"), {
  recursive: true,
});
await writeFile(
  path.join(extensionDir, "package.json"),
  JSON.stringify(pkg, null, 2),
  "utf8",
);

// Copy workspace dependencies (scenario-core, scenario-extractor, ui-schema)
// into the extension's node_modules so require() resolves at runtime.
const monorepoRoot = path.resolve(packageDir, "../..");
const workspaceDeps = Object.keys(pkg.dependencies ?? {}).filter(
  (dep) => (pkg.dependencies[dep] ?? "").startsWith("workspace:"),
);
for (const dep of workspaceDeps) {
  const depSrc = path.join(monorepoRoot, "packages", dep);
  const depDst = path.join(extensionDir, "node_modules", dep);
  await cp(depSrc, depDst, {
    recursive: true,
    filter: (src) => !src.includes("node_modules") && !src.includes(".test."),
  });
}

await writeFile(
  path.join(tempRoot, "[Content_Types].xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="js" ContentType="application/javascript"/>
  <Default Extension="svg" ContentType="image/svg+xml"/>
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Default Extension="xml" ContentType="text/xml"/>
</Types>
`,
  "utf8",
);

await writeFile(
  path.join(tempRoot, "extension.vsixmanifest"),
  `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${extensionId}" Version="${version}" Publisher="${pkg.publisher}" />
    <DisplayName>${pkg.displayName ?? pkg.name}</DisplayName>
    <Description xml:space="preserve">${pkg.description ?? ""}</Description>
    <Categories>${(pkg.categories ?? ["Other"]).join(",")}</Categories>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" Version="[1.95.0,)" />
  </Installation>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" />
  </Assets>
</PackageManifest>
`,
  "utf8",
);

await rm(outputPath, { force: true });
await execFileAsync(
  "zip",
  ["-qr", outputPath, "[Content_Types].xml", "extension.vsixmanifest", "extension"],
  { cwd: tempRoot },
);

console.log(outputPath);
