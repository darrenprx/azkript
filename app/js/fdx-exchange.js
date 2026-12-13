/* Local FDX exchange checks. XML inventory is separate from editor semantics. */
(function (root) {
  'use strict';

  const { FDX, FDModel: model } = root;
  const fields = {
    FinalDraft: 'DocumentType Template Version Title',
    DocumentRef: 'id', Content: '',
    Paragraph: 'Type id Number Alignment LeftIndent RightIndent FirstIndent SpaceBefore Spacing Leading StartsNewPage OutlineLevel RevisionID',
    Text: 'Font Size Style Color Background RevisionID TagNumber',
    DynamicLabel: 'Type Font Size Style Color Background RevisionID TagNumber',
    DualDialogue: '', ScriptNotes: '', ScriptNote: 'Color Range',
    SceneProperties: 'Number SceneNumber Length Page Title Color Summary Synopsis Notes Omit Omitted',
    TitlePage: '', HeaderAndFooter: 'HeaderVisible FooterVisible HeaderFirstPage StartingPage', Header: '', Footer: '',
    PageLayout: 'TopMargin BottomMargin HeaderMargin FooterMargin UsesSmartQuotes', PageSize: 'Width Height',
    ElementSettings: 'Type', FontSpec: 'Font Size Style Color Background',
    ParagraphSpec: 'Alignment LeftIndent RightIndent FirstIndent SpaceBefore Spacing Leading StartsNewPage',
    Behavior: 'ReturnKey TabKey Shortcut', Outline: 'Level CanHide',
    Revisions: 'ActiveSet RevisionMode Location', Revision: 'ID Name Color PageColor Mark',
    SmartType: '', Characters: '', Character: 'Name Color Visible', Locations: '', Location: '',
    TimesOfDay: 'Separator', TimeOfDay: '', Transitions: '', Transition: '', Extensions: '', Extension: '',
    MoresAndContinueds: '', DialogueBreaks: 'BottomOfPage TopOfNext DialogueBottom DialogueTop AutomaticCharacterContinueds',
    SceneBreaks: 'ContinuedNumber SceneTop SceneBottom', SceneNumberOptions: 'ShowNumbersOnLeft ShowNumbersOnRight', TargetScriptLength: '',
    Actors: '', Actor: 'Name MacVoice WinVoice Pitch Speed', Cast: '', Narrator: 'Actor', Member: 'Character Actor', Element: 'Type',
    CastList: 'SortOption', CharacterHighlighting: '', TagData: '', TagCategories: '', TagDefinitions: '', Tags: '',
    TagCategory: 'Id Name Number Color Style', TagDefinition: 'Id Label CatId Number', Tag: 'Number', DefId: '', LinkedTo: '',
    ListItems: '', ListItem: 'Id Type Title Color', SubordinateTo: 'Type Number Length Level Order',
    DisplayBoards: '', DisplayBoard: 'Id Type Width Height ZoomLevel ScrollOrigin', Item: 'Id Left Top Width Height Visible', Lane: 'Label Level',
  };
  const understood = new Map(Object.entries(fields).map(([name, attrs]) => [name, new Set(attrs.split(' '))]));
  const formatFields = ['alignment', 'spacing', 'spaceBefore', 'leading', 'pageBreakBefore'];
  const runFormatFields = ['Font', 'Size', 'Color', 'Background'];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const numericFormat = value => value != null && String(value).trim() && Number.isFinite(Number(value)) ? Number(value) : value;

  function canonical(node) {
    const text = node.children.length === 0;
    return [node.namespaceURI, node.localName,
      Array.from(node.attributes).filter(attr => attr.namespaceURI !== 'http://www.w3.org/2000/xmlns/')
        .map(attr => [attr.namespaceURI, attr.localName, attr.value]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      Array.from(node.childNodes).flatMap(child => {
        if (child.nodeType === 1) return [canonical(child)];
        return (child.nodeType === 3 || child.nodeType === 4) && (text || child.nodeValue.trim()) ? [child.nodeValue] : [];
      })];
  }

  function opaqueRecords(structure, bindings, groupParagraphs = false) {
    const paragraphs = new Map(structure.paragraphs.map((node, index) => [node, {
      id: model.toUuid(node.getAttribute('id') || bindings?.[index] || `paragraph:${index}`),
      label: `Paragraph ${index + 1}`,
    }]));
    const records = [];
    function visit(node, path, label) {
      if (node.localName === 'AzkriptData' || node.localName === 'StudioData') return;
      const paragraph = paragraphs.get(node);
      const here = paragraph ? (groupParagraphs ? 'paragraph' : `paragraph/${paragraph.id}`) : `${path}/${node.localName}`;
      const where = paragraph?.label || label || node.nodeName;
      const known = !node.namespaceURI && understood.get(node.localName);
      if (!known) {
        records.push({ key: JSON.stringify([here, canonical(node)]), field: node.nodeName, where });
        return;
      }
      // Repositioning a note is expected. Dropping the range entirely still
      // needs a reviewed copy, including notes without an author or ID.
      if (node.localName === 'ScriptNote' && node.hasAttribute('Range')) {
        records.push({ key: JSON.stringify([here, 'Range']), field: 'ScriptNote range', where });
      }
      for (const attr of node.attributes) {
        if (attr.namespaceURI === 'http://www.w3.org/2000/xmlns/' || (!attr.namespaceURI && known.has(attr.name))) continue;
        records.push({ key: JSON.stringify([here, attr.namespaceURI, attr.localName, attr.value]), field: attr.name, where });
      }
      for (const child of node.children) visit(child, here, paragraph || label ? where : '');
    }
    visit(structure.root, '', '');
    return records;
  }

  function opaqueLosses(doc, contents, previous = doc.sourceFDX, outgoing = FDX.exchangeStructure(contents)) {
    if (!previous?.xml) return [];
    const source = FDX.exchangeStructure(previous.xml);
    const counts = new Map();
    for (const record of opaqueRecords(outgoing, doc.paragraphs.map(p => p.id))) counts.set(record.key, (counts.get(record.key) || 0) + 1);
    const losses = new Map();
    for (const record of opaqueRecords(source, previous.paragraphBindings)) {
      const count = counts.get(record.key) || 0;
      if (count) counts.set(record.key, count - 1);
      else losses.set(JSON.stringify([record.where, record.field]), {
        code: 'opaque-xml-changed', message: `${record.where}: unmodeled FDX data “${record.field}” was changed or removed in the outgoing copy.`,
      });
    }
    return [...losses.values()];
  }

  function paragraphFormat(paragraph, lengths = true) {
    const runs = [];
    for (const run of FDX.htmlToRuns(paragraph.html)) {
      const attrs = run.attrs || {};
      const format = [run.nodeType || '', run.style, ...runFormatFields.map(name => name === 'Size' ? numericFormat(attrs[name] ?? '') : attrs[name] ?? '')];
      const previous = runs.at(-1);
      if (previous && same(previous.format, format)) previous.length += run.text.length;
      else runs.push({ format, length: run.text.length });
    }
    return [...formatFields.map(name => name === 'spacing' ? numericFormat(paragraph[name] ?? null) : paragraph[name] ?? null), paragraph.dualSide ?? null,
      lengths ? runs : runs.map(run => run.format)];
  }

  function revisionFields(doc) {
    const { enabled, current, history } = doc.revision;
    return [enabled, current, history.map(entry => [entry.id, entry.name, entry.hex, entry.pageColor])];
  }

  function paragraphRevision(paragraph, source, lengths = true) {
    const runs = [];
    const reassigned = FDX.reassignedRevision(paragraph, source);
    const inherited = source ? source.inherited : paragraph.revision;
    for (const run of FDX.htmlToRuns(paragraph.html)) {
      const revision = Number(reassigned ? paragraph.revision : run.attrs?.RevisionID ?? inherited) || 0;
      if (runs.at(-1)?.revision === revision) runs.at(-1).length += run.text.length;
      else runs.push({ revision, length: run.text.length });
    }
    return [paragraph.revision, lengths ? runs : runs.map(run => run.revision)];
  }

  function compareScreenplay(before, after, outgoing) {
    const oldMarks = FDX.sourceRevisionMarks(before);
    const newMarks = FDX.sourceRevisionMarks(after, outgoing?.paragraphs);
    const numbers = new Map(model.getScenes(before).map(scene => [scene.id, scene.number]));
    const reopenedNumbers = new Map(model.getScenes(after).map(scene => [scene.id, scene.number]));
    const issued = Object.keys(before.production.sceneNumbers || {}).length > 0;
    function sameScene(a, b, index) {
      if (Boolean(a.scene?.omit) !== Boolean(b.scene?.omit)) return false;
      const expected = numbers.get(a.id);
      if (expected !== reopenedNumbers.get(b.id)) return false;
      if (!expected || !outgoing) return true;
      const native = outgoing.paragraphs[index]?.getAttribute('Number');
      return native ? native === expected : !issued || b.scene?.number === expected;
    }
    const fields = [
      ['Screenplay content', (a, b) => a.type === b.type && model.paragraphText(a) === model.paragraphText(b)],
      ['Paragraph and inline formatting', (a, b) => same(paragraphFormat(a), paragraphFormat(b))],
      ['Paragraph revision marks', (a, b) => same(paragraphRevision(a, oldMarks.get(a.id)), paragraphRevision(b, newMarks.get(b.id)))],
      ['ScriptNotes', (a, b) => (a.note || '') === (b.note || '')],
      ['Scene numbers and omissions', sameScene],
    ];
    const checked = fields.map(([label, check]) => ({ label, retained: before.paragraphs.length === after.paragraphs.length &&
      before.paragraphs.every((paragraph, index) => check(paragraph, after.paragraphs[index], index)) }));
    checked.push({ label: 'Revision sets', retained: same(revisionFields(before), revisionFields(after)) });
    return checked;
  }

  function reviewOutput(doc, contents = FDX.serialize(doc), previous = doc.sourceFDX) {
    const outgoing = FDX.exchangeStructure(contents);
    const reopened = outgoing.readDocument();
    const checked = compareScreenplay(doc, reopened, outgoing);
    return { contents, checked, opaque: opaqueLosses(doc, contents, previous, outgoing), issues: outgoing.issues,
      hasAzkriptData: reopened.meta.azkriptData };
  }

  function sortedJson(value) {
    if (Array.isArray(value)) return value.map(sortedJson);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedJson(value[key])]));
  }

  function appData(root) {
    const node = Array.from(root.children).find(child => ['azkriptdata', 'studiodata'].includes(child.localName.toLowerCase()));
    if (!node) return null;
    try {
      const payload = JSON.parse(node.textContent);
      if (!payload || typeof payload !== 'object') return payload;
      const { documentId, sourceFingerprint, nativeSignatures, ...content } = payload;
      return sortedJson(content);
    } catch { return node.textContent; }
  }

  function readComparison(contents) {
    const structure = FDX.exchangeStructure(contents);
    const doc = structure.readDocument();
    const marks = FDX.sourceRevisionMarks(doc, structure.paragraphs);
    const paragraphs = doc.paragraphs.map((paragraph, index) => ({
      paragraph, id: structure.paragraphs[index]?.getAttribute('id'),
      mark: marks.get(paragraph.id), number: structure.paragraphs[index]?.getAttribute('Number'),
      body: [paragraph.type, model.paragraphText(paragraph)],
    }));
    const scenes = [];
    for (const row of paragraphs) {
      if (row.paragraph.type === 'Scene Heading' || !scenes.length) {
        const heading = row.paragraph.type === 'Scene Heading';
        const label = heading ? row.body[1].trim() || 'Untitled scene' : 'Opening paragraphs';
        scenes.push({ label, id: heading ? row.id : null, opening: !heading,
          number: row.number || row.paragraph.scene?.number || '',
          override: row.paragraph.scene?.number || row.number || '', omitted: Boolean(row.paragraph.scene?.omit), rows: [] });
      }
      scenes.at(-1).rows.push(row);
    }
    for (const scene of scenes) {
      scene.heading = scene.opening ? null : scene.label.toLowerCase().replace(/\s+/g, ' ');
      scene.body = scene.rows.map(row => row.body);
    }
    const nativeProduction = new Set(['Cast', 'Actors', 'CastList', 'TagData', 'LockedPages', 'ListItems', 'DisplayBoards', 'Watermarking']);
    return { scenes, issues: structure.issues, metadata: {
      'Title and title page': [doc.title, doc.author, sortedJson(doc.titlePage)],
      'Page settings and elements': [sortedJson(doc.page), sortedJson(doc.elements), sortedJson(doc.headerFooter)],
      'Revision sets': revisionFields(doc),
      'Document ScriptNotes': Array.from(structure.root.children).filter(node => node.localName === 'ScriptNotes').map(canonical),
      'Native production XML': Array.from(structure.root.children).filter(node => nativeProduction.has(node.localName))
        .map(node => JSON.stringify(canonical(node))).sort(),
      'Unmodeled FDX data': opaqueRecords(structure, undefined, true).map(record => record.key).sort(),
      'Azkript-specific data': appData(structure.root),
    } };
  }

  function matchUnique(before, after, rules) {
    const matches = new Map(), used = new Set();
    function unique(rows, matched, keyFor) {
      const keys = new Map();
      rows.forEach((row, index) => {
        if (matched.has(index)) return;
        const key = keyFor(row);
        if (key) keys.set(key, keys.has(key) ? null : index);
      });
      return keys;
    }
    for (const [rule, keyFor] of rules) {
      const oldKeys = unique(before, used, keyFor), newKeys = unique(after, matches, keyFor);
      for (const [key, next] of newKeys) {
        const previous = oldKeys.get(key);
        if (next == null || previous == null) continue;
        matches.set(next, { previous, rule });
        used.add(previous);
      }
    }
    return { matches, used };
  }

  function changedScene(before, after, orderChanged) {
    const changes = [];
    const contentChanged = !same(before.body, after.body);
    const pairs = contentChanged ? matchUnique(before.rows, after.rows, [
      ['ID', row => row.id], ['Text', row => JSON.stringify(row.body)],
    ]).matches : new Map(after.rows.map((_, index) => [index, { previous: index }]));
    const differs = check => Array.from(pairs).some(([index, { previous }]) => {
      const old = before.rows[previous], next = after.rows[index];
      const sameText = old.body[1] === next.body[1];
      return !same(check(old, sameText), check(next, sameText));
    });
    if (orderChanged) changes.push('Order');
    if (contentChanged) changes.push('Screenplay text or element type');
    if (differs((row, lengths) => paragraphFormat(row.paragraph, lengths))) changes.push('Formatting');
    if (differs((row, lengths) => paragraphRevision(row.paragraph, row.mark, lengths))) changes.push('Revision marks');
    if (differs(row => row.paragraph.note)) changes.push('ScriptNotes');
    if (before.number !== after.number || before.override !== after.override) changes.push('Scene number');
    if (before.omitted !== after.omitted) changes.push(after.omitted ? 'Omitted' : 'Restored');
    const firstChange = contentChanged ? before.body.findIndex((row, index) => !same(row, after.body[index])) : -1;
    const start = firstChange < 0 ? before.body.length : firstChange;
    return { changes, ...(contentChanged ? { beforeText: excerpt(before, start), afterText: excerpt(after, start) } : {}) };
  }

  function excerpt(scene, start = 0) {
    return scene.body.slice(start, start + 4).map(([type, text]) => `${type}: ${text.slice(0, 240)}`).join('\n');
  }

  function compareFiles(beforeContents, afterContents) {
    const before = readComparison(beforeContents), after = readComparison(afterContents);
    const old = before.scenes, next = after.scenes;
    const metadataChanged = Object.keys(before.metadata).filter(section => !same(before.metadata[section], after.metadata[section]));
    const result = { metadataChanged, beforeIssues: before.issues, afterIssues: after.issues,
      counts: { changed: 0, added: 0, removed: 0, ambiguous: 0 }, events: [] };
    const append = (kind, event) => {
      result.counts[kind]++;
      result.events.push({ kind, ...event });
    };
    const sceneSignature = scene => [scene.body, scene.number, scene.override, scene.omitted,
      scene.rows.map(row => [paragraphFormat(row.paragraph), paragraphRevision(row.paragraph, row.mark), row.paragraph.note])];
    const oldIDs = new Set(old.map(scene => scene.id).filter(Boolean)), newIDs = new Set(next.map(scene => scene.id).filter(Boolean));
    const sharedIDs = (scenes, ids) => scenes.map(scene => scene.id).filter(id => ids.has(id));
    if (old.length === next.length && same(sharedIDs(old, newIDs), sharedIDs(next, oldIDs)) &&
        old.every((scene, index) => same(sceneSignature(scene), sceneSignature(next[index])))) return result;

    const { matches, used } = matchUnique(old, next, [
      ['Opening paragraphs', scene => scene.opening ? 'opening' : null],
      // A re-export can reuse IDs for different scenes. Exact content anchors
      // surviving scenes before IDs are used to match rewritten scenes.
      ['Exact scene content', scene => scene.opening || !scene.heading ? null : JSON.stringify(scene.body)],
      ['Paragraph ID', scene => scene.id],
      ['Unique heading', scene => scene.heading],
    ]);
    const remainingOld = new Set(old.filter((_, index) => !used.has(index)).map(scene => scene.heading).filter(Boolean));
    const ambiguous = new Map();
    const oldRanks = new Map([...used].sort((a, b) => a - b).map((index, rank) => [index, rank]));
    let rank = 0;
    next.forEach((scene, index) => {
      const match = matches.get(index);
      if (!match) {
        if (remainingOld.has(scene.heading)) ambiguous.set(scene.heading, scene.label);
        else append('added', { label: scene.label, afterText: excerpt(scene) });
        return;
      }
      const previous = old[match.previous];
      const delta = changedScene(previous, scene, oldRanks.get(match.previous) !== rank++);
      if (delta.changes.length) append('changed', { label: scene.label, match: match.rule, ...delta });
    });
    old.forEach((scene, index) => {
      if (!used.has(index) && !ambiguous.has(scene.heading)) append('removed', { label: scene.label, beforeText: excerpt(scene) });
    });
    for (const label of ambiguous.values()) append('ambiguous', { label });
    return result;
  }

  root.FDXExchange = { reviewOutput, opaqueLosses, compareFiles, compareScreenplay };
})(window);
