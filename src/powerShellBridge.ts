import { spawn, ChildProcessWithoutNullStreams, execFile, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { once } from "node:events";
import { promisify } from "node:util";
import { originPowerShellBridgeScript } from "./powershellBridgeScript.js";
import { OriginBridge } from "./types.js";

const execFileAsync = promisify(execFile);
const DEFAULT_TIMEOUT_MS = 30000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 300000;

let resolvedExecutable: string | undefined;

function getPreferredPowerShell(): string {
  if (resolvedExecutable) {
    return resolvedExecutable;
  }
  if (process.env.ORIGIN_MCP_POWERSHELL_PATH) {
    resolvedExecutable = process.env.ORIGIN_MCP_POWERSHELL_PATH;
    return resolvedExecutable;
  }
  if (process.platform !== "win32") {
    resolvedExecutable = "pwsh";
    return resolvedExecutable;
  }
  try {
    execSync("where.exe pwsh", { stdio: "ignore" });
    resolvedExecutable = "pwsh";
  } catch {
    resolvedExecutable = "powershell.exe";
  }
  return resolvedExecutable;
}

function resolveTimeoutMs(overrideMs?: number): number {
  if (typeof overrideMs === "number" && Number.isFinite(overrideMs)) {
    return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(overrideMs)));
  }
  const envTimeout = Number(process.env.ORIGIN_MCP_TIMEOUT_MS);
  if (Number.isFinite(envTimeout) && envTimeout > 0) {
    return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(envTimeout)));
  }
  return DEFAULT_TIMEOUT_MS;
}

/**
 * Terminates a tracked Origin COM host process only when its PID still maps to an
 * Origin*.exe executable, preventing orphaned zombie processes after timeouts.
 */
export async function terminateTrackedOriginProcess(pid: number): Promise<boolean> {
  if (process.platform !== "win32" || !Number.isInteger(pid) || pid <= 0) {
    return false;
  }

  try {
    const { stdout } = await execFileAsync(
      "tasklist.exe",
      ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 4000 }
    );
    const trimmed = stdout.trim();
    if (!trimmed || /^INFO:/i.test(trimmed)) {
      return false;
    }
    const firstCol = trimmed.split(",")[0]?.replace(/^"|"$/g, "") ?? "";
    if (!/^origin/i.test(firstCol)) {
      return false;
    }

    await execFileAsync("taskkill.exe", ["/F", "/T", "/PID", String(pid)], {
      windowsHide: true,
      timeout: 5000
    });
    console.error(`[originpro-mcp] Terminated lingering Origin process tree PID ${pid} (${firstCol}).`);
    return true;
  } catch {
    return false;
  }
}

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

interface BridgeResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export class PowerShellOriginBridge implements OriginBridge {
  private process?: ChildProcessWithoutNullStreams;
  private scriptPath?: string;
  private nextId = 1;
  private originPid = 0;
  private readonly pending = new Map<number, PendingRequest>();
  private queue: Promise<unknown> = Promise.resolve();

  isRunning(): boolean {
    return this.process !== undefined && this.process.exitCode === null;
  }

  getTrackedOriginPid(): number {
    return this.originPid;
  }

