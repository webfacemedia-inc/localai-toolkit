const vscode=require('vscode');
const assert=require('node:assert/strict');
const http=require('node:http');
const path=require('node:path');
const fs=require('node:fs/promises');
const {resolveRoute,selectManualChoice,activeChoice,manualChoices,inlineConfig}=require('../dist/config');
const {InlineProvider}=require('../dist/inline-provider');
exports.run=async()=>{
  const requests=[];
  const server=http.createServer((req,res)=>{
    let data='';req.on('data',c=>data+=c);req.on('end',()=>{
      requests.push({path:req.url,data:data&&JSON.parse(data)});
      if(req.url==='/v1/completions')res.end(JSON.stringify({choices:[{text:'n * 2'}]}));
      else {const parsed=data&&JSON.parse(data);const chat=parsed?.messages?.some(m=>m.content.includes('UI fixture question'));
        res.end(JSON.stringify({choices:[{message:{content:chat?'Synthetic UI answer <img src="https://example.invalid/test">':'fix: double synthetic value'}}]}));
      }
    });
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const endpoint='http://127.0.0.1:'+server.address().port;
  const config=vscode.workspace.getConfiguration('localai');
  const set=(k,v)=>config.update(k,v,vscode.ConfigurationTarget.Global);
  try{
    const ext=vscode.extensions.getExtension('webfacemedia.localai-toolkit');
    assert.ok(ext);await ext.activate();
    await set('endpoint',endpoint);await set('model','fixture');await set('backend','local');
    await set('inline.endpoint',endpoint);await set('inline.model','fixture');await set('inline.protocol','qwen-fim');await set('inline.enabled',true);
    const root=vscode.workspace.workspaceFolders[0].uri.fsPath;
    // Machine-local settings must ignore repository configuration.
    assert.equal((await resolveRoute('local')).endpoint,endpoint);
    const localKey=path.join(root,'synthetic-test.key');
    await fs.writeFile(localKey,'fixture-private-key',{mode:0o600});
    await set('keyFile',localKey); await set('keyFileEndpoint','http://127.0.0.1:1');
    await assert.rejects(resolveRoute('local'),/not bound/);
    await set('keyFileEndpoint',endpoint);
    assert.equal((await resolveRoute('local')).key,'fixture-private-key');
    await set('keyFile','');await set('keyFileEndpoint','');await fs.unlink(localKey);
    await set('network.endpoint',endpoint);await set('network.model','not-allowed');
    await set('network.allowedModels',['fixture']);
    await assert.rejects(resolveRoute('network'),/allowlist/);
    await set('network.model','fixture');
    assert.equal((await resolveRoute('network')).model,'fixture');
    await set('modelLabels',{'fixture':'Fixture Fast'});
    const privateKey=path.join(root,'synthetic-extra.key');await fs.writeFile(privateKey,'fixture-extra-key',{mode:0o600});
    await set('privateProfiles',[{id:'gpu-fixture',label:'Private GPU',endpoint,models:[{id:'fixture-reasoning',label:'Fixture Reasoning'}],keyFile:privateKey,keyFileEndpoint:endpoint,timeoutSeconds:300}]);
    assert.equal((await resolveRoute('profile:gpu-fixture')).key,'fixture-extra-key');
    const manual=manualChoices().find(c=>c.model==='fixture-reasoning');assert.ok(manual);
    await selectManualChoice(manual.value);assert.equal(activeChoice().label,'Fixture Reasoning');assert.equal((await resolveRoute('profile:gpu-fixture')).model,'fixture-reasoning');
    assert.equal((await resolveRoute('inline')).model,'fixture');
    await assert.rejects(selectManualChoice(JSON.stringify(['profile:gpu-fixture','not-permitted'])),/configured private model/);
    await set('backend','local');
    await set('privateProfiles',[{id:'gpu-fixture',label:'Private GPU',endpoint,models:[{id:'fixture-reasoning',label:'Fixture Reasoning'}],keyFile:privateKey,keyFileEndpoint:'http://127.0.0.1:1'}]);
    await assert.rejects(resolveRoute('profile:gpu-fixture'),/not bound/);
    await set('privateProfiles',[{id:'gpu-fixture',label:'Private GPU',endpoint,models:[{id:'fixture-reasoning',label:'Fixture Reasoning'}],keyFile:privateKey,keyFileEndpoint:endpoint}]);

    const document=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'example.ts')));
    const editor=await vscode.window.showTextDocument(document);
    const pos=new vscode.Position(1,9);editor.selection=new vscode.Selection(pos,pos);
    const provider=new InlineProvider();
    const c=new vscode.CancellationTokenSource();
    const result=await provider.provideInlineCompletionItems(document,pos,{triggerKind:vscode.InlineCompletionTriggerKind.Invoke},c.token);
    assert.equal(result[0].insertText,'n * 2');assert.ok(result[0].range.start.isEqual(pos));
    assert.ok(requests.some(r=>r.path==='/v1/completions'&&r.data.prompt.includes('<|fim_middle|>')));
    provider.dispose();c.dispose();
    const git=vscode.extensions.getExtension('vscode.git');assert.ok(git);
    const api=(await git.activate()).getAPI(1);
    await vscode.commands.executeCommand('git.openRepository',root);
    let repo;
    for(let i=0;i<50;i++){repo=api.repositories.find(r=>r.rootUri.fsPath===root);if(repo)break;await new Promise(r=>setTimeout(r,200));}
    assert.ok(repo,'native git extension repository detected');
    await vscode.commands.executeCommand('localai.generateCommitMessage');
    assert.equal(repo.inputBox.value,'fix: double synthetic value');
    assert.ok(requests.some(r=>r.path==='/v1/chat/completions'&&r.data.messages[1].content.includes('+  return')));
    console.log('HOST PASS: real editor inline completion, native SCM draft, machine trust and endpoint-bound credentials, exact additional profile and unchanged inline model');
    const receipt=process.env.LOCALAI_UI_TEST_RECEIPT;
    if(receipt){
      await vscode.commands.executeCommand('workbench.view.explorer');
      await vscode.commands.executeCommand('localai.openPlayground');
      console.log('COMPANION UI READY');
      await fs.writeFile(receipt+'.ready','ready');
      for(let i=0;i<600;i++){
        try{if(await fs.readFile(receipt,'utf8')==='ok')break}catch{}
        if(i===599)throw Error('UI test timed out');
        await new Promise(r=>setTimeout(r,200));
      }
      assert.ok(requests.some(r=>r.path==='/v1/chat/completions'&&r.data.model==='fixture-reasoning'&&r.data.messages.some(m=>m.content.includes('UI fixture question'))));
      assert.equal((await resolveRoute('inline')).model,'fixture');
      assert.equal(activeChoice().label,'Fixture Reasoning');
      console.log('UI HOST PASS: actual companion selected extra profile, sent explicit chat, preserved independent inline.');
    }
    await fs.unlink(privateKey);
  } finally {
    server.closeAllConnections();await new Promise(r=>server.close(r));
  }
};
