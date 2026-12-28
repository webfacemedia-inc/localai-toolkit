import * as vscode from "vscode";
import {resolveRoute, inlineConfig} from "./config";
import {completeInline} from "./local-endpoint";
import {isCode, sensitiveContent, sensitivePath} from "./privacy";

export class InlineProvider implements vscode.InlineCompletionItemProvider, vscode.Disposable {
  private active?: AbortController;
  private cache?: {key: string;text: string;until: number};
  private unavailableUntil = 0;
  dispose() { this.reset(); }
  reset() {this.active?.abort(); this.active = undefined; this.cache = undefined; this.unavailableUntil = 0;}
  async provideInlineCompletionItems(document: vscode.TextDocument, position: vscode.Position, context: vscode.InlineCompletionContext, token: vscode.CancellationToken): Promise<vscode.InlineCompletionItem[]> {
    this.active?.abort();
    const cfg = inlineConfig();
    const manual = context.triggerKind === vscode.InlineCompletionTriggerKind.Invoke;
    if ((!cfg.enabled && !manual) || !vscode.workspace.isTrusted || token.isCancellationRequested ||
       document.uri.scheme !== "file" || !vscode.workspace.getWorkspaceFolder(document.uri) ||
       !isCode(document.languageId) || sensitivePath(document.uri.fsPath) || context.selectedCompletionInfo ||
       (!manual && Date.now() < this.unavailableUntil)) return [];
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document !== document || editor.selections.length !== 1 || !editor.selection.isEmpty) return [];
    const version = document.version;
    const offset = document.offsetAt(position);
    const whole = document.getText();
    if (whole.length > 1000000) return [];
    const prefix = whole.slice(Math.max(0, offset - 5000), offset);
    const suffix = whole.slice(offset, offset + 1500);
    if ((!prefix.trim() && !suffix.trim()) || sensitiveContent(whole)) return [];
    const controller = new AbortController();
    this.active = controller;
    const sub = token.onCancellationRequested(() => controller.abort());
    try {
      const route = await resolveRoute("inline");
      if (!route.model) return [];
      const key = JSON.stringify([route.endpoint, route.model, cfg.protocol, document.uri.toString(), position.line, position.character, prefix, suffix]);
      let result: string;
      if (this.cache?.key === key && this.cache.until > Date.now()) result = this.cache.text;
      else {
        await new Promise<void>(resolve => {
          const timer = setTimeout(done, manual ? 0 : cfg.delay);
          const signal = controller.signal;
          function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
          signal.addEventListener("abort", done, {once:true});
          if (signal.aborted) done();
        });
        if (controller.signal.aborted || document.version !== version) return [];
        result = await completeInline(route, cfg.protocol, prefix, suffix, document.languageId, cfg.maxTokens, controller.signal);
        if (!controller.signal.aborted) this.cache = {key,text:result,until:Date.now()+20_000};
      }
      if (!result || controller.signal.aborted || token.isCancellationRequested || document.version !== version ||
          vscode.window.activeTextEditor?.document !== document || !vscode.window.activeTextEditor.selection.active.isEqual(position)) return [];
      return [new vscode.InlineCompletionItem(result, new vscode.Range(position,position))];
    } catch {
      if (!controller.signal.aborted) this.unavailableUntil = Date.now()+15_000;
      return [];
    } finally { sub.dispose(); if (this.active === controller) this.active = undefined; }
  }
}
