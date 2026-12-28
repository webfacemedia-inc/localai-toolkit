import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {normalizeEndpoint, Route, InlineProtocol} from "./local-endpoint";

let secrets: vscode.SecretStorage;
export function initializeSecrets(storage: vscode.SecretStorage) { secrets = storage; }
const config = () => vscode.workspace.getConfiguration("localai");
// Explicitly inspect Global values; workspace files cannot redirect code or credentials.
export function setting<T>(name: string, fallback: T): T {
  return config().inspect<T>(name)?.globalValue ?? config().inspect<T>(name)?.defaultValue ?? fallback;
}
export function chatProfile() { return setting<string>("backend", "local") === "network" ? "network" : "local"; }
export function allowedNetworkModel(model: string): boolean {
  const allowed = setting<string[]>("network.allowedModels", []);
  return allowed.length === 0 || allowed.includes(model);
}
export async function resolveRoute(profile: "local" | "network" | "inline"): Promise<Route> {
  const endpoint = normalizeEndpoint(profile === "local" ? setting("endpoint", "http://127.0.0.1:1234") :
    setting(`${profile}.endpoint`, ""));
  const model = profile === "local" ? setting("model", "") : setting(`${profile}.model`, "");
  if (profile === "network" && !allowedNetworkModel(model)) throw Error("This model is not in the configured private network allowlist.");
  let key = await secrets.get(`localai.key:${endpoint}`);
  const keyFile = setting<string>(profile === "local" ? "keyFile" : `${profile}.keyFile`, "");
  if (!key && keyFile) {
    const bound = setting<string>(profile === "local" ? "keyFileEndpoint" : `${profile}.keyFileEndpoint`, "");
    if (!bound || normalizeEndpoint(bound) !== endpoint) throw Error("Private key file is not bound to this endpoint.");
    if (!path.isAbsolute(keyFile) || process.platform === "win32") throw Error("Use SecretStorage or an absolute, private Unix key file.");
    // Open without following symlinks and verify the opened descriptor, not a separate pathname.
    const { constants } = await import("node:fs");
    const file = await fs.open(keyFile, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const st = await file.stat();
      if (!st.isFile() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || st.size > 4096) {
        throw Error("Private key file must be owned by this user, mode 600/400, and small.");
      }
      key = (await file.readFile("utf8")).trim();
      if (!key || /[\r\n]/.test(key)) throw Error("Invalid private key file.");
    } finally { await file.close(); }
  }
  return {endpoint, model, key};
}
export async function storeKey(endpoint: string, key: string) {
  const id = `localai.key:${normalizeEndpoint(endpoint)}`;
  if (key) await secrets.store(id, key); else await secrets.delete(id);
}
export async function update(name: string, value: unknown) { await config().update(name, value, vscode.ConfigurationTarget.Global); }
export function inlineConfig() { return { enabled: setting("inline.enabled", false), protocol: setting<InlineProtocol>("inline.protocol", "chat"), maxTokens: Math.min(128, Math.max(16, setting("inline.maxTokens", 64))), delay: Math.min(1000, Math.max(200, setting("inline.debounceMs", 350))) }; }
