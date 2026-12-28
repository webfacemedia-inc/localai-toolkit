import * as vscode from "vscode";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as path from "node:path";
import { askModel, jsonRequest, normalizeEndpoint } from "./local-endpoint";
import { initializeSecrets, chatProfile, resolveRoute, storeKey, setting, update, inlineConfig, allowedNetworkModel, manualChoices, activeChoice, selectManualChoice, configuredProfiles, chatTimeout, inlineLabel } from "./config";
import { sensitivePath, sensitiveContent, commitDraft } from "./privacy";
import { InlineProvider } from "./inline-provider";
import { CompanionProvider } from "./companion";
import { validId, validModel, validLabel, modelLabel } from "./profiles";
import { commitMessagePrompt, explainPrompt, refactorPrompt, addCommentsPrompt, writeTestsPrompt, translatePrompt, customPrompt } from "./prompts";

const exec = promisify(execFile);
type Prompt = {system: string;user: string};
type ToolKind = "explain" | "refactor" | "comments" | "tests" | "translate" | "custom";
let output: vscode.OutputChannel;
let status: vscode.StatusBarItem;
let provider: InlineProvider;
let companion: CompanionProvider;

function trusted(): boolean {
  if (vscode.workspace.isTrusted) return true;
  void vscode.window.showWarningMessage("LocalAI needs a trusted workspace before sending code to your private model.");
  return false;
}

function safeText(text: string, file?: string): boolean {
  if ((file && sensitivePath(file)) || sensitiveContent(text)) {
    void vscode.window.showWarningMessage("LocalAI skipped content that looks like credentials or a sensitive file.");
    return false;
  }
  return true;
}

async function generate(prompt: Prompt, title: string, maxTokens = setting("maxTokens", 2048)): Promise<string | undefined> {
  if (!trusted()) return;
  if (sensitiveContent(prompt.user)) { void vscode.window.showWarningMessage("LocalAI skipped potentially sensitive text."); return; }
  return vscode.window.withProgress({location: vscode.ProgressLocation.Notification, title: `LocalAI: ${title}`, cancellable: true}, async (_, token) => {
    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    if (token.isCancellationRequested) controller.abort();
    try {
      const profile=chatProfile();
      const route = await resolveRoute(profile);
      const text = await askModel(route, [{role:"system",content:prompt.system},{role:"user",content:prompt.user}], Math.max(16, Math.min(8192,maxTokens)), setting("temperature",0.3), controller.signal, chatTimeout(profile));
      if (controller.signal.aborted || token.isCancellationRequested) return;
      if (!text) throw Error("No visible answer returned.");
      return text;
    } catch (e) {
      if (!token.isCancellationRequested) void vscode.window.showErrorMessage(`LocalAI: ${e instanceof Error ? e.message : "Request failed"}`);
      return;
    } finally { sub.dispose(); }
  });
}

async function selectProfile() {
  const active=activeChoice();
  const choices=manualChoices().map(c=>({label:c.label,description:c.group,detail:c.model||"Server default",choice:c, picked:c.value===active?.value}));
  const pick=await vscode.window.showQuickPick(choices,{placeHolder:"Choose coding-help model (inline suggestions stay separate)",matchOnDescription:true,matchOnDetail:true});
  if(!pick)return;
  try{await selectManualChoice(pick.choice.value)}catch(e){void vscode.window.showWarningMessage(e instanceof Error?e.message:"Model not configured")}
}

