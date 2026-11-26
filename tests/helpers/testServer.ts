import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";

export interface RunningTestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not acquire free port")));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 10000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Test server at ${baseUrl} did not become healthy within ${timeoutMs}ms`);
}

export async function startTestServer(): Promise<RunningTestServer> {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.resolve(process.cwd(), "node_modules/.bin/tsx");

  const child: ChildProcess = spawn(tsxBin, ["server.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      MONGODB_URI: "",
      OPENROUTER_API_KEY: "",
    },
    stdio: "pipe",
  });

  let stderrBuf = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderrBuf += chunk.toString();
  });

  try {
    await waitForHealth(baseUrl);
  } catch (err) {
    child.kill("SIGTERM");
    throw new Error(`${err instanceof Error ? err.message : String(err)}\n${stderrBuf}`);
  }

  const close = async () => {
    if (child.killed || child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      child.kill("SIGTERM");
    });
  };

  return { baseUrl, close };
}
