(() => {
  'use strict';
  const vscode=acquireVsCodeApi();
  const byId=id=>document.getElementById(id), model=byId('model'), question=byId('question'), attach=byId('attach'), log=byId('conversation');
  const post=(type,fields={})=>vscode.postMessage({type,...fields});
  let previousTurns='';
  model.addEventListener('change',()=>{const value=model.value;model.disabled=true;byId('send').disabled=true;post('select',{value});});
  byId('ask-form').addEventListener('submit',event=>{event.preventDefault();if(question.value.trim())post('ask',{question:question.value,includeSelection:attach.checked});});
  question.addEventListener('keydown',event=>{if((event.metaKey||event.ctrlKey)&&event.key==='Enter'){event.preventDefault();if(!byId('send').disabled)byId('ask-form').requestSubmit();}});
  for(const id of ['stop','copy','clear'])byId(id).addEventListener('click',()=>post(id));
  for(const button of document.querySelectorAll('[data-command]'))button.addEventListener('click',()=>post('command',{command:button.dataset.command}));
  window.addEventListener('message',event=>{
    const state=event.data;
    if(state.type==='accepted'){question.value='';return;}
    if(state.type!=='state')return;
    const groups=new Map(),oldOptions=JSON.stringify([...model.options].map(o=>[o.value,o.textContent]));
    const newOptions=JSON.stringify(state.choices.map(c=>[c.value,c.label]));
    if(oldOptions!==newOptions){
      model.replaceChildren();
      for(const choice of state.choices){
        let group=groups.get(choice.group);
        if(!group){group=document.createElement('optgroup');group.label=choice.group;groups.set(choice.group,group);model.append(group);}
        const option=document.createElement('option');option.value=choice.value;option.textContent=choice.label;option.title=choice.model;group.append(option);
      }
    }
    model.value=state.active;
    if(!state.active){model.selectedIndex=-1;byId('model-note').textContent='Choose a configured private model.';}else byId('model-note').textContent='Private model · used only when you ask';
    model.disabled=state.busy;
    byId('inline-model').textContent=state.inline.label;
    const toggle=byId('inline');toggle.textContent=state.inline.enabled?'On':'Off';toggle.setAttribute('aria-checked',String(state.inline.enabled));toggle.disabled=state.busy;
    attach.disabled=!state.selection||state.busy;if(!state.selection)attach.checked=false;
    byId('selection-help').textContent=state.selection?'Actions use your current selection.':'Select code in an editor.';
    for(const button of document.querySelectorAll('.selection'))button.disabled=!state.selection||state.busy||!state.trusted;
    for(const button of document.querySelectorAll('[data-command]:not(.selection)'))button.disabled=state.busy;
    byId('send').disabled=state.busy||!state.active||!state.trusted;
    byId('stop').disabled=!state.busy;byId('clear').disabled=state.busy||!state.turns.length;
    byId('copy').disabled=!state.turns.some(t=>t.role==='assistant');
    byId('notice').textContent=!state.trusted?'Open a trusted workspace to use LocalAI.':state.notice;
    const signature=JSON.stringify(state.turns);
    if(signature!==previousTurns){
      previousTurns=signature;log.replaceChildren();
      if(!state.turns.length){const p=document.createElement('p');p.className='empty';p.textContent='Ask about code, debugging, architecture or a selected block. You stay in control of every edit.';log.append(p);}
      for(const turn of state.turns){
        const article=document.createElement('article');article.className=turn.role;
        const heading=document.createElement('strong');heading.textContent=turn.role==='user'?'You':turn.label||'Assistant';
        const content=document.createElement('pre');content.textContent=turn.role==='user'?turn.label||turn.content:turn.content;
        article.append(heading,content);log.append(article);
      }
      log.scrollTop=log.scrollHeight;
    }
  });
  post('ready');
})();