  async request<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs?: number
  ): Promise<T> {
    const run = () => this.executeRequest<T>(method, params, timeoutMs);
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => {},
      () => {}
    );
    return result;
  }

  private async executeRequest<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    requestedTimeoutMs?: number
  ): Promise<T> {
    const child = this.ensureProcess();
    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, params });
    const timeoutMs = resolveTimeoutMs(requestedTimeoutMs);

    let timer: NodeJS.Timeout | undefined;
    const response = new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          const timeoutErr = new Error(`Origin MCP request '${method}' timed out after ${timeoutMs}ms.`);
          console.error(
            `[originpro-mcp] Request '${method}' timed out after ${timeoutMs}ms. Resetting bridge and tracked Origin PID (${this.originPid || "unknown"}) to prevent deadlock.`
          );
          this.close(true).catch(() => {});
          reject(timeoutErr);
        }
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (value) => {
          if (timer) clearTimeout(timer);
          resolve(value as T);
        },
        reject: (error) => {
          if (timer) clearTimeout(timer);
          reject(error);
        }
      });
    });

    try {
      child.stdin.write(`${payload}\n`, "utf8");
    } catch (error) {
      if (timer) clearTimeout(timer);
      this.pending.delete(id);
      throw (error instanceof Error ? error : new Error(String(error)));
    }

    return response;
  }

  async close(forceKillOrigin = false): Promise<void> {
    const child = this.process;
    const trackedPid = this.originPid;
    this.process = undefined;

    const closeError = new Error("PowerShell bridge closed.");
    for (const pending of this.pending.values()) {
      pending.reject(closeError);
    }
    this.pending.clear();

    let forcedKill = forceKillOrigin;
    if (child && child.exitCode === null) {
      try {
        child.stdin.end();
      } catch {}

      const waitGraceMs = forceKillOrigin ? 500 : 3000;
      const exited = await Promise.race([
        once(child, "exit").then(() => true).catch(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), waitGraceMs))
      ]);

      if (!exited && child.exitCode === null) {
        forcedKill = true;
        console.error(
          `[originpro-mcp] PowerShell bridge did not exit gracefully within ${waitGraceMs}ms. Forcing process kill.`
        );
        try {
          child.kill();
        } catch {}
      }
    }

    if (this.scriptPath) {
      try {
        fs.rmSync(this.scriptPath, { force: true });
      } catch {}
      this.scriptPath = undefined;
    }

    if (trackedPid > 0) {
      if (forcedKill) {
        await terminateTrackedOriginProcess(trackedPid);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 200));
        await terminateTrackedOriginProcess(trackedPid);
      }
      this.originPid = 0;
    }
  }

  private ensureProcess(): ChildProcessWithoutNullStreams {
    if (this.process && this.process.exitCode === null) {
      return this.process;
    }

    const executable = getPreferredPowerShell();
    this.scriptPath = path.join(
      os.tmpdir(),
      `originpro-mcp-bridge-${process.pid}-${Date.now()}.ps1`
    );
    fs.writeFileSync(this.scriptPath, originPowerShellBridgeScript, "utf8");
    const child = spawn(
      executable,
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        this.scriptPath
      ],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true
      }
    );

    this.process = child;

    const reader = readline.createInterface({ input: child.stdout });
    reader.on("line", (line) => this.handleLine(line));

    child.stderr.on("data", (chunk) => {
      const message = chunk.toString("utf8").trim();
      if (message.length > 0) {
        console.error(`[originpro-mcp:powershell] ${message}`);
      }
    });

    child.on("exit", (code, signal) => {
      const error = new Error(`PowerShell bridge exited with code ${code ?? "null"} signal ${signal ?? "null"}.`);
      for (const pending of this.pending.values()) {
        pending.reject(error);
      }
      this.pending.clear();
      if (this.scriptPath) {
        fs.rmSync(this.scriptPath, { force: true });
        this.scriptPath = undefined;
      }
      reader.close();
    });

    return child;
  }

  private updateTrackedPid(result: unknown): void {
    if (!result || typeof result !== "object") {
      return;
    }
    const record = result as Record<string, unknown>;
    if (record.connected === false && record.originPid === undefined) {
      this.originPid = 0;
      return;
    }
    if (typeof record.originPid === "number" && Number.isInteger(record.originPid)) {
      this.originPid = record.originPid > 0 ? record.originPid : 0;
    }
  }

  private handleLine(line: string): void {
    let response: BridgeResponse;
    try {
      response = JSON.parse(line) as BridgeResponse;
    } catch {
      console.error(`[originpro-mcp:powershell] ${line}`);
      return;
    }

    const pending = this.pending.get(response.id);
    if (!pending) {
      return;
    }

    this.pending.delete(response.id);

    if (response.ok) {
      this.updateTrackedPid(response.result);
      pending.resolve(response.result);
      return;
    }

    pending.reject(new Error(response.error ?? "Unknown PowerShell bridge error."));
  }
}

let sharedBridge: PowerShellOriginBridge | undefined;

export function getSharedOriginBridge(): PowerShellOriginBridge {
  sharedBridge ??= new PowerShellOriginBridge();
  return sharedBridge;
}

export function getExistingOriginBridge(): PowerShellOriginBridge | undefined {
  return sharedBridge;
}

export async function resetSharedOriginBridge(forceKillOrigin = false): Promise<void> {
  await sharedBridge?.close(forceKillOrigin);
  sharedBridge = undefined;
}
