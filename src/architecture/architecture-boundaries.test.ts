import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = path.join(process.cwd(), "src");

function filesUnder(relativeDirectory: string, extensionPattern = /\.(ts|tsx)$/): string[] {
  const directory = path.join(sourceRoot, relativeDirectory);
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return filesUnder(path.relative(sourceRoot, absolutePath), extensionPattern);
    }
    return extensionPattern.test(entry.name) ? [absolutePath] : [];
  });
}

function sourceOf(file: string) {
  return readFileSync(file, "utf8");
}

function lineCount(file: string) {
  return sourceOf(file).split(/\r?\n/).length;
}

describe("architecture boundaries", () => {
  it("keeps shared components limited to layout and generic UI", () => {
    const componentRoot = path.join(sourceRoot, "components");
    const directories = readdirSync(componentRoot)
      .filter((entry) => statSync(path.join(componentRoot, entry)).isDirectory())
      .sort();

    expect(directories).toEqual(["layout", "ui"]);
  });

  it("keeps the domain layer framework and I/O independent", () => {
    const forbiddenImport = /from\s+["'](?:react|next(?:\/|["'])|firebase(?:\/|["'])|@\/(?:components|features|lib|server|services)(?:\/|["']))/;
    const violations = filesUnder("domain")
      .filter((file) => forbiddenImport.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("keeps main app entries as route and layout adapters", () => {
    const violations = filesUnder(path.join("app", "(main)"))
      .filter((file) => lineCount(file) > 20 || /@\/(?:components|domain|lib|services)\//.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("keeps public access pages as feature adapters", () => {
    const publicPages = ["login", "signup", "setup", "change-password", "terms"]
      .map((route) => path.join(sourceRoot, "app", route, "page.tsx"));
    const violations = publicPages
      .filter((file) => lineCount(file) > 3 || !/@\/features\/access\//.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("keeps API route files as server adapters", () => {
    const violations = filesUnder(path.join("app", "api"))
      .filter((file) => path.basename(file) === "route.ts")
      .filter((file) => {
        const source = sourceOf(file);
        return lineCount(file) > 6
          || !/@\/server\/routes\//.test(source)
          || /@\/(?:domain|lib|services)\//.test(source)
          || /firebase-admin/.test(source);
      })
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("does not reintroduce feature-specific shared component folders", () => {
    const forbiddenAliases = /@\/components\/(?:calendar|dashboard|help|modals|onboarding|pwa|settings)\//;
    const violations = filesUnder("features")
      .filter((file) => forbiddenAliases.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("keeps browser I/O behind services and cross-feature imports public", () => {
    const violations = filesUnder("features").flatMap((file) => {
      const source = sourceOf(file);
      const ownFeature = path.relative(path.join(sourceRoot, "features"), file).split(path.sep)[0];
      const reasons: string[] = [];

      if (/from\s+["']firebase(?:\/|["'])|@\/lib\/firebase/.test(source)) {
        reasons.push("direct Firebase import");
      }

      for (const match of source.matchAll(/@\/features\/([^/"']+)(\/[^"']+)?/g)) {
        const [, importedFeature, internalPath] = match;
        const importsPrivatePath = internalPath?.slice(1).includes("/") ?? false;
        if (importedFeature !== ownFeature && importsPrivatePath) {
          reasons.push(`private ${importedFeature} import`);
        }
      }

      return reasons.map((reason) => `${path.relative(sourceRoot, file)}: ${reason}`);
    });

    expect(violations).toEqual([]);
  });
});
