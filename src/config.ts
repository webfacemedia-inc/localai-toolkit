import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {normalizeEndpoint, Route, InlineProtocol} from "./local-endpoint";
import { ManualProfile, PrivateProfile, privateProfiles, modelLabel, buildChoices, choiceValue, ModelChoice, validModel } from "./profiles";

let secrets: vscode.SecretStorage;
export function initializeSecrets(storage: vscode.SecretStorage) { secrets = storage; }
const config = () => vscode.workspace.getConfiguration("localai");
// Explicitly inspect Global values; workspace files cannot redirect code or credentials.
export function setting<T>(name: string, fallback: T): T {
  return config().inspect<T>(name)?.globalValue ?? config().inspect<T>(name)?.defaultValue ?? fallback;
}
export function chatProfile(): ManualProfile {
  const raw=setting<string>("backend","local");
  if(raw==="local"||raw==="network"||raw.startsWith("profile:"))return raw as ManualProfile;
  // Invalid user configuration is a hard failure, never an implicit fallback.
  return "profile:invalid";
}
export function configuredProfiles(){return privateProfiles(setting<unknown>("privateProfiles",[]));}
function extraProfile(profile:ManualProfile|"inline"):PrivateProfile|undefined {
  if(!profile.startsWith("profile:"))return undefined;
  const p=configuredProfiles().find(p=>`profile:${p.id}`===profile);
  if(!p)throw Error("The selected private model profile no longer exists. Select another model.");
  return p;
}
export function allowedNetworkModel(model: string): boolean {
  const allowed = setting<string[]>("network.allowedModels", []);
  return Array.isArray(allowed)&&(allowed.length===0||allowed.includes(model));
}
export function manualModel(profile:ManualProfile=chatProfile()):string{
  const extra=extraProfile(profile);
  if(extra){
    const selected=setting<Record<string,string>>("privateSelectedModels",{});
    const model=Object.prototype.hasOwnProperty.call(selected,extra.id)?selected[extra.id]:extra.models[0].id;
    if(!extra.models.some(m=>m.id===model))throw Error("The selected model is no longer available in this private profile.");
    return model;
  }
  if(profile==="local")return setting("model","");
  if(profile==="network")return setting("network.model","");
  throw Error("Invalid model profile.");
}
export function manualChoices():ModelChoice[]{
  return buildChoices(setting("model",""),setting("network.model",""),setting("network.allowedModels",[]),configuredProfiles(),setting("modelLabels",{}),Boolean(setting("network.endpoint","")));
}
export function activeChoice(): ModelChoice|undefined{
  try{return manualChoices().find(c=>c.value===choiceValue(chatProfile(),manualModel()))}catch{return undefined}
}
export function inlineLabel(){const id=setting("inline.model","");return id?modelLabel(id,setting("modelLabels",{})):"Not configured";}
export function chatTimeout(profile:ManualProfile=chatProfile()){return (extraProfile(profile)?.timeoutSeconds??120)*1000}
export async function selectManualChoice(value:string){
  const choice=manualChoices().find(c=>c.value===value);
  if(!choice)throw Error("Select a configured private model.");
  if(choice.profile==="local")await update("model",choice.model);
  else if(choice.profile==="network")await update("network.model",choice.model);
  else{
    const id=choice.profile.slice("profile:".length);
    await update("privateSelectedModels",{...setting<Record<string,string>>("privateSelectedModels",{}),[id]:choice.model});
  }
  await update("backend",choice.profile);
}
export async function resolveRoute(profile: ManualProfile | "inline"): Promise<Route> {
  const extra=extraProfile(profile);
  const endpoint=normalizeEndpoint(extra?.endpoint??(profile==="local"?setting("endpoint","http://127.0.0.1:1234"):setting(`${profile}.endpoint`,"")));
  const model=profile==="inline"?setting("inline.model",""):manualModel(profile);
  if((profile!=="local"||model!=="")&&!validModel(model))throw Error("Choose an exact private model first.");
  if(profile==="network"&&!allowedNetworkModel(model))throw Error("This model is not in the configured private network allowlist.");
  // Additional profiles have independent credentials even when origins match.
  let key=await secrets.get(extra?`localai.privateKey:${extra.id}:${endpoint}`:`localai.key:${endpoint}`);
  const keyFile=extra?.keyFile??(extra?"":setting<string>(profile==="local"?"keyFile":`${profile}.keyFile`,""));
  if(!key&&keyFile){
    const bound=extra?.keyFileEndpoint??(extra?"":setting<string>(profile==="local"?"keyFileEndpoint":`${profile}.keyFileEndpoint`,""));
    if(!bound||normalizeEndpoint(bound)!==endpoint)throw Error("Private key file is not bound to this endpoint.");
    if(!path.isAbsolute(keyFile)||process.platform==="win32")throw Error("Use SecretStorage or an absolute, private Unix key file.");
    const {constants}=await import("node:fs");
    const file=await fs.open(keyFile,constants.O_RDONLY|constants.O_NOFOLLOW);
    try{
      const st=await file.stat();
      if(!st.isFile()||st.uid!==process.getuid?.()||(st.mode&0o077)!==0||st.size>4096)throw Error("Private key file must be owned by this user, mode 600/400, and small.");
      key=(await file.readFile("utf8")).trim();
      if(!key||/[\r\n]/.test(key))throw Error("Invalid private key file.");
    }finally{await file.close();}
  }
  return {endpoint,model,key};
}
export async function storeKey(endpoint:string,key:string,profileId?:string){
  const origin=normalizeEndpoint(endpoint),id=profileId?`localai.privateKey:${profileId}:${origin}`:`localai.key:${origin}`;
  if(key)await secrets.store(id,key);else await secrets.delete(id);
}
export async function update(name:string,value:unknown){await config().update(name,value,vscode.ConfigurationTarget.Global)}
export function inlineConfig(){return {enabled:setting("inline.enabled",false),protocol:setting<InlineProtocol>("inline.protocol","chat"),maxTokens:Math.min(128,Math.max(16,setting("inline.maxTokens",64))),delay:Math.min(1000,Math.max(200,setting("inline.debounceMs",350)))}}
