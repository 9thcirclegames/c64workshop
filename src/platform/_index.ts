// hard-code platform files for esbuild code-splitting

export function importPlatform(name: string) : Promise<any> {
    switch (name) {
      case "c64": return import("../platform/c64");
      default: throw new Error(`Platform not recognized: '${name}'`)
    }
}
