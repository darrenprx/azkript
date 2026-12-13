'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const M=require('../js/model'),P=require('../js/pagination'),T=require('../js/production-tools');
const X=require('../js/fdx');
test('review copies keep issued labels without transferring the working file or private annotations', () => {
  const d = T.lock(fixture());
  d.paragraphs.splice(4, 0, M.makeParagraph('Scene Heading', 'EXT. INSERT - DAY'));
  d.paragraphs[0].scene.title = 'Private outline';
  d.paragraphs[1].image = 'Private image';
  d.macros = [{ name: 'Private macro', text: 'Private script' }];
  d.headerFooter.headerText = 'Private header';
  d.sourceFingerprint = 'Private source';
  const before = JSON.stringify(d);
  const review = T.reviewCopy(d);
  assert.deepEqual(M.getScenes(review).map(s => s.number), ['1','1A','2','3']);
  assert.doesNotMatch(JSON.stringify(T.invite(d, 'reader').packet), /Private/);
  assert.equal(JSON.stringify(d), before);
});
function fixture(){const d=M.blankDocument();d.titlePage.enabled=false;d.paragraphs=[];for(let i=1;i<=3;i++){const p=M.makeParagraph('Scene Heading',`INT. ROOM ${i} - DAY`);p.pageBreakBefore=i>1;d.paragraphs.push(p,M.makeParagraph('Action',`Unique action on issued page ${i}.`),M.makeParagraph('Character','MARA'),M.makeParagraph('Dialogue',`Line ${i} goes here.`));}return d;}
test('25: issued pages remain identical, overflow gets A/B, later pages stay fixed, and deletions become omitted',()=>{
  const doc=T.lock(fixture()),layout=P.layout(doc);assert.deepEqual(layout.pages.map(p=>p.label),['1','2','3']);assert.equal(T.revisions(doc).pages.length,0);
  const inserted=M.makeParagraph('Action','Expansion '.repeat(1400));doc.paragraphs.splice(4,0,inserted);
  const expanded=P.layout(doc);assert.ok(expanded.pages.some(p=>p.label==='1A'));assert.equal(expanded.pages.find(p=>p.label==='2').blocks[0].paragraph.id,doc.paragraphs[5].id);
  assert.ok(T.preflight(doc,expanded).ok,JSON.stringify(T.preflight(doc,expanded)));
  doc.paragraphs=doc.paragraphs.filter(p=>!doc.production.lock.pages[1].fragments.some(f=>f.id===M.toUuid(p.id)));
  assert.equal(P.layout(doc).pages.find(p=>p.label==='2').omitted,true);
  const packet=T.revisions(doc);assert.ok(packet.rows.some(r=>r.page==='2'&&r.omitted));assert.ok(packet.rows.some(r=>r.page==='1A'));
});
test('unlocking pages prevents stale revision packets until a new issue', () => {
  const d = T.revisionBaseline(T.lock(fixture()));
  delete d.production.lock;
  d.paragraphs[1].html += 'Edited while unlocked.';
  assert.throws(() => T.revisions(d), /locked baseline/);
  assert.deepEqual(T.revisions(T.lock(d)).rows, []);
});
test('25: paragraph spanning pages retains every character under expansion and deletion',()=>{
  const d=fixture();d.paragraphs[1].html='Original '.repeat(2000);let doc=T.lock(d);
  assert.equal(T.revisions(doc).pages.length,0);doc.paragraphs[1].html='Inserted '.repeat(100)+doc.paragraphs[1].html;
  assert.ok(T.preflight(doc,P.layout(doc)).ok,JSON.stringify(T.preflight(doc,P.layout(doc))));
  doc.paragraphs[1].html='Shortened.';assert.ok(T.preflight(doc,P.layout(doc)).ok);
  doc.page.height=12;assert.throws(()=>P.layout(doc),/geometry/);
});
test('25: scene numbers persist across insertions and issued movement is refused',()=>{
  let d=T.lock(fixture());d.paragraphs.splice(4,0,M.makeParagraph('Scene Heading','EXT. INSERT - NIGHT'));
  assert.deepEqual(M.getScenes(d).map(s=>s.number),['1','1A','2','3']);assert.ok(P.layout(d).pages.flatMap(p=>p.blocks).some(b=>b.sceneNumber==='1A'));
  d=T.numberScenes(d);assert.deepEqual(M.getScenes(d).map(s=>s.number),['1','1A','2','3']);
  const p=d.paragraphs.splice(1,1)[0];d.paragraphs.push(p);assert.throws(()=>P.layout(d),/reordered/);
});
test('scene overrides and their issued fallbacks agree in layout, revisions and Fountain', () => {
  const doc = T.lock(fixture());
  const heading = doc.paragraphs[4];
  heading.scene.number = '24A';
  assert.equal(M.getScenes(doc)[1].number, '24A');
  assert.deepEqual(P.layout(doc).pages.map(page => page.blocks[0].sceneNumber), ['1', '24A', '3']);
  assert.deepEqual(T.revisions(doc).rows.map(row => row.page), ['2']);
  assert.match(T.exportText(doc), /#24A#/);
  heading.scene.number = '';
  assert.equal(M.getScenes(doc)[1].number, '2');
  assert.equal(T.revisions(doc).pages.length, 0);

  doc.paragraphs.splice(4, 0,
    M.makeParagraph('Scene Heading', 'EXT. FIRST INSERT - DAY'),
    M.makeParagraph('Scene Heading', 'EXT. SECOND INSERT - DAY', { scene: { number: '1A' } }));
  assert.deepEqual(M.getScenes(doc).map(scene => scene.number), ['1', '1B', '1A', '2', '3']);
  assert.deepEqual(M.getScenes(T.numberScenes(doc)).map(scene => scene.number), ['1', '1B', '1A', '2', '3']);
});
test('25: long dual dialogue does not create insertion pages merely by locking, and omitted scenes retain all base pages',()=>{
  const d=fixture();d.paragraphs=d.paragraphs.slice(0,1);
  d.paragraphs.push(M.makeParagraph('Character','ALICE',{dualGroup:'pair',dualSide:0}),M.makeParagraph('Dialogue','Left column longer line. '.repeat(100),{dualGroup:'pair',dualSide:0}),M.makeParagraph('Character','BOB',{dualGroup:'pair',dualSide:1}),M.makeParagraph('Dialogue','Right column line. '.repeat(80),{dualGroup:'pair',dualSide:1}));
  const original=P.layout(d).scriptPageCount,locked=T.lock(d),result=P.layout(locked);assert.equal(result.scriptPageCount,original);assert.ok(result.pages.every(p=>/^\d+$/.test(p.label)));assert.ok(T.preflight(locked,result).ok);
  locked.paragraphs[0].scene.omit=true;const omitted=P.layout(locked);assert.equal(omitted.scriptPageCount,original);assert.ok(omitted.pages.every(p=>p.omitted));assert.ok(T.preflight(locked,omitted).ok);
});
test('25: continued dialogue keeps MORE/CONT\'D markers, and custom starting folios stay stable',()=>{
  const d=fixture();d.paragraphs=d.paragraphs.slice(0,4);d.paragraphs[3].html='Long dialogue continues here. '.repeat(300);d.headerFooter.startingPage=12;
  const locked=T.lock(d),result=P.layout(locked);assert.equal(result.pages[0].label,'12');assert.equal(result.pages[0].blocks.at(-1).kind,'more');assert.ok(result.pages[1].blocks[0].continuation);assert.ok(T.preflight(locked,result).ok);
});
test('26: revision packet has precise actual pages/scenes and deletion notices without requiring revision marks',()=>{
  const d=T.lock(fixture());d.paragraphs[5].html='Changed action.';const r=T.revisions(d);
  assert.deepEqual(r.rows.map(p=>p.page),['2']);assert.deepEqual(r.rows[0].scenes,['2']);assert.match(r.summary,/Changed pages: 2/);
  d.paragraphs.splice(4,4);assert.equal(T.revisions(d).pages[0].omitted,true);
});
test('26: successive revision baselines retain insertion labels and emit withdrawn insertion notices',()=>{
  let d=T.lock(fixture());const p=M.makeParagraph('Action','Expansion '.repeat(900));d.paragraphs.splice(4,0,p);assert.ok(T.revisions(d).pages.some(p=>p.label==='1A'));
  d=T.revisionBaseline(d);assert.equal(T.revisions(d).pages.length,0);d.paragraphs=d.paragraphs.filter(item=>item.id!==p.id);
  const packet=T.revisions(d);assert.ok(packet.removedPages.includes('1A'));assert.ok(packet.pages.some(p=>p.label==='1A'&&p.omitted&&p.withdrawn));
});
test('revision counts distinguish reordered insertions from additions and deletions', () => {
  let d = T.lock(fixture());
  const a = M.makeParagraph('Action', 'First insertion.');
  const b = M.makeParagraph('Action', 'Second insertion.');
  d.paragraphs.splice(2, 0, a, b);
  assert.equal(T.revisions(d).counts.moved, 0);
  d = T.revisionBaseline(d);
  [d.paragraphs[2], d.paragraphs[3]] = [d.paragraphs[3], d.paragraphs[2]];
  // A swap takes one move. Keep this consistent with version history.
  assert.deepEqual(T.revisions(d).counts, {added:0, removed:0, changed:0, moved:1});
  d.paragraphs.splice(2, 1);
  assert.deepEqual(T.revisions(d).counts, {added:0, removed:1, changed:0, moved:0});
});
test('department reports retain unscened lines and list every page in a scene', () => {
  const d = fixture();
  d.paragraphs[2].pageBreakBefore = true;
  d.paragraphs.unshift(M.makeParagraph('Character', 'MARA (V.O.)'), M.makeParagraph('Dialogue', 'Before dawn.'));
  assert.match(T.handoff(d,'dialogue only').text, /Before dawn\./);
  assert.match(T.handoff(d,'character sides','MARA').text, /Before dawn\./);
  assert.match(T.handoff(d,'location scenes','ROOM 1').text, /SCENE 1 .*pages 1, 2\n/);
  assert.doesNotMatch(T.handoff(d,'location scenes','ROOM 1').text, /Before dawn\./);
  d.paragraphs = [M.makeParagraph('Shot', 'KEY ON TABLE')];
  assert.match(T.handoff(d,'shots').text, /SHOT: KEY ON TABLE \[page 1\]/);
});
test('breakdowns and sides use printed folios before and after locking', () => {
  const d = fixture();
  d.headerFooter.startingPage = 12;
  d.paragraphs[5].tags = [{id:'key', category:'props', label:'Key'}];
  for (const doc of [d, T.lock(d)]) {
    assert.equal(T.breakdown(doc)[0].pages, '13');
    assert.match(T.handoff(doc,'character sides','MARA').text, /SCENE 2 .*pages 13\n/);
  }
});
test('document check and PDF preflight flag duplicate display numbers without renumbering', () => {
  const d = fixture();
  d.paragraphs[0].scene.number = '2';
  const result = T.preflight(d, P.layout(d));
  for (const issues of [M.validateDocument(d), result.issues]) {
    const duplicates = issues.filter(i => i.code === 'duplicate-scene-number');
    assert.equal(duplicates.length, 1);
    assert.equal(duplicates[0].severity, 'warning');
    assert.match(duplicates[0].message, /2/);
  }
  assert.equal(result.ok, true);
  assert.equal(d.paragraphs[0].scene.number, '2');
});
test('document check accepts continued dialogue and warns after the speech ends', () => {
  const {doc} = T.importText('@MARA\nFirst line.\n===\nSecond line.\n  \nLast line.');
  assert.equal(M.validateDocument(doc).filter(i => i.code === 'orphan-dialogue').length, 0);
  doc.paragraphs.push(M.makeParagraph('Action','Later.'), M.makeParagraph('Dialogue','Missing cue.'));
  assert.equal(M.validateDocument(doc).filter(i => i.code === 'orphan-dialogue').length, 1);
});
test('centered Action soft breaks survive Fountain without turning into a transition', () => {
  const d = fixture();
  d.paragraphs = [M.makeParagraph('Action','',{alignment:'center', html:'FIRST<br><b>SECOND</b>'})];
  const {doc} = T.importText(T.exportText(d));
  assert.equal(doc.paragraphs.length, 1);
  assert.equal(doc.paragraphs[0].type, 'Action');
  assert.equal(doc.paragraphs[0].alignment, 'center');
  assert.equal(M.paragraphText(doc.paragraphs[0]), 'FIRST\nSECOND');
  assert.equal(X.htmlToRuns(doc.paragraphs[0].html).at(-1).style, 'Bold');
});
test('indented Fountain title and author lines stay out of the screenplay', () => {
  const {doc} = T.importText('Title:\n    The Long\n    Way Home\nAuthor:\n    Lee\n    Sam\n\n!A bus arrives.');
  for (const draft of [doc, T.importText(T.exportText(doc)).doc]) {
    assert.equal(draft.title, 'The Long\nWay Home');
    assert.equal(draft.author, 'Lee\nSam');
    assert.deepEqual(draft.paragraphs.map(M.paragraphText), ['A bus arrives.']);
  }
});
test('27/28: native-tag model, breakdown CSV, character/location and shot handoffs include actual page references',()=>{
  let d=fixture();for(const c of T.categories)d=T.tag(d,d.paragraphs[1].id,c,'Copper, key');
  const rows=T.breakdown(d);assert.equal(rows.length,6);assert.equal(rows[0].pages,'1');assert.match(T.csv(rows),/"Copper, key"/);
  assert.match(T.handoff(d,'character sides','MARA').text,/SCENE 3/);assert.doesNotMatch(T.handoff(d,'character sides','OTHER').text,/SCENE 1/);
  assert.match(T.handoff(d,'location scenes','ROOM 2').text,/SCENE 2/);assert.doesNotMatch(T.handoff(d,'location scenes','ROOM 2').text,/SCENE 1/);
  assert.doesNotMatch(T.handoff(d,'dialogue only').text,/Unique action/);
  d.paragraphs.splice(2,0,M.makeParagraph('Shot','CLOSE ON THE KEY'));assert.match(T.handoff(d,'shots').text,/SHOT: CLOSE ON THE KEY \[page 1\]/);
});
test('29: preflight detects missing text, coverage, size, fonts, overflow and revision colors',()=>{
  const d=fixture(),l=P.layout(d);assert.ok(T.preflight(d,l).ok);
  l.pages[0].blocks=[];l.pages[1].lineCount=9000;d.page.width=0;d.revision.history[0].hex='invalid';
  const codes=T.preflight(d,l,{missingFonts:['Unknown'],domIssues:['clipped']}).issues.map(i=>i.code);
  for(const c of ['missing-text','text-coverage','page-size','overflow','revision-color','font','rendered-overflow'])assert.ok(codes.includes(c),c);
});
test('30: Fountain and structured imports expose inferred elements and round-trip text without HTML injection',()=>{
  const d=fixture(),f=T.exportText(d);const r=T.importText(f);assert.deepEqual(r.doc.paragraphs.map(p=>p.type),d.paragraphs.map(p=>p.type));assert.deepEqual(r.doc.paragraphs.map(M.paragraphText),d.paragraphs.map(M.paragraphText));
  d.paragraphs.push(M.makeParagraph('Custom','&lt;script&gt;\nSecond line'));
  const s=T.importText(T.exportText(d,'structured'),'structured');assert.deepEqual(s.doc.paragraphs.map(M.paragraphText),d.paragraphs.map(M.paragraphText));assert.equal(s.doc.paragraphs.at(-1).type,'Custom');assert.doesNotMatch(s.doc.paragraphs.at(-1).html,/<script>/);
  assert.throws(()=>T.importText('x','structured'),/header/);
});
test('Fountain keeps Action spacing and soft breaks separate from block syntax', () => {
  const { doc, elements } = T.importText('  Card:\r\n\tRoom\t412  \r\n!INT. PRINTED ON CARD\r\n\r\n!   Next beat.\r\n\r\n>   THE END   <\r\n\r\n  MARA\n   Hi.');
  assert.deepEqual(elements.map(p => [p.type, p.text]), [
    ['Action', '  Card:\n    Room    412  \nINT. PRINTED ON CARD'],
    ['Action', '   Next beat.'], ['Action', 'THE END'], ['Character', 'MARA'], ['Dialogue', 'Hi.'],
  ]);
  assert.equal(doc.paragraphs[2].alignment, 'center');
  assert.deepEqual(T.importText(T.exportText(doc)).elements, elements);
});
test('Fountain turns inline emphasis into editable runs and preserves escaped literals', () => {
  const source = '!_A *quiet* beat._ **Bold** ***Both*** **\\*9765\\*** <img src=x> \\_literal\\_';
  const { doc, elements } = T.importText(source);
  assert.equal(elements[0].text, 'A quiet beat. Bold Both *9765* <img src=x> _literal_');
  const runs = X.htmlToRuns(doc.paragraphs[0].html);
  assert.deepEqual(runs.map(r => [r.text, r.style]), [
    ['A ', 'Underline'], ['quiet', 'Italic+Underline'], [' beat.', 'Underline'],
    [' ', ''], ['Bold', 'Bold'], [' ', ''], ['Both', 'Bold+Italic'],
    [' ', ''], ['*9765*', 'Bold'], [' <img src=x> _literal_', ''],
  ]);
  assert.doesNotMatch(doc.paragraphs[0].html, /<img/);
  assert.deepEqual(X.htmlToRuns(T.importText(T.exportText(doc)).doc.paragraphs[0].html), runs);
});
test('Fountain pairs emphasis within a line and leaves unmatched markers visible', () => {
  const { doc } = T.importText('@MARA\nDial *69 and *23. *Wait\nnow*. **Speak *up***\n\n!\\*plain\\* * spaced * _open');
  assert.deepEqual(doc.paragraphs.map(M.paragraphText), ['MARA', 'Dial *69 and *23. *Wait', 'now*. Speak up', '*plain* * spaced * _open']);
  assert.deepEqual(X.htmlToRuns(doc.paragraphs[2].html).map(r => r.style), ['', 'Bold', 'Bold+Italic']);
});
test('Fountain triple stars can end either inner style first', () => {
  const { doc } = T.importText('!***Both** italic* and ***both* bold**');
  assert.deepEqual(X.htmlToRuns(doc.paragraphs[0].html).map(r => [r.text, r.style]), [
    ['Both', 'Bold+Italic'], [' italic', 'Italic'], [' and ', ''],
    ['both', 'Bold+Italic'], [' bold', 'Bold'],
  ]);
});
test('Fountain detects space-separated scene prefixes only at block boundaries', () => {
  const headings = ['int', 'EXT', 'Est', 'INT./EXT', 'INT/EXT', 'I/E'].map(prefix => prefix + ' HALL - DAY');
  const { doc } = T.importText(headings.join('\n\n') + ' #1A#\n\nA card reads:\nINT. ROOM\n\n@MARA\nEXT. is short for exterior.\n\n. . .');
  assert.deepEqual(doc.paragraphs.filter(p => p.type === 'Scene Heading').map(M.paragraphText), headings);
  assert.equal(doc.paragraphs[5].scene.number, '1A');
  assert.deepEqual(doc.paragraphs.slice(6).map(p => [p.type, M.paragraphText(p)]), [
    ['Action','A card reads:\nINT. ROOM'], ['Character','MARA'], ['Dialogue','EXT. is short for exterior.'], ['Action','. . .'],
  ]);
});
test('Fountain preserves styled parentheticals without adding a second pair of parentheses', () => {
  const doc = fixture();
  doc.paragraphs.splice(3, 0, M.makeParagraph('Parenthetical', '', {html:'<i>(softly)</i>'}));
  const p = T.importText(T.exportText(doc)).doc.paragraphs[3];
  assert.equal(p.type, 'Parenthetical');
  assert.deepEqual(X.htmlToRuns(p.html), [{text:'(softly)', style:'Italic'}]);
});
test('literal dialogue markers never become commands, headings or discarded text on Fountain export', () => {
  const doc = fixture();
  const lines = ['#1', '= danger', '===', '@home', '!Stop', '>go', '~quiet', '.com', '...what?', '\\#literal'];
  doc.paragraphs = [M.makeParagraph('Character','MARA'), ...lines.map(line => M.makeParagraph('Dialogue',line))];
  const {elements, warnings} = T.importText(T.exportText(doc));
  assert.deepEqual(elements, [{type:'Character',text:'MARA'}, ...lines.map(text => ({type:'Dialogue',text}))]);
  assert.deepEqual(warnings, []);
});
test('Fountain export uses editable styles, keeps literal markup and resets styles on soft breaks', () => {
  const doc = fixture();
  doc.paragraphs = [M.makeParagraph('Action', '', {html:'<b>Go </b><i>now<br>INT. HERE</i> *plain* _x_ \\ [[note]]'})];
  const output = T.exportText(doc);
  assert.ok(output.endsWith('!**Go** *now*\n!*INT. HERE* \\*plain\\* \\_x\\_ \\\\ \\[\\[note\\]\\]'), output);
  const reopened = T.importText(output).doc;
  assert.equal(M.paragraphText(reopened.paragraphs[0]), 'Go now\nINT. HERE *plain* _x_ \\ [[note]]');
});
test('Fountain export cannot turn emphasized path segments into boneyard comments', () => {
  const doc = fixture();
  doc.paragraphs = [M.makeParagraph('Action', '', {html:'Open /<em>folder</em>/file. Keep /<strong>this</strong> too.'})];
  const exported = T.exportText(doc);
  const reopened = T.importText(exported + '\n\n/* actual comment */').doc;
  assert.deepEqual(X.htmlToRuns(reopened.paragraphs[0].html), X.htmlToRuns(doc.paragraphs[0].html));
});
test('Fountain keeps adjacent combinations of bold, italic and underline within words', () => {
  const doc = fixture();
  const styles = ['', 'Bold', 'Italic', 'Underline', 'Bold+Italic', 'Bold+Underline', 'Italic+Underline', 'Bold+Italic+Underline'];
  doc.paragraphs = styles.flatMap(left => styles.flatMap(middle => styles.map(right =>
    M.makeParagraph('Action', '', {html:X.runsToHtml([
      {text:'a',style:left}, {text:'b',style:middle}, {text:'c',style:right},
    ])}))));
  const reopened = T.importText(T.exportText(doc)).doc;
  for (const [index, p] of doc.paragraphs.entries()) {
    assert.deepEqual(X.htmlToRuns(reopened.paragraphs[index].html), X.htmlToRuns(p.html), p.html);
  }
});
test('Fountain blank lines end speech and dual dialogue stays within consecutive speeches', () => {
  const input = 'MARA (on the radio)\n(quietly)\n\n(Mara shuts the door.)\n\nELIAS^\nToo late.\n\nMARA\nFirst line.\n  \nSecond line.\n\nELIAS^\nMy line.\n\nCUT TO:\n\n>THE END<';
  const { doc, warnings } = T.importText(input);
  assert.ok(warnings.some(warning => warning.includes('unpaired speech')));
  const paragraphs = doc.paragraphs;
  assert.deepEqual(paragraphs.map(p => p.type), ['Character', 'Parenthetical', 'Action', 'Character', 'Dialogue',
    'Character', 'Dialogue', 'Dialogue', 'Dialogue', 'Character', 'Dialogue', 'Transition', 'Action']);
  assert.equal(paragraphs[3].dualGroup, null);
  assert.ok(paragraphs[5].dualGroup);
  assert.deepEqual(paragraphs.slice(5, 11).map(p => p.dualSide), [0, 0, 0, 0, 1, 1]);
  assert.equal(paragraphs.at(-1).alignment, 'center');
  assert.match(T.exportText(doc), /First line\.\n  \nSecond line\./);
});
test('Fountain boneyards omit only complete comments and retain the surrounding script', () => {
  const imported = T.importText('!Before /* omit me */and after.\n\n/*\nINT. REMOVED SCENE - DAY\n*/!Still here.\n\n!Keep this /* unfinished comment.\n\n!Last line.');
  assert.deepEqual(imported.elements.map(item => item.text), ['Before and after.', 'Still here.', 'Keep this /* unfinished comment.', 'Last line.']);
  assert.ok(imported.warnings.includes('Boneyard text omitted.'));
  assert.ok(imported.warnings.some(warning => warning.includes('unclosed boneyard')));
});
test('Fountain carries explicit page breaks through preview, layout and export', () => {
  const input = '!First page.\r\n\r\n====\r\n= Outline only\r\n\r\n.INT. ROOM - DAY\r\n\r\n@MARA\r\nFirst line.\r\n===\r\nSecond line.';
  const { doc, elements, warnings } = T.importText(input);
  assert.deepEqual(elements.map(p => [p.type, p.text, Boolean(p.pageBreakBefore)]), [
    ['Action', 'First page.', false],
    ['Scene Heading', 'INT. ROOM - DAY', true],
    ['Character', 'MARA', false],
    ['Dialogue', 'First line.', false],
    ['Dialogue', 'Second line.', true],
  ]);
  assert.ok(warnings.includes('Outline or note line omitted: = Outline only'));
  assert.deepEqual(P.layout(doc).pages.map(page => page.blocks[0].paragraph.id),
    [doc.paragraphs[0].id, doc.paragraphs[1].id, doc.paragraphs[4].id]);
  const exported = T.exportText(doc);
  assert.match(exported, /First page\.\n\n===\n\n\.INT\. ROOM - DAY/);
  assert.match(exported, /First line\.\n===\nSecond line\./);
  assert.deepEqual(T.importText(exported).elements, elements);
  assert.ok(T.importText('!Last page.\n\n===').warnings.some(warning => warning.includes('no following paragraph')));
});
test('31: scene timing, literal pronunciation and speaker profiles are deterministic and omit omitted scenes',()=>{
  const d=fixture();d.production.read={wordsPerMinute:120,pronunciations:{'Line':'Lynn','Lynn':'WRONG'},profiles:{MARA:{voice:'Test voice',rate:1.2,pitch:0.8}}};
  const r=T.readPlan(d);assert.equal(r.scenes.length,3);assert.match(r.items.find(i=>i.speaker==='MARA').text,/Lynn/);assert.doesNotMatch(r.items.find(i=>i.speaker==='MARA').text,/WRONG/);assert.equal(r.items.find(i=>i.speaker==='MARA').profile.voice,'Test voice');
  d.paragraphs[4].scene.omit=true;assert.equal(T.readPlan(d).scenes.length,2);assert.equal(T.readPlan(d).seconds,T.readPlan(d).seconds);
});
test('32: review role is enforced on owner import, approval invalidates on edits and clean copies remove private data',()=>{
  let d=fixture();d.workspaceNotes=[{id:'note',title:'Private',text:'Secret'}];d.paragraphs[0].scene.notes='private';
  const invite=T.invite(d,'reader');assert.throws(()=>T.applyResponse(invite.doc,{kind:'azkript-response',version:1,token:invite.packet.token,copyFingerprint:invite.packet.fingerprint,author:'Reviewer',body:'Forged comment'}),/Read-only/);
  const c=T.invite(d,'commenter'),response=T.respond(c.packet,{author:'Sam',body:'Check prop',paragraphId:c.packet.draft.paragraphs[1].id});d=T.applyResponse(c.doc,response);assert.equal(d.production.review.comments.length,1);assert.throws(()=>T.approve(d,'Owner','owner'),/Resolve/);
  assert.throws(()=>T.applyResponse(d,response),/consumed/);d.production.review.comments[0].resolved=true;
  const a=T.invite(d,'approver');d=T.applyResponse(a.doc,T.respond(a.packet,{author:'Sam',approve:true}));assert.ok(T.approvalValid(d));d.paragraphs[1].html+=' edit';assert.equal(T.approvalValid(d),false);
  const clean=T.reviewCopy(d);assert.deepEqual(clean.production,{});assert.deepEqual(clean.workspaceNotes,[]);assert.equal(clean.paragraphs[0].scene.notes,'');
  const stale=T.invite(d,'commenter');stale.doc.paragraphs[1].html+=' edit';assert.throws(()=>T.applyResponse(stale.doc,T.respond(stale.packet,{author:'Sam',body:'stale'})),/changed draft/);
});
test('reviewers cannot export a response that both opens a comment and approves the draft', () => {
  const {packet} = T.invite(fixture(), 'approver');
  assert.throws(() => T.respond(packet, {author:'Mara', body:'Fix the scene number', approve:true}), /comment.*approv/i);
  assert.equal(T.respond(packet, {author:'Mara', body:' ', approve:true}).approve, true);
});