async function configurePrivateProfile(){
  const existing=configuredProfiles();
  const pick=await vscode.window.showQuickPick([{label:"Add a private model profile",id:""},...existing.map(p=>({label:p.label,id:p.id}))],{placeHolder:"Add or edit a manual private endpoint"});
  if(!pick)return;
  const old=existing.find(p=>p.id===pick.id);
  const id=old?.id??await vscode.window.showInputBox({prompt:"Profile ID (lowercase letters, numbers, dashes)",validateInput:v=>!validId(v)?"Use lowercase letters, numbers and dashes.":existing.some(p=>p.id===v)?"Profile ID already exists.":null});
  if(!id)return;
  const label=await vscode.window.showInputBox({prompt:"Friendly profile name",value:old?.label,validateInput:v=>validLabel(v.trim())?null:"Enter a profile name."});if(label===undefined)return;
  const input=await vscode.window.showInputBox({prompt:"Private endpoint URL (localhost or private IP)",value:old?.endpoint,validateInput:v=>{try{normalizeEndpoint(v);return null}catch{return "Enter a private IP or localhost."}}});if(input===undefined)return;
  const endpoint=normalizeEndpoint(input);
  const models=await vscode.window.showInputBox({prompt:"Exact allowed model IDs (comma-separated). No automatic inference.",value:old?.models.map(m=>m.id).join(", "),validateInput:v=>v.split(",").map(x=>x.trim()).every(validModel)?null:"Enter at least one exact model ID."});if(models===undefined)return;
  const profile={id,label:label.trim(),endpoint,models:[...new Set(models.split(",").map(x=>x.trim()))].map(mid=>({id:mid,label:old?.models.find(m=>m.id===mid)?.label})),
    ...(old&&old.endpoint===endpoint&&old.keyFile?{keyFile:old.keyFile,keyFileEndpoint:old.keyFileEndpoint}:{}),timeoutSeconds:old?.timeoutSeconds??120};
  await update("privateProfiles",[...existing.filter(p=>p.id!==id),profile]);
  const keyAction=await vscode.window.showQuickPick(["Keep existing key / no key","Set or clear bearer key"],{placeHolder:"Optional endpoint authorization"});
  if(keyAction==="Set or clear bearer key"){
    const key=await vscode.window.showInputBox({prompt:"Private server key, blank to clear. Stored in VS Code SecretStorage.",password:true,ignoreFocusOut:true});
    if(key!==undefined)await storeKey(endpoint,key.trim(),id);
  }
  void vscode.window.showInformationMessage("Private profile saved. Choose it in the Coding model picker when you need it.");
}

async function configureProfile() {
  const pick = await vscode.window.showQuickPick([{label:"Local Machine (coding help)",id:"local"},{label:"Private Network (coding help)",id:"network"},{label:"Inline suggestions (independent warm endpoint)",id:"inline"}],{placeHolder:"Configure your model endpoint"});
  if (!pick) return;
  const profile = pick.id as "local"|"network"|"inline";
  const endpointKey = profile === "local" ? "endpoint" : `${profile}.endpoint`;
  const modelKey = profile === "local" ? "model" : `${profile}.model`;
  const entered = await vscode.window.showInputBox({prompt:"Private endpoint URL. Use a warm local server for inline suggestions.",value:setting(endpointKey,profile === "local" ? "http://127.0.0.1:1234" : ""),validateInput:value=>{try {normalizeEndpoint(value); return null;} catch {return "Enter localhost or a private IP address, optionally with /v1.";}}});
  if (entered === undefined) return;
  const endpoint = normalizeEndpoint(entered);
  const model = await vscode.window.showInputBox({prompt:profile==="local" ? "Model ID (blank = server default)" : "Exact model ID; no automatic discovery/switching",value:setting(modelKey,""),validateInput:value=>profile!=="local"&&!value.trim()?"Enter the exact model ID.":profile==="network"&&!allowedNetworkModel(value.trim())?"Model is outside your network allowlist.":null});
  if (model === undefined) return;
  if (profile === "inline") {
    const mode = await vscode.window.showQuickPick([{label:"Chat insertion (compatible instruction models)",id:"chat"},{label:"Qwen-compatible FIM tokens (/v1/completions)",id:"qwen-fim"},{label:"Native llama.cpp infill (/infill)",id:"llama-infill"}],{placeHolder:"Use FIM only with a model/server that supports it."});
    if (!mode) return;
    await update("inline.protocol",mode.id);
  }
  await update(endpointKey,endpoint);
  await update(modelKey,model.trim());
  const changeKey = await vscode.window.showQuickPick(["Keep existing key / no key","Set or clear bearer key"],{placeHolder:"Optional existing private server authorization"});
  if (changeKey === "Set or clear bearer key") {
    const key = await vscode.window.showInputBox({prompt:"Private server key, blank to clear. Stored in VS Code SecretStorage.",password:true,ignoreFocusOut:true});
    if (key !== undefined) await storeKey(endpoint,key.trim());
  }
  try {
    const route = await resolveRoute(profile);
    const response = await jsonRequest(route,"/v1/models",undefined,undefined,3000);
    const listed = Array.isArray(response.data) && response.data.some((m:any)=>m.id===route.model);
    void vscode.window.showInformationMessage(route.model && !listed ? "Private server reached; exact model is not in its inventory. Check the model ID." : "Private server reachable. No model was loaded or switched.");
  } catch {void vscode.window.showWarningMessage("Profile saved, but server is not reachable or authorization is missing.");}
}

