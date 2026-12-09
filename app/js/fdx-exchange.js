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
    DualDialogue: '', ScriptNotes: '', ScriptNote: 'Color',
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

  function opaqueRecords(structure, bindings) {
    const paragraphs = new Map(structure.paragraphs.map((node, index) => [node, {
      id: model.toUuid(node.getAttribute('id') || bindings?.[index] || `paragraph:${index}`),
      label: `Paragraph ${index + 1}`,
    }]));
    const records = [];
    function visit(node, path, label) {
      if (node.localName === 'AzkriptData' || node.localName === 'StudioData') return;
      const paragraph = paragraphs.get(node);
      const here = paragraph ? `paragraph/${paragraph.id}` : `${path}/${node.localName}`;
      const where = paragraph?.label || label || node.nodeName;
      const known = !node.namespaceURI && understood.get(node.localName);
      if (!known) {
        records.push({ key: JSON.stringify([here, canonical(node)]), field: node.nodeName, where });
        return;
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

  function paragraphFormat(paragraph) {
    const runs = [];
    for (const run of FDX.htmlToRuns(paragraph.html)) {
      const attrs = run.attrs || {};
      const format = [run.nodeType || '', run.style, ...runFormatFields.map(name => attrs[name] ?? '')];
      const previous = runs.at(-1);
      if (previous && same(previous.format, format)) previous.length += run.text.length;
      else runs.push({ format, length: run.text.length });
    }
    return [...formatFields.map(name => paragraph[name] ?? null), paragraph.dualSide ?? null, runs];
  }

  function revisionFields(doc) {
    const { enabled, current, history } = doc.revision;
    return [enabled, current, history.map(entry => [entry.id, entry.name, entry.hex, entry.pageColor])];
  }

  function paragraphRevision(paragraph) {
    const runs = [];
    for (const run of FDX.htmlToRuns(paragraph.html)) {
      const revision = Number(run.attrs?.RevisionID ?? paragraph.revision) || 0;
      if (runs.at(-1)?.revision === revision) runs.at(-1).length += run.text.length;
      else runs.push({ revision, length: run.text.length });
    }
    return [paragraph.revision, runs];
  }

  function reviewOutput(doc, contents = FDX.serialize(doc), previous = doc.sourceFDX) {
    const outgoing = FDX.exchangeStructure(contents);
    const reopened = FDX.parse(contents, outgoing.root);
    const fields = [
      ['Screenplay content', (a, b) => a.type === b.type && model.paragraphText(a) === model.paragraphText(b)],
      ['Paragraph and inline formatting', (a, b) => same(paragraphFormat(a), paragraphFormat(b))],
      ['Paragraph revision marks', (a, b) => same(paragraphRevision(a), paragraphRevision(b))],
      ['Scene numbers and omissions', (a, b) => (a.scene?.number || '') === (b.scene?.number || '') && Boolean(a.scene?.omit) === Boolean(b.scene?.omit)],
    ];
    const checked = fields.map(([label, check]) => ({ label, retained: doc.paragraphs.length === reopened.paragraphs.length &&
      doc.paragraphs.every((paragraph, index) => check(paragraph, reopened.paragraphs[index])) }));
    checked.push({ label: 'Revision sets', retained: same(revisionFields(doc), revisionFields(reopened)) });
    return { contents, checked, opaque: opaqueLosses(doc, contents, previous, outgoing), issues: outgoing.issues,
      hasAzkriptData: reopened.meta.azkriptData };
  }

  root.FDXExchange = { reviewOutput, opaqueLosses };
})(window);
