const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {normalizeEndpoint, jsonRequest, askModel, inlineRequest, cleanInline, completeInline} = require('../dist/local-endpoint');
const {sensitivePath, sensitiveContent, commitDraft, isCode} = require('../dist/privacy');

test('private address validation excludes public URLs, DNS hosts, credentials and path ambiguity',()=>{
  for(const value of ['https://api.openai.com','http://evil.local','http://169.254.169.254','http://100.128.0.1','http://localhost:1234/v1?x=1','http://user:pw@127.0.0.1','file:///etc/passwd','http://127.0.0.1/other'])assert.throws(()=>normalizeEndpoint(value));
  assert.equal(normalizeEndpoint('http://localhost:1234/v1/'),'http://127.0.0.1:1234');
  assert.equal(normalizeEndpoint('http://100.64.0.1:8000'),'http://100.64.0.1:8000');
  assert.equal(normalizeEndpoint('http://192.168.0.2'),'http://192.168.0.2');
});
test('sensitive paths and obvious secret content excluded',()=>{
  for(const value of ['x/.env.local','x/.ssh/config','keys/private.pem','dir/credentials.json','x/node_modules/file.ts'])assert.ok(sensitivePath(value));
  assert.ok(!sensitivePath('/repo/src/index.ts'));
  assert.ok(sensitiveContent('api_key = "synthetic-sensitive-token"'));
  assert.ok(sensitiveContent('-----BEGIN PRIVATE KEY-----'));
  assert.ok(!sensitiveContent('const x = 1'));
  assert.ok(isCode('typescriptreact'));assert.ok(!isCode('markdown'));
});
test('infill request shape and output cleanup',()=>{
  const data=inlineRequest('qwen-fim','demo','const x = ',';','typescript',64);
  assert.equal(data.path,'/v1/completions');
  assert.equal(data.body.prompt,'<|fim_prefix|>const x = <|fim_suffix|>;<|fim_middle|>');
  assert.equal(inlineRequest('llama-infill','demo','const x = ',';','typescript',64).body.input_suffix,';');
  assert.equal(cleanInline('<think>reason</think>42;','const x = ',';'),'42');
  assert.equal(cleanInline('Here is the code:','x',''),'');
  assert.equal(cleanInline('42<|im_end|>ignored','x',''),'42');
  assert.equal(cleanInline('  42','x',''),'  42');
});
test('commit clean does not permit hidden tokens or credential-like text',()=>{
  assert.equal(commitDraft('```text\nfix: correct sample\n```'),'fix: correct sample');
  assert.equal(commitDraft('<think>private</think>'),'');
  assert.equal(commitDraft('api_key = "synthetic-sensitive-token"'),'');
});
test('real HTTP transport uses configured route, bounded tokens, bearer key, cancellation and no redirect',async()=>{
  const requests=[];
  const server=http.createServer((req,res)=>{
    let data='';req.on('data',c=>data+=c);req.on('end',()=>{
      requests.push({url:req.url,auth:req.headers.authorization,data:data&&JSON.parse(data)});
      if(req.url==='/v1/models'){res.writeHead(302,{location:'http://203.0.113.1'});res.end();return;}
      if(req.url==='/v1/completions'){res.end(JSON.stringify({choices:[{text:'42;'}]}));return;}
      if(req.url==='/infill'){setTimeout(()=>res.end(JSON.stringify({content:'42;'})),1000).unref();return;}
      res.end(JSON.stringify({choices:[{message:{content:'<think>secret</think>fix: test'}}]}));
    });
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const route={endpoint:'http://127.0.0.1:'+server.address().port,model:'fixture',key:'fixture-secret'};
  try{
    assert.equal(await askModel(route,[{role:'user',content:'synthetic'}],64,0.1),'fix: test');
    assert.equal(requests[0].auth,'Bearer fixture-secret');
    assert.equal(requests[0].data.model,'fixture');
    assert.equal(await completeInline(route,'qwen-fim','const x = ',';','typescript',32),'42');
    await assert.rejects(jsonRequest(route,'/v1/models'),/302/);
    const c=new AbortController();
    const promise=completeInline(route,'llama-infill','x',';','typescript',32,c.signal);
    setTimeout(()=>c.abort(),30);
    await assert.rejects(promise);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('generic display labels and private profiles never rewrite exact model route or allow public endpoints',()=>{
 const {privateProfiles,buildChoices,modelLabel}=require('../dist/profiles');
 const profiles=privateProfiles([
  {id:'gpu-a',label:'Private GPU',endpoint:'http://127.0.0.1:9001/v1',models:[{id:'exact-id',label:'Friendly reasoning'},{id:'exact-id',label:'Duplicate'}],timeoutSeconds:4000},
  {id:'public',label:'Public',endpoint:'https://example.com',models:[{id:'fake'}]},
  {id:'gpu-a',label:'Duplicate',endpoint:'http://127.0.0.1:9002',models:[{id:'fake'}]},
 ]);
 assert.equal(profiles.length,1);assert.equal(profiles[0].models.length,1);assert.equal(profiles[0].endpoint,'http://127.0.0.1:9001');assert.equal(profiles[0].timeoutSeconds,1800);
 const choices=buildChoices('local','not-allowed',['safe-network'],profiles,{'safe-network':'Friendly fast'});
 assert.deepEqual(choices.map(c=>[c.model,c.label]),[['local','local'],['safe-network','Friendly fast'],['exact-id','Friendly reasoning']]);
 assert.equal(modelLabel('toString',{}),'toString');
 assert.deepEqual(JSON.parse(choices[2].value),['profile:gpu-a','exact-id']);
 assert.equal(buildChoices('','',[],[],{},false).length,1);
});