async function showModels() {
  try{
    const profile=chatProfile(),route=await resolveRoute(profile);
    const response=await jsonRequest(route,"/v1/models",undefined,undefined,3000);
    const configured=profile.startsWith("profile:")?configuredProfiles().find(p=>`profile:${p.id}`===profile)?.models??[]:null;
    const ids:string[]=Array.isArray(response.data)?response.data.map((m:any)=>m.id).filter((x:unknown)=>validModel(x)&&(profile!=="network"||allowedNetworkModel(x))&&(!configured||configured.some(m=>m.id===x))):[];
    if(!ids.length){void vscode.window.showInformationMessage("No permitted models listed by this private server.");return}
    const labels=setting("modelLabels",{});
    const pick=await vscode.window.showQuickPick(ids.map(id=>({label:configured?.find(m=>m.id===id)?.label||modelLabel(id,labels),description:id,id})),{placeHolder:"Private model inventory (may include unloaded models). Choose for manual coding help."});
    if(!pick)return;
    if(profile==="local")await update("model",pick.id);
    else if(profile==="network")await update("network.model",pick.id);
    else await selectManualChoice(JSON.stringify([profile,pick.id]));
  }catch(e){void vscode.window.showWarningMessage(e instanceof Error?e.message:"Private server unavailable")}
}

async function updateStatus() {
  const active=activeChoice();
  status.text=`$(sparkle) LocalAI: ${active?.label||"Choose model"} · Inline ${inlineConfig().enabled?"on":"off"}`;
  status.tooltip=`Coding: ${active?.group||"Not configured"} · ${active?.label||"Choose a model"}\nInline: ${inlineLabel()} (${inlineConfig().enabled?"enabled":"disabled"})\nOpen LocalAI in the Secondary Side Bar.`;
  status.show();
  companion.refresh();
}

async function toggleInline() {
  if (inlineConfig().enabled) {await update("inline.enabled",false); provider.reset(); return;}
  try {
    const route = await resolveRoute("inline");
    if (!route.model) throw Error("Configure the inline profile and exact model first.");
    const decision = await vscode.window.showQuickPick(["Enable automatic suggestions","Cancel"],{placeHolder:"Confirm this endpoint is a warm, dedicated model. Typing can send surrounding code to it."});
    if (decision === "Enable automatic suggestions") await update("inline.enabled",true);
  } catch {void vscode.window.showWarningMessage("Run LocalAI: Configure Model Profile and set the inline endpoint and model first.");}
}

async function selectionTool(kind: ToolKind) {
  if (!trusted()) return;
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) {void vscode.window.showWarningMessage("Select some code first.");return;}
  const selection = editor.selection;
  const version = editor.document.version;
  const raw = editor.document.getText(selection);
  if (!safeText(raw,editor.document.uri.fsPath)) return;
  if (raw.length > 24000) {void vscode.window.showWarningMessage("Select a smaller code block (24,000 characters maximum).");return;}
  const language = editor.document.languageId;
  let prompt: Prompt;
  switch(kind) {
    case "explain": prompt=explainPrompt(raw,language);break;
    case "refactor": prompt=refactorPrompt(raw,language);break;
    case "comments": prompt=addCommentsPrompt(raw,language);break;
    case "tests": prompt=writeTestsPrompt(raw,language);break;
    case "translate": {const lang=await vscode.window.showQuickPick(setting("languages",["English","French","Spanish"])); if(!lang)return;prompt=translatePrompt(raw,lang);break;}
    case "custom": {const instruction=await vscode.window.showInputBox({prompt:"What should the model help with?"});if(!instruction)return;prompt=customPrompt(raw,language,instruction);break;}
  }
  const answer=await generate(prompt,kind);
  if (!answer) return;
  if(kind==="explain"){output.clear();output.appendLine(answer);output.show(true);return;}
  const code = answer.match(/^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/)?.[1] ?? answer;
  // Preview is the default. Never silently edit, save or run generated code.
  const doc=await vscode.workspace.openTextDocument({content:code,language});
  await vscode.window.showTextDocument(doc,vscode.ViewColumn.Beside);
  if(kind==="tests") return;
  const action=await vscode.window.showInformationMessage("Review the draft beside your file.","Replace Original Selection","Copy Draft");
  if(action==="Copy Draft") await vscode.env.clipboard.writeText(code);
  if(action==="Replace Original Selection"){
    if(editor.document.version!==version || editor.document.getText(selection)!==raw){void vscode.window.showWarningMessage("Original selection changed; draft left open for review.");return;}
    await editor.edit(edit=>edit.replace(selection,code));
  }
}

async function stagedDiff(cwd:string) {
  const options={cwd,maxBuffer:2*1024*1024,timeout:10000,encoding:"utf8" as const};
  const {stdout:names}=await exec("git",["diff","--cached","--no-renames","--name-only","-z","--"],options);
  if(names.split("\0").filter(Boolean).some(sensitivePath)) throw Error("Staged changes include a sensitive file. Draft manually.");
  const {stdout}=await exec("git",["diff","--cached","--no-ext-diff","--no-textconv","--"],options);
  if(sensitiveContent(stdout)) throw Error("Staged changes may contain credentials. Draft manually.");
  return stdout;
}

