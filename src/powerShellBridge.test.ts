import { describe, expect, it } from "vitest";
import { originPowerShellBridgeScript } from "./powershellBridgeScript.js";

describe("PowerShell bridge script", () => {
  it("stays syntax-clean without PowerShell backticks and defines handlers", () => {
    expect(originPowerShellBridgeScript.length).toBeGreaterThan(2000);
    expect(originPowerShellBridgeScript).not.toContain("`");
    expect(originPowerShellBridgeScript).toContain("Invoke-OriginMethod");
    expect(originPowerShellBridgeScript).toContain("listPages");
    expect(originPowerShellBridgeScript).toContain("inspectGraph");
    expect(originPowerShellBridgeScript).toContain("formatLayerXml");
  });

  it("contains COM cleanup, Origin process snapshot tracking, and VT_I8 double coercion", () => {
    expect(originPowerShellBridgeScript).toContain("Cleanup-Origin");
    expect(originPowerShellBridgeScript).toContain("Resolve-SpawnedOriginPid");
    expect(originPowerShellBridgeScript).toContain("ReleaseComObject");
    expect(originPowerShellBridgeScript).toContain("ConvertTo-OriginComCell");
    expect(originPowerShellBridgeScript).toContain("return ,$matrix");
    expect(originPowerShellBridgeScript).toContain("@N=1; @V=1; doc -s;");
    expect(originPowerShellBridgeScript).toContain("finally");
  });
});
