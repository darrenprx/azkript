window.FDProductionUI=function(host){
  'use strict';
  const {draft,editorState,openDialog,closeDialog,toast}=host,T=FDProduction,M=FDModel,E=M.escapeHtml,$=s=>document.querySelector(s);
  const error=e=>toast('Production action failed',e.message||String(e),'error');
  const safe=fn=>(...args)=>{try{const result=fn(...args);if(result?.catch)result.catch(error);return result;}catch(e){error(e);}};
  function change(doc) { host.applyDocumentEdit(doc); }
  const download = (name, contents, type='text/plain') => FDX.download(name, contents, type);
  const filename=suffix=>(draft.doc.title||'screenplay').replace(/[<>:"/\\|?*]/g,'_')+suffix;
  const actions=[['locking','Locked pages and scene numbers',locking],['revisions','Revision PDF packet',revisions],['breakdown','Breakdown tags',breakdown],['handoff','Sides and department exports',handoff],['preflight','PDF preflight',preflight],['exchange','Fountain and text exchange',exchange],['read','Table-read timing and audio',read],['review','Comments and draft approval',review]];
  function hub(){openDialog({title:'Production and handoff',wide:true,body:`<div class="workspace-actions">${actions.map(([id,name])=>`<button class="btn" id="production-${id}">${E(name)}</button>`).join('')}</div>`,actions:[{label:'Close'}]});for(const[id,,fn]of actions)$('#production-'+id).onclick=safe(fn);}
  function unlock() {
    const doc = M.cloneDocument(draft.doc);
    delete doc.production.lock;
    change(doc);
    toast('Pages unlocked', 'Dynamic pagination restored.', 'success');
  }
  function locking() {
    const lock = draft.doc.production.lock;
    const issue = safe(() => {
      change(T.lock(draft.doc,host.layoutOptions()));
      toast('Production pages locked', 'Issued page boundaries and scene numbers are saved with this draft.', 'success');
    });
    const description = lock
      ? `${lock.pages.length} issued pages. Overflow uses A/B labels. Deleted pages remain OMITTED. Reissuing replaces the baseline for the entire draft.`
      : 'Issue this draft to freeze page boundaries and scene numbers.';
    openDialog({
      title:'Locked production pages',
      body:`<p>${description}</p><p>Unlock before changing page geometry or reordering issued paragraphs. Issued numbers remain stable in the editor and PDF.</p>`,
      actions:[{label:'Back',onClick:hub}, ...(lock ? [
        {label:'Assign inserted scene numbers',onClick:safe(() => change(T.numberScenes(draft.doc)))},
        {label:'Reissue current draft',onClick:issue},
        {label:'Unlock pagination',onClick:unlock},
      ] : [{label:'Issue and lock pages',kind:'primary',onClick:issue}])],
    });
  }
  function revisions() {
    const packet = T.revisions(draft.doc, host.layoutOptions());
    const scenes = FDStory.revisionImpact(draft.doc, packet);
    const issued = draft.doc.production.revisionBaseline?.createdAt || draft.doc.production.issuedAt;
    const report = {kind:'production-impact', version:1, issued, scenes};
    const generation = draft.generation, version = draft.editVersion;
    const current = fn => safe(() => {
      if (generation !== draft.generation || version !== draft.editVersion) throw new Error('The draft changed. Preview the revision packet again.');
      return fn();
    });
    const reference = scene => !scene ? '—' : [
      'Scene ' + scene.number + ' · ' + scene.heading, scene.omitted ? 'omitted' : 'pages ' + (scene.pages.join(', ') || 'none'),
      ...scene.tags,
    ].join(' · ');
    const rows = scenes.map(({before,after,changes,links}) =>
      `<details class="safety-details"><summary>Scene ${E((after || before).number)} · ${E(changes.join(', '))} · ${links.length} linked</summary>
      <p>Issued · ${E(reference(before))}</p><p>Current · ${E(reference(after))}</p>
      ${links.length ? '<ul>' + links.map(link => `<li>${E(link.kind)} · ${E(link.title)} (${link.via})</li>`).join('') + '</ul>' : ''}</details>`).join('');
    openDialog({ title:'Revision packet', wide:true,
      body:`<pre>${E(packet.summary)}</pre><p>Includes full changed pages and omitted-page notices. After issuing this packet, record the current draft as the baseline for the next revision.</p>
        <h3>Production impact · ${scenes.length} scenes</h3>
        <p>Check current links for possible follow-up. The JSON report includes scene headings, breakdown labels and linked item names.</p>
        ${rows || '<p>No scene text, numbering, omission or breakdown changes.</p>'}
        <button class="btn" id="exportProductionImpact" type="button">Export production impact</button>`,
      actions:[
        {label:'Back',onClick:hub},
        {label:'Export changed-page list',keepOpen:true,onClick:current(() => download(filename('-changed-pages.csv'),T.csv(packet.rows),'text/csv'))},
        {label:'Record next revision baseline',keepOpen:true,onClick:current(() => {change(T.revisionBaseline(draft.doc));revisions();})},
        {label:'Export revision summary',keepOpen:true,onClick:current(() => download(filename('-revisions.txt'),packet.summary))},
        {label:'Export revision PDF',kind:'primary',onClick:current(() => host.exportPDF({pages:packet.pages,suffix:'-revisions',expectedVersion:version}))},
      ],
    });
    $('#exportProductionImpact').onclick = current(() =>
      host.saveTextFile(JSON.stringify(report,null,2), filename('-production-impact.json'), 'application/json'));
  }
  function breakdown(){const rows=T.breakdown(draft.doc,host.layoutOptions()),selected=draft.doc.paragraphs.find(p=>p.id===editorState.selectedId)||draft.doc.paragraphs[0];
    openDialog({title:'Production breakdown',wide:true,body:`<p>Tag selected paragraph: ${E(M.paragraphText(selected).slice(0,150))}</p><label class="field"><span>Category</span><select class="input" id="breakdownCategory">${T.categories.map(c=>`<option>${c}</option>`).join('')}</select></label><label class="field"><span>Item label</span><input class="input" id="breakdownLabel" maxlength="200"></label><p>Tags export as native FDX categories and definitions.</p><div class="workspace-results">${rows.map((r,i)=>`<div class="shortcut-row"><span>${E(r.category)} · ${E(r.label)} · scene ${E(r.scene)} · page ${E(r.pages)}</span><button class="btn" data-remove-tag="${i}">Remove</button></div>`).join('')||'No tags yet.'}</div>`,actions:[{label:'Back',onClick:hub},{label:'Export breakdown CSV',keepOpen:true,onClick:()=>download(filename('-breakdown.csv'),T.csv(rows),'text/csv')},{label:'Add native tag',kind:'primary',keepOpen:true,onClick:safe(()=>{change(T.tag(draft.doc,selected.id,$('#breakdownCategory').value,$('#breakdownLabel').value));breakdown();})}]});
    document.querySelectorAll('[data-remove-tag]').forEach(b=>b.onclick=()=>{const r=rows[Number(b.dataset.removeTag)],doc=M.cloneDocument(draft.doc),p=doc.paragraphs.find(p=>M.toUuid(p.id)===r.paragraphId);p.tags=p.tags.filter(t=>!(t.category===r.category&&t.label===r.label));change(doc);breakdown();});
  }
  function handoff(){
    openDialog({title:'Sides and department exports',wide:true,body:`<label class="field"><span>Report</span><select class="input" id="handoffKind">${['character sides','dialogue only','location scenes','shots'].map(k=>`<option>${k}</option>`).join('')}</select></label><label class="field"><span>Character name or location text</span><input class="input" id="handoffFilter" list="handoffCharacters"></label><datalist id="handoffCharacters">${M.getCharacters(draft.doc).map(c=>`<option value="${E(c.name)}">`).join('')}</datalist><p>Character sides retain complete scenes for cue context. Page references use current production pagination.</p><pre id="handoffPreview"></pre>`,actions:[{label:'Back',onClick:hub},{label:'Preview',keepOpen:true,onClick:safe(()=>$('#handoffPreview').textContent=T.handoff(draft.doc,$('#handoffKind').value,$('#handoffFilter').value,host.layoutOptions()).text)},{label:'Export text',keepOpen:true,onClick:safe(()=>{if(['character sides','location scenes'].includes($('#handoffKind').value)&&!$('#handoffFilter').value.trim())throw new Error('Enter a character or location.');const r=T.handoff(draft.doc,$('#handoffKind').value,$('#handoffFilter').value,host.layoutOptions());download(filename('-'+$('#handoffKind').value+'.txt'),r.text);})}]});
  }
  async function preflight(){const result=await host.runPreflight();openDialog({title:'PDF preflight',wide:true,body:`<p>${result.ok?'Passed':'Export blocked'} · ${result.pageCount} pages · ${result.pageSize.width} × ${result.pageSize.height} inches</p><ul>${result.issues.map(i=>`<li>${E(i.severity)} · ${E(i.code)}${i.page?' · page '+E(i.page):''}: ${E(i.message)}</li>`).join('')||'<li>No issues detected.</li>'}</ul>`,actions:[{label:'Back',onClick:hub},{label:'Export preflight receipt',keepOpen:true,onClick:()=>download(filename('-preflight.json'),JSON.stringify(result,null,2),'application/json')},{label:'Export PDF',onClick:()=>host.exportPDF()}]});}
  function exchange(){let preview,version;
    function previewImport() {
      preview = T.importText($('#exchangeText').value, $('#exchangeFormat').value);
      version = draft.editVersion;
      const warnings = preview.warnings.map(warning => `<li>${E(warning)}</li>`).join('');
      const paragraphs = preview.doc.paragraphs.slice(0, 100).map(paragraph =>
        `<p><strong>${E(paragraph.type)}</strong>${paragraph.pageBreakBefore ? ' · Starts new page' : ''} · <span class="exchange-text">${paragraph.html}</span></p>`).join('');
      $('#exchangePreview').innerHTML = `<p>${preview.doc.paragraphs.length} paragraphs</p><ul>${warnings}</ul>${paragraphs}`;
    }
    openDialog({title:'Fountain and structured text',wide:true,body:`<label class="field"><span>Format</span><select class="input" id="exchangeFormat"><option value="fountain">Fountain</option><option value="structured">Structured plain text (exact element types)</option></select></label><label class="field"><span>Import file</span><input class="input" type="file" id="exchangeFile" accept=".fountain,.txt,text/plain"></label><label class="field"><span>Import text</span><textarea class="input" id="exchangeText" rows="9"></textarea></label><div id="exchangePreview" class="workspace-results"></div>`,actions:[{label:'Back',onClick:hub},{label:'Export current draft',keepOpen:true,onClick:()=>download(filename($('#exchangeFormat').value==='fountain'?'.fountain':'-structured.txt'),T.exportText(draft.doc,$('#exchangeFormat').value))},{label:'Preview import',keepOpen:true,onClick:safe(previewImport)},{label:'Apply previewed import',kind:'primary',keepOpen:true,onClick:safe(async()=>{if(!preview||version!==draft.editVersion)throw new Error('Preview the import again before applying.');if(!(await host.confirmDiscard('Import replaces this draft.')))return;const next=preview.doc;closeDialog(()=>{if (draft.editVersion !== version) return; if (host.loadDocument(next,{path:null,dirty:true,clearRecovery:true})) host.markDirty();});})}]});
    const input = $('#exchangeText');
    let pendingFile;
    function invalidatePreview() {
      preview = null;
      $('#exchangePreview').textContent = 'Preview required after changing input.';
    }
    $('#exchangeFile').onchange=safe(async event => {
      const file = event.target.files[0];
      if (!file) return;
      pendingFile = file;
      invalidatePreview();
      input.value = '';
      if (file.size > 5e6) throw new Error('Text imports are limited to 5 MB.');
      const source = await host.readTextFile(file);
      if (pendingFile === file) input.value = source;
    });
    input.oninput = () => { pendingFile = null; invalidatePreview(); };
    $('#exchangeFormat').oninput = invalidatePreview;
  }
  function read() {
    const plan=T.readPlan(draft.doc), settings=draft.doc.production.read||{};
    const names=['Narrator',...M.getCharacters(draft.doc).map(c=>c.name)];
    const voices=window.speechSynthesis?.getVoices()||[];
    const profiles=names.map((name,i)=>{
      const profile=settings.profiles?.[name]||{};
      return `<fieldset class="production-voice-profile"><legend>${E(name)}</legend><div class="field-grid">
        <label class="field"><span>Playback voice</span><input class="input" data-read-voice="${i}" list="readVoiceNames" value="${E(profile.voice||'')}" placeholder="System default"></label>
        <label class="field"><span>WAV voice (Windows installed name)</span><input class="input" data-read-export="${i}" value="${E(profile.exportVoice||'')}" placeholder="Windows default"></label>
        <label class="field"><span>Speed multiplier</span><input class="input" data-read-rate="${i}" type="number" min="0.5" max="2" step="0.1" value="${Number(profile.rate)||1}"></label>
        <label class="field"><span>Pitch</span><input class="input" data-read-pitch="${i}" type="number" min="0" max="2" step="0.1" value="${Number.isFinite(Number(profile.pitch))?Number(profile.pitch):1}"></label>
      </div></fieldset>`;
    }).join('');
    openDialog({title:'Table-read timing and audio',wide:true,
      body:`<p>Estimated ${Math.ceil(plan.seconds/60)} minutes. Timing includes a short pause per spoken paragraph.</p>
        <div class="workspace-results">${plan.scenes.map(s=>`<p>Scene ${E(s.scene)} · ${s.seconds}s · ${E(s.heading)}</p>`).join('')}</div>
        <label class="field"><span>Words per minute</span><input class="input" type="number" min="60" max="300" id="readWpm" value="${Number(settings.wordsPerMinute)||150}"></label>
        <label class="field"><span>Pronunciations — one written = spoken pair per line</span><textarea class="input" id="readPronunciation" rows="4" placeholder="Mara = Mah rah">${E(Object.entries(settings.pronunciations||{}).map(([a,b])=>a+' = '+b).join('\n'))}</textarea></label>
        <datalist id="readVoiceNames">${voices.map(v=>`<option value="${E(v.name)}">`).join('')}</datalist>
        <details><summary>Speaker voice profiles</summary>${profiles}</details>
        <p>Leave a voice blank to use the system default. Playback and WAV voices can differ. Save changes before playback or export.</p>`,
      actions:[{label:'Back',onClick:hub},{label:'Save voice and pronunciation settings',keepOpen:true,onClick:safe(()=>{
        const pronunciation=Object.create(null),profiles=Object.create(null);
        for(const line of $('#readPronunciation').value.split('\n')){
          if(!line.trim())continue;
          const at=line.indexOf('=');
          if(at<1||!line.slice(at+1).trim())throw new Error('Use written = spoken for each pronunciation.');
          pronunciation[line.slice(0,at).trim()]=line.slice(at+1).trim();
        }
        names.forEach((name,i)=>{
          const rate=Number($(`[data-read-rate="${i}"]`).value),pitch=Number($(`[data-read-pitch="${i}"]`).value);
          if(!Number.isFinite(rate)||rate<0.5||rate>2||!Number.isFinite(pitch)||pitch<0||pitch>2)throw new Error('Speed must be 0.5–2 and pitch 0–2.');
          profiles[name]={voice:$(`[data-read-voice="${i}"]`).value.trim(),exportVoice:$(`[data-read-export="${i}"]`).value.trim(),rate,pitch};
        });
        const wpm=Number($('#readWpm').value);if(!Number.isFinite(wpm)||wpm<60||wpm>300)throw new Error('Words per minute must be 60–300.');
        const doc=M.cloneDocument(draft.doc);doc.production.read={wordsPerMinute:wpm,pronunciations:pronunciation,profiles};change(doc);read();
      })},{label:'Export timing CSV',keepOpen:true,onClick:()=>download(filename('-timing.csv'),T.csv(plan.scenes),'text/csv')},
      {label:'Play table read',onClick:host.openTableRead},...(host.desktop?.exportAudio?[{label:'Export WAV audio',keepOpen:true,onClick:safe(async()=>{
        const items=T.readPlan(draft.doc).items.map(item=>({...item,profile:{...item.profile,voice:item.profile.exportVoice||''}}));
        const result=await host.desktop.exportAudio({defaultName:draft.doc.title,items});if(!result.canceled)toast('Audio exported',result.name,'success');
      })}]:[])]});
  }
  function review(){const data=draft.doc.production.review||{comments:[]},scope=draft.doc.paragraphs.find(p=>p.id===editorState.selectedId),scene=scope?M.getSceneForParagraph(draft.doc,scope.id):null;
    openDialog({title:'Comments and draft approval',wide:true,body:`<p>${T.approvalValid(draft.doc)?'Approved by '+E(data.approval.author):data.approval?'Approval outdated: draft content changed.':'Draft has no current approval.'}</p><p>Local review roles control actions in review packets. Reviewer names are self-reported.</p><label class="field"><span>Reviewer name</span><input class="input" id="reviewAuthor" maxlength="100"></label><label class="field"><span>Review permission</span><select class="input" id="reviewRole"><option value="reader">Read only</option><option value="commenter" selected>Comment</option><option value="approver">Comment or approve</option></select></label><label class="field"><span>Comment scope</span><select class="input" id="reviewScope"><option value="paragraph">Selected paragraph</option><option value="scene">Current scene</option><option value="draft">Entire draft</option></select></label><label class="field"><span>Comment on ${scope?'selected paragraph':'draft'}</span><textarea class="input" id="reviewComment" rows="3"></textarea></label><label class="field"><span>Open review packet or response</span><input class="input" id="reviewFile" type="file" accept=".azkreview,.azkresponse,application/json"></label><div class="workspace-results">${data.comments.map((c,i)=>`<div><strong>${E(c.author)} · ${c.resolved?'Resolved':'Open'}</strong><p>${E(c.quote||'Entire draft')}</p><p>${E(c.body)}</p>${c.paragraphId?draft.doc.paragraphs.some(p=>M.toUuid(p.id)===c.paragraphId)?`<button class="btn" data-review-jump="${E(c.paragraphId)}">Go to reference</button>`:'<p>Reference no longer exists.</p>':''}<button class="btn" data-resolve="${i}">${c.resolved?'Reopen':'Resolve'}</button></div>`).join('')||'No comments yet.'}</div>`,actions:[{label:'Back',onClick:hub},{label:'Add comment',keepOpen:true,onClick:safe(()=>{change(T.comment(draft.doc,{paragraphId:$('#reviewScope').value==='draft'?'':$('#reviewScope').value==='scene'?scene?.id:scope?.id,quote:$('#reviewScope').value==='draft'?'':$('#reviewScope').value==='scene'?scene?.heading:scope?M.paragraphText(scope).slice(0,300):''},$('#reviewComment').value,$('#reviewAuthor').value,$('#reviewRole').value));review();})},{label:'Approve draft as owner',keepOpen:true,onClick:safe(()=>{change(T.approve(draft.doc,$('#reviewAuthor').value,'owner'));review();})},{label:'Export review packet',keepOpen:true,onClick:safe(()=>{const result=T.invite(draft.doc,$('#reviewRole').value);change(result.doc);download(filename('.azkreview'),JSON.stringify(result.packet,null,2),'application/json');})},{label:'Export clean review FDX',keepOpen:true,onClick:()=>host.exportReviewFDX()}]});
    document.querySelectorAll('[data-resolve]').forEach(b=>b.onclick=()=>{const next=M.cloneDocument(draft.doc);next.production.review.comments[Number(b.dataset.resolve)].resolved=!next.production.review.comments[Number(b.dataset.resolve)].resolved;delete next.production.review.approval;change(next);review();});
    document.querySelectorAll('[data-review-jump]').forEach(b=>b.onclick=()=>{const p=draft.doc.paragraphs.find(p=>M.toUuid(p.id)===b.dataset.reviewJump);if(p)closeDialog(()=>host.focusParagraph(p.id,'start'));});
    $('#reviewFile').onchange=safe(async event => {
      const input = event.target, file = input.files[0], version = draft.editVersion;
      if (!file) return;
      if (file.size > 10e6) throw new Error('Review file exceeds 10 MB.');
      const source = await host.readTextFile(file);
      if (!input.closest('dialog[open]') || !input.isConnected || input.files[0] !== file || draft.editVersion !== version) return;
      const packet = JSON.parse(source);
      if (packet.kind === 'azkript-response') { change(T.applyResponse(draft.doc,packet)); review(); }
      else openPacket(packet);
    });
  }
  function openPacket(packet){T.validatePacket(packet);const doc=M.normalizeDocument(packet.draft),role=packet.role;
    openDialog({title:'Review copy: '+doc.title,wide:true,body:`<p>Permission: ${E(role)}. The screenplay is read only.</p><div class="workspace-results"><pre>${E(doc.paragraphs.map(M.paragraphText).join('\n\n'))}</pre></div><label class="field"><span>Reviewer name</span><input class="input" id="packetAuthor"></label><label class="field"><span>Scope</span><select class="input" id="packetScope"><option value="">Entire draft</option>${doc.paragraphs.map(p=>`<option value="${E(p.id)}">${E(M.paragraphText(p).slice(0,100))}</option>`).join('')}</select></label><label class="field"><span>Comment</span><textarea class="input" id="packetComment" ${role==='reader'?'disabled':''}></textarea></label>${role==='approver'?'<label><input type="checkbox" id="packetApproval"> Approve this draft</label>':''}`,actions:[{label:'Close'},{label:'Export review response',keepOpen:true,onClick:safe(()=>{const response=T.respond(packet,{author:$('#packetAuthor').value,paragraphId:$('#packetScope').value,body:$('#packetComment').value,approve:!!$('#packetApproval')?.checked});download(doc.title.replace(/[<>:"/\\|?*]/g,'_')+'.azkresponse',JSON.stringify(response,null,2),'application/json');})}]});
  }
  const button=document.createElement('button');button.id='productionToolsButton';button.type='button';button.className='icon-btn icon-btn--quiet';button.setAttribute('aria-label','Production and handoff');button.dataset.tooltip='Production and handoff';button.innerHTML='<svg><use href="#i-scene"></use></svg>';button.onclick=hub;$('.titlebar__actions').insertBefore(button,$('#workspaceButton'));
  return {locking:safe(locking),revisions:safe(revisions),unlock,exchange:safe(exchange),review:safe(review),commands:()=>[{id:'production-hub',label:'Production and handoff tools',group:'Production',icon:'scene',run:hub},...actions.map(([id,name,run])=>({id:'production-'+id,label:name,group:'Production',icon:'scene',run:safe(run)}))]};
};