async function generateCommitMessage(arg?:any) {
  if(!trusted())return;
  const ext=vscode.extensions.getExtension("vscode.git");
  const api=ext && (await ext.activate()).getAPI(1);
  if(!api?.repositories?.length){void vscode.window.showWarningMessage("No Git repository found.");return;}
  const repos:any[]=api.repositories;
  const target=arg?.rootUri?.fsPath??arg?.resourceUri?.fsPath??arg?.fsPath;
  let repo=target ? repos.filter(r=>{const rel=path.relative(r.rootUri.fsPath,target);return rel===""||(!rel.startsWith(".."+path.sep)&&rel!==".."&&!path.isAbsolute(rel));}).sort((a,b)=>b.rootUri.fsPath.length-a.rootUri.fsPath.length)[0]:undefined;
  if(!repo) repo=repos.length===1 ? repos[0] : (await vscode.window.showQuickPick(repos.map(r=>({label:path.basename(r.rootUri.fsPath),description:r.rootUri.fsPath,repo:r})),{placeHolder:"Choose Git repository"}))?.repo;
  if(!repo || repo.rootUri.scheme!=="file" || !vscode.workspace.getWorkspaceFolder(repo.rootUri))return;
  try {
    const diff=await stagedDiff(repo.rootUri.fsPath);
    if(!diff.trim()){void vscode.window.showInformationMessage("Stage the changes you want described first. LocalAI never stages or commits.");return;}
    const original=repo.inputBox.value;
    if(original && (await vscode.window.showQuickPick(["Draft replacement","Cancel"],{placeHolder:"A commit message already exists. Replace only if the draft succeeds?"}))!=="Draft replacement") return;
    const prompt=commitMessagePrompt(diff.length>16000?diff.slice(0,16000)+"\n[diff truncated]":diff);
    const result=await generate(prompt,"Drafting staged commit message",512);
    if(!result)return;
    const suggestion=commitDraft(result);
    if(!suggestion){void vscode.window.showWarningMessage("No suitable commit message returned.");return;}
    if(repo.inputBox.value!==original || await stagedDiff(repo.rootUri.fsPath)!==diff){void vscode.window.showWarningMessage("Changes or message edited while generating. Draft opened in output.");output.clear();output.appendLine(suggestion);output.show(true);return;}
    repo.inputBox.value=suggestion;
  }catch(e){void vscode.window.showErrorMessage(`LocalAI: ${e instanceof Error ? e.message : "Git draft failed"}`);}
}

export function activate(context:vscode.ExtensionContext){
  initializeSecrets(context.secrets);
  output=vscode.window.createOutputChannel("LocalAI");
  provider=new InlineProvider();
  companion=new CompanionProvider(context.extensionUri);
  status=vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left,50);
  status.command="localai.openPlayground";
  context.subscriptions.push(output,provider,status,companion,
    vscode.languages.registerInlineCompletionItemProvider({scheme:"file"},provider),
    vscode.window.registerWebviewViewProvider("localai.companionView",companion,{webviewOptions:{retainContextWhenHidden:true}}),
    vscode.workspace.onDidChangeConfiguration(e=>{if(e.affectsConfiguration("localai")){provider.reset();void updateStatus();}}),
    vscode.window.onDidChangeActiveTextEditor(()=>{provider.reset();companion.refresh();}),
    vscode.window.onDidChangeTextEditorSelection(()=>companion.refresh()));
  const commands:Record<string,(...args:any[])=>unknown>={
    "localai.generateCommitMessage":generateCommitMessage,
    "localai.openPlayground":()=>companion.show(),
    "localai.listModels":()=>showModels(),
    "localai.switchModel":selectProfile,
    "localai.configureProfile":configureProfile,
    "localai.configurePrivateProfile":configurePrivateProfile,
    "localai.openSettings":()=>vscode.commands.executeCommand("workbench.action.openSettings","@ext:webfacemedia.localai-toolkit"),
    "localai.selectProfile":selectProfile,
    "localai.toggleInline":toggleInline,
    ...Object.fromEntries((["explain","refactor","comments","tests","translate","custom"] as ToolKind[]).map((kind,i)=>["localai."+["explainSelection","refactorSelection","addComments","writeTests","translateText","customPrompt"][i],()=>selectionTool(kind)]))
  };
  for(const [id,fn] of Object.entries(commands))context.subscriptions.push(vscode.commands.registerCommand(id,fn));
  void updateStatus();
}
export function deactivate(){}
