// Private route/profile utilities. No product-, machine-, or hardware-specific IDs.
import { normalizeEndpoint } from "./local-endpoint";
export type ManualProfile = "local" | "network" | `profile:${string}`;
export type ProfileModel = {id:string;label?:string};
export interface PrivateProfile {
  id:string; label:string; endpoint:string; models:ProfileModel[];
  keyFile?:string; keyFileEndpoint?:string; timeoutSeconds?:number;
}
export interface ModelChoice {value:string; profile:ManualProfile; model:string; label:string; group:string}
export const validId=(s:unknown):s is string=>typeof s==="string"&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(s);
export const validModel=(s:unknown):s is string=>typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=200&&!/[\u0000-\u001f\u007f]/.test(s);
export const validLabel=(s:unknown):s is string=>typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=120&&!/[\u0000-\u001f\u007f]/.test(s);
export function privateProfiles(raw:unknown):PrivateProfile[] {
  if(!Array.isArray(raw))return [];
  const output:PrivateProfile[]=[];
  for(const p of raw){
    if(!p||!validId(p.id)||!validLabel(p.label)||typeof p.endpoint!=="string"||!Array.isArray(p.models)||output.some(x=>x.id===p.id))continue;
    let endpoint:string;try{endpoint=normalizeEndpoint(p.endpoint)}catch{continue}
    const models:ProfileModel[]=[];
    for(const m of p.models){if(!m||!validModel(m.id)||models.some(x=>x.id===m.id))continue;models.push({id:m.id,label:validLabel(m.label)?m.label:undefined})}
    if(!models.length)continue;
    output.push({id:p.id,label:p.label,endpoint,models,keyFile:typeof p.keyFile==="string"?p.keyFile:undefined,keyFileEndpoint:typeof p.keyFileEndpoint==="string"?p.keyFileEndpoint:undefined,
      timeoutSeconds:Number.isFinite(p.timeoutSeconds)?Math.max(30,Math.min(1800,Number(p.timeoutSeconds))):120});
  }
  return output;
}
export function modelLabel(model:string,labels:unknown):string{
  if(model==="" )return "Server default";
  if(labels&&typeof labels==="object"&&Object.prototype.hasOwnProperty.call(labels,model)){
    const label=(labels as Record<string,unknown>)[model];if(validLabel(label))return label;
  }
  return model;
}
export const choiceValue=(profile:ManualProfile,model:string)=>JSON.stringify([profile,model]);
export function buildChoices(local:string,network:string,allowlist:unknown,profiles:PrivateProfile[],labels:unknown,networkConfigured=true):ModelChoice[]{
  const choices:ModelChoice[]=[];
  const add=(profile:ManualProfile,model:string,group:string,label?:string)=>choices.push({value:choiceValue(profile,model),profile,model,label:label||modelLabel(model,labels),group});
  if(local===""||validModel(local))add("local",local,"Local machine");
  const allowed=Array.isArray(allowlist)?allowlist.filter(validModel):[];
  if(networkConfigured)for(const m of new Set(allowed.length?allowed:[network].filter(validModel)))add("network",m,"Private network");
  for(const p of profiles)for(const m of p.models)add(`profile:${p.id}`,m.id,p.label,m.label);
  return choices;
}
