import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function runPowerShellWithStdin(script, stdinText) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: true, timeout: 15_000, maxBuffer: 1024 * 1024, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr?.trim() || error.message || "Falha ao executar DPAPI do Windows."));
          return;
        }
        resolve(stdout.trim());
      },
    );
    if (child.stdin) {
      child.stdin.write(stdinText, "utf8");
      child.stdin.end();
    }
  });
}

export async function protectSecret(plainText) {
  if (typeof plainText !== "string") throw new Error("Segredo inválido.");
  if (process.platform !== "win32") {
    throw new Error("Proteção DPAPI disponível apenas no Windows.");
  }
  const script = `
Add-Type -AssemblyName System.Security
$inputText = [Console]::In.ReadToEnd()
$bytes = [System.Text.Encoding]::UTF8.GetBytes($inputText)
$protected = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Convert]::ToBase64String($protected)
`;
  const encoded = await runPowerShellWithStdin(script, plainText);
  if (!encoded) throw new Error("DPAPI retornou saída vazia.");
  return encoded;
}

export async function unprotectSecret(base64Protected) {
  if (typeof base64Protected !== "string" || !base64Protected.trim()) {
    throw new Error("Segredo protegido inválido.");
  }
  if (process.platform !== "win32") {
    throw new Error("Proteção DPAPI disponível apenas no Windows.");
  }
  const script = `
Add-Type -AssemblyName System.Security
$b64 = [Console]::In.ReadToEnd().Trim()
$protected = [Convert]::FromBase64String($b64)
$bytes = [System.Security.Cryptography.ProtectedData]::Unprotect($protected, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[System.Text.Encoding]::UTF8.GetString($bytes)
`;
  return runPowerShellWithStdin(script, base64Protected.trim());
}

export async function saveProtectedPassword(dataDir, password) {
  const credPath = join(dataDir, "credentials.dpapi");
  await mkdir(dirname(credPath), { recursive: true, mode: 0o700 });
  const encoded = await protectSecret(password);
  await writeFile(credPath, encoded, { encoding: "utf8", mode: 0o600 });
  return credPath;
}

export async function loadProtectedPassword(dataDir) {
  const credPath = join(dataDir, "credentials.dpapi");
  try {
    const encoded = await readFile(credPath, "utf8");
    if (!encoded.trim()) return null;
    return await unprotectSecret(encoded);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function hasProtectedPassword(dataDir) {
  const credPath = join(dataDir, "credentials.dpapi");
  try {
    const content = await readFile(credPath, "utf8");
    return Boolean(content.trim());
  } catch {
    return false;
  }
}

export async function clearProtectedPassword(dataDir) {
  const credPath = join(dataDir, "credentials.dpapi");
  await rm(credPath, { force: true }).catch(() => {});
}

// Unused helper kept for potential future diagnostics without leaking secrets.
export { execFileAsync };
