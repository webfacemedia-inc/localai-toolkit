/** Conservative exclusion: automatic completion never sends credential-looking files. */
export function sensitivePath(path: string): boolean {
  return /(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|\.git|\.ssh|\.aws|\.npmrc|\.pypirc|credentials?(?:[.-][^\\/]*)?|secrets?(?:[.-][^\\/]*)?|id_(?:rsa|ed25519)|node_modules|vendor|dist|build)(?:[\\/]|$)|\.(?:pem|key|p12|pfx|kdbx|lock)$/i.test(path);
}

export function sensitiveContent(text: string): boolean {
  return /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b|\b(?:api[_-]?key|secret(?:[_-]?key)?|password|access[_-]?token|auth[_-]?token|private[_-]?key)\s*[:=]\s*["'][^"'\r\n]{8,}["']/i.test(text);
}

export function isCode(language: string): boolean {
  return /^(?:javascript|javascriptreact|typescript|typescriptreact|python|rust|go|java|c|cpp|csharp|php|ruby|swift|kotlin|scala|lua|shellscript|powershell|sql|html|css|scss|vue|svelte|astro|dart|elixir|haskell|zig|json|yaml)$/i.test(language);
}

export function commitDraft(raw: string): string {
  const text = raw.replace(/^\s*```[^\n]*\n/, "").replace(/\n```\s*$/, "").trim();
  if (!text || sensitiveContent(text) || /<think>|<\|[a-z_]+\|>/i.test(text)) return "";
  return text.slice(0, 3000);
}
