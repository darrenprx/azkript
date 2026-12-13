/* Authorized synthetic/native XML and local-template interoperability checks. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..');
const { chromium } = require(path.join(root, 'node_modules/playwright-core'));
async function walk(folder) {
  const all = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) all.push(...await walk(file));
    else if (/\.fdxt?$/i.test(entry.name)) all.push(file);
  }
  return all.sort();
}
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--mute-audio'] });
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.join(root, 'app/index.html')).href);
    await page.waitForFunction(() => !!window.FDX);
    const fixture = await fs.readFile(path.join(__dirname, 'fixtures/interchange-native.fdx'), 'utf8');
    const result = await page.evaluate(xml => {
      const read = xml => new DOMParser().parseFromString(xml, 'application/xml');
      const serial = node => new XMLSerializer().serializeToString(node);
      const original = read(xml), doc = FDX.parse(xml);
      const share = FDX.parse(xml);
      share.title = 'Private title';
      share.titlePage = { enabled:true, title:share.title, author:'Private author', contact:'Private address' };
      const clean = FDX.serializeReview(share);
      const redacted = FDX.serializeReview(share, true);
      for (const copy of [clean, redacted]) {
        if (/AzkriptData|ScriptNote|TagNumber|TagData|future:Flag|FutureVendor|CONFIDENTIAL|A lab|Custom="keep"/.test(copy))
          throw new Error('Private XML survived in review copy');
        if (FDX.parse(copy).paragraphs.map(FDModel.paragraphText).join('\n') !== share.paragraphs.map(FDModel.paragraphText).join('\n'))
          throw new Error('Review copy changed screenplay text');
      }
      if (!clean.includes('Private address') || !clean.includes('Custom Pass') || /Private|Custom Pass|<TitlePage|RevisionID="13"|d242ec24/.test(redacted))
        throw new Error('Review preset metadata mismatch');
      const spec = FDModel.elementSpec('Lyrics', doc);
      const source = doc.sourceFDX;
      const normalized = FDModel.normalizeDocument(doc), cloned = FDModel.cloneDocument(doc);
      const docId = doc.documentId;
      doc.title = 'Renamed script';
      doc.paragraphs[0].html = 'INT. LAB - DAWN';
      const output = FDX.serialize(doc), tree = read(output);
      const byId = (tree, id) => [...tree.querySelectorAll('Paragraph')].find(p => p.getAttribute('id') === id);
      const customId = doc.paragraphs[1].id;
      const nativeOnly = read(output); nativeOnly.querySelector('AzkriptData').remove();
      const reimported = FDX.parse(serial(nativeOnly));
      const checks = {
        stableIdentity: tree.querySelector('DocumentRef').getAttribute('id') === docId && normalized.documentId === docId,
        sharedImmutableSource: cloned.sourceFDX === source && normalized.sourceFDX === source,
        unknownSection: serial(tree.querySelector('FutureVendorSection')) === serial(original.querySelector('FutureVendorSection')),
        tags: serial(tree.querySelector('TagData')) === serial(original.querySelector('TagData')),
        boards: serial(tree.querySelector('DisplayBoards')) === serial(original.querySelector('DisplayBoards')),
        locks: serial(tree.querySelector('LockedPages')) === serial(original.querySelector('LockedPages')),
        unchangedCustomParagraph: serial(byId(tree, customId)) === serial(byId(original, customId)),
        unknownParagraphChild: !!tree.querySelector('VendorInline[Keep="yes"]'),
        unknownParagraphAttribute: byId(tree, doc.paragraphs[0].id).getAttribute('VendorParagraph') === 'keep',
        editedText: byId(tree, doc.paragraphs[0].id).querySelector('Text').textContent === 'INT. LAB - DAWN',
        customType: doc.paragraphs[1].type === 'Lyrics' && reimported.paragraphs[1].type === 'Lyrics',
        customGeometry: spec.left === 2.25 && spec.right === 6.25 && spec.before === 6 && spec.spacing === 1.5 && spec.startsNewPage,
        customFont: spec.font === 'Consolas' && spec.fontSize === 14,
        customFlow: FDModel.nextType('Lyrics', doc) === 'Lyrics' && FDModel.tabType('Lyrics', false, doc) === 'Action',
        header: doc.headerFooter.headerText === 'CONFIDENTIAL {PAGE}' && doc.headerFooter.startingPage === 3,
        smartType: doc.smartType.characters[0] === 'MARA' && doc.smartType.locations[0] === 'LAB',
        continuation: doc.moresContinueds.dialogueMore === '(PLUS)' && doc.settings.showMore === false,
        noGlobalElementsMutation: !FDModel.ELEMENTS.Lyrics,
        dualWrapperMetadata: !!tree.querySelector('Paragraph[VendorDualWrapper="keep"] > DualDialogue[VendorDual="keep"] > FutureDualMetadata') && !!tree.querySelector('FutureWrapperMetadata[Keep="yes"]'),
      };
      // Editing a rich native run keeps its original Text attributes, including
      // color precision, unknown tags and mixed-language content.
      doc.paragraphs[1].html = doc.paragraphs[1].html.replace('lyric', 'revised lyric');
      const rich = read(FDX.serialize(doc)).querySelector('Paragraph[Type="Lyrics"] > Text');
      checks.richRunAttributes = rich.getAttribute('Font') === 'Consolas' && rich.getAttribute('Size') === '14.00' && rich.getAttribute('Color') === '#94AA11150000' && rich.getAttribute('TagNumber') === '4' && rich.getAttribute('Style').includes('Superscript');
      checks.namespacedRunAttribute = rich.getAttributeNS('urn:azkript-synthetic-future', 'Flag') === 'keep';
      checks.richRunEdit = rich.textContent.includes('revised lyric');
      // Changes made by another editor must outrank stale private metadata.
      const external = read(FDX.serialize(doc));
      external.querySelector('Header > Paragraph > Text').textContent = 'VENDOR EDIT ';
      external.querySelector('SmartType > Characters > Character').textContent = 'ELIAS';
      const externalDoc = FDX.parse(serial(external));
      checks.externalNativeWins = externalDoc.headerFooter.headerText === 'VENDOR EDIT {PAGE}' && externalDoc.smartType.characters[0] === 'ELIAS';
      doc.headerFooter.headerText = 'NEW {PAGE}';
      doc.smartType.characters = ['NEW CHARACTER'];
      const edited = read(FDX.serialize(doc));
      edited.querySelector('AzkriptData').remove();
      const fields = FDX.parse(serial(edited));
      checks.nativeFieldEdits = fields.headerFooter.headerText === 'NEW {PAGE}' && fields.smartType.characters[0] === 'NEW CHARACTER';
      checks.futureHeaderPreserved = !!edited.querySelector('FutureHeaderMetadata[Keep="yes"]');
      checks.futureSmartTypePreserved = !!edited.querySelector('FutureSmartType[Keep="yes"]');
      checks.untouchedFooterPreserved = serial(edited.querySelector('Footer')) === serial(original.querySelector('Footer'));
      checks.headerFormattingRetained = edited.querySelector('Header > Paragraph').getAttribute('Alignment') === 'Right' && edited.querySelector('Header > Paragraph > Text').getAttribute('Size') === '10';
      doc.paragraphs[0].scene.synopsis = 'A synopsis edit';
      const sceneEdit = read(FDX.serialize(doc)).querySelector('SceneProperties');
      checks.targetedSceneEdit = sceneEdit.getAttribute('Summary') === 'A synopsis edit' && sceneEdit.getAttribute('Title') === 'A lab' && sceneEdit.getAttribute('VendorScene') === 'keep';
      const numberedTree = read(xml);
      const heading = numberedTree.querySelector('Content > Paragraph[Type="Scene Heading"]');
      heading.setAttribute('Number', '35');
      heading.querySelector('SceneProperties').removeAttribute('Number');
      heading.querySelector('SceneProperties').removeAttribute('SceneNumber');
      const numbered = FDX.parse(serial(numberedTree));
      checks.nativeParagraphNumberSurvives = FDModel.getScenes(FDX.parse(FDX.serialize(numbered)))[0].number === '35';
      numbered.paragraphs[0].scene.number = '';
      const reset = FDX.parse(FDX.serialize(numbered));
      reset.paragraphs.unshift(FDModel.makeParagraph('Scene Heading', 'EXT. NEW LOCATION - DAY'));
      const renumbered = FDX.serialize(reset);
      const renumberedTree = read(renumbered);
      checks.autoNumberTracksNewOrder = renumberedTree.querySelectorAll('Content > Paragraph[Type="Scene Heading"]')[1].getAttribute('Number') === '2' &&
        FDModel.getScenes(FDX.parse(renumbered))[1].paragraph.scene.number === '' &&
        renumberedTree.querySelector('SceneProperties[VendorScene="keep"]') !== null;
      doc.elements.Lyrics.before = 18;
      const geometryEdit = read(FDX.serialize(doc));
      const settings = geometryEdit.querySelector('ElementSettings[Type="Lyrics"]');
      checks.targetedGeometryEdit = settings.querySelector('ParagraphSpec').getAttribute('SpaceBefore') === '18' && settings.querySelector('FontSpec').getAttribute('Color') === '#FFFF00000000' && !!settings.querySelector('FutureElementMetadata[Keep="yes"]');
      const restored = FDModel.normalizeDocument(JSON.parse(JSON.stringify(doc)));
      checks.persistenceRetainsSource = restored.sourceFDX.xml === xml && read(FDX.serialize(restored)).querySelector('FutureVendorSection').getAttribute('Answer') === '42';
      const freshDoc = FDModel.blankDocument();
      freshDoc.headerFooter = { headerText: '', footerText: 'A footer', showHeader: false, showFooter: true, showOnFirstPage: true, startingPage: 7 };
      const freshNative = read(FDX.serialize(freshDoc)); freshNative.querySelector('AzkriptData').remove();
      const freshReloaded = FDX.parse(serial(freshNative));
      checks.newNativeHeaderFlags = freshReloaded.headerFooter.showHeader === false && freshReloaded.headerFooter.showFooter === true && freshReloaded.headerFooter.showOnFirstPage === true && freshReloaded.headerFooter.startingPage === 7 && freshReloaded.headerFooter.footerText === 'A footer';
      const changedRevision = read(FDX.serialize(FDModel.blankDocument()));
      changedRevision.documentElement.querySelector(':scope > Content > Paragraph > Text').setAttribute('RevisionID', '17');
      const changedRevisionDoc = FDX.parse(serial(changedRevision));
      checks.externalRevisionMarksWin = changedRevisionDoc.revision.enabled && changedRevisionDoc.paragraphs[0].revision === 17;
      const damaged = FDModel.cloneDocument(doc);
      damaged.sourceFDX = { ...damaged.sourceFDX, paragraphBindings: [] };
      try { FDX.serialize(damaged); checks.incompleteSourceStopsSave = false; }
      catch (error) { checks.incompleteSourceStopsSave = /paragraph bindings/.test(error.message); }
      const idless = FDX.parse('<FinalDraft><Content><Paragraph Type="Action"><Text>First</Text></Paragraph><Paragraph Type="Action"><Text>Second</Text></Paragraph></Content></FinalDraft>');
      const ids = idless.paragraphs.map(p => p.id);
      idless.workspaceNotes = [{ id: 'note', title: 'Reference', text: 'Keep the link', paragraphId: ids[1] }];
      const metadataOnly = FDX.parse(FDX.serialize(idless));
      checks.idlessParagraphLinksSurvive = new Set(ids).size === 2 && JSON.stringify(metadataOnly.paragraphs.map(p => p.id)) === JSON.stringify(ids) &&
        metadataOnly.workspaceNotes[0].paragraphId === metadataOnly.paragraphs[1].id;
      idless.paragraphs.reverse();
      const reordered = FDX.parse(FDX.serialize(idless));
      checks.idlessParagraphLinksFollowReorderedText = reordered.paragraphs[0].id === ids[1] && reordered.paragraphs[0].html === 'Second' &&
        reordered.workspaceNotes[0].paragraphId === reordered.paragraphs[0].id;
      const untouched = FDXExchange.reviewOutput(FDX.parse(xml));
      checks.outgoingRetainsUnchangedFixture = untouched.checked.every(item => item.retained) && untouched.opaque.length === 0 && untouched.hasAzkriptData;
      checks.outgoingSurfacesExistingBrokenReference = untouched.issues.some(issue => issue.code === 'native-reference');
      const replacement = FDX.parse(xml);
      replacement.paragraphs[1].html = 'Replace the original text run.';
      const reviewed = FDXExchange.reviewOutput(replacement);
      checks.outgoingReportsOpaqueRunLoss = !reviewed.contents.includes('future:Flag=') && reviewed.opaque.some(item => item.code === 'opaque-xml-changed' && item.message.includes('future:Flag'));
      const repeat = FDXExchange.reviewOutput(replacement, reviewed.contents, { xml: reviewed.contents, paragraphBindings: replacement.paragraphs.map(p => p.id) });
      checks.reviewedCopyBecomesTheNextOpaqueBaseline = repeat.opaque.length === 0;
      const mutated = read(untouched.contents);
      mutated.querySelector('FutureVendorSection').remove();
      checks.outgoingDetectsOpaqueSectionRemoval = FDXExchange.reviewOutput(FDX.parse(xml), serial(mutated)).opaque.some(item => item.message.includes('FutureVendorSection'));
      const noIds = FDX.parse('<FinalDraft><Content><Paragraph Type="Action"><Text Unmapped="keep">Text</Text></Paragraph></Content></FinalDraft>');
      checks.outgoingRetainsIdlessOpaqueData = FDXExchange.reviewOutput(noIds).opaque.length === 0;
      checks.outgoingDetectsDuplicateId = FDX.exchangeStructure('<FinalDraft><Content><Paragraph id="same"/><Paragraph id="same"/></Content></FinalDraft>').issues.some(item => item.code === 'duplicate-paragraph-id');
      try { FDXExchange.reviewOutput(doc, '<FinalDraft>'); checks.malformedOutgoingRejected = false; }
      catch (error) { checks.malformedOutgoingRejected = /Invalid FDX XML/.test(error.message); }
      const screenplay = (...blocks) => `<FinalDraft><Content>${blocks.join('')}</Content></FinalDraft>`;
      const noteXML = `<FinalDraft><Content>
        <Paragraph Type="Action"><Text>Go 😀</Text></Paragraph>
        <Paragraph Type="Action"><Text>Red </Text><Text>light</Text></Paragraph>
        <Paragraph Type="Action"><Text>End</Text></Paragraph></Content>
        <ScriptNotes><ScriptNote Id="3" Range="10,15" WriterName="Sam" RefId="abc">
          <Paragraph><Text Style="Bold">Check </Text>
            <Text>prop.</Text></Paragraph><Paragraph><Text>On set.</Text></Paragraph>
        </ScriptNote></ScriptNotes></FinalDraft>`;
      const noted = FDX.parse(noteXML);
      checks.documentNoteFindsItsParagraph = noted.paragraphs[1].note === 'Check prop.\nOn set.' && !noted.paragraphs[0].note;
      checks.documentNoteRetainsOriginalXML = serial(read(FDX.serialize(noted)).querySelector('ScriptNotes')) === serial(read(noteXML).querySelector('ScriptNotes'));
      noted.paragraphs[0].html = 'Now go 😀';
      noted.paragraphs[1].html = 'A Red light';
      const shifted = FDX.serialize(noted);
      checks.documentNoteTracksText = read(shifted).querySelector('ScriptNote').getAttribute('Range') === '16,21' &&
        FDXExchange.reviewOutput(noted, shifted).opaque.length === 0;
      noted.paragraphs[1].note = 'Check prop.\nOn location.';
      const revisedNote = FDX.serialize(noted);
      checks.documentNoteEditsInPlace = read(revisedNote).querySelectorAll('ScriptNote').length === 1 &&
        !!read(revisedNote).querySelector('FinalDraft > ScriptNotes > ScriptNote[RefId="abc"][WriterName="Sam"] Text[Style="Bold"]') &&
        FDX.parse(revisedNote).paragraphs[1].note === noted.paragraphs[1].note;
      checks.comparisonDetectsNoteOnlyChange = FDXExchange.compareFiles(shifted, revisedNote).events[0]?.changes.includes('ScriptNotes') &&
        FDXExchange.compareScreenplay(FDX.parse(shifted), noted).some(item => item.label === 'ScriptNotes' && !item.retained);
      delete noted.paragraphs[1].note;
      checks.documentNoteRemovalPersists = !read(FDX.serialize(noted)).querySelector('ScriptNote');
      const inlineNote = FDX.parse(xml.replace('<ScriptNote>', '<ScriptNote WriterName="Rob" RefId="stable">'));
      inlineNote.paragraphs[1].note = 'New text';
      checks.inlineNoteEditPreservesAttributes = read(FDX.serialize(inlineNote))
        .querySelector('ScriptNote[WriterName="Rob"][RefId="stable"] > Paragraph > Text')?.textContent === 'New text';
      const stacked = FDX.parse(noteXML.replace('</ScriptNotes>', '<ScriptNote Range="6,6"><Paragraph><Text>Second</Text></Paragraph></ScriptNote></ScriptNotes>'));
      stacked.paragraphs.unshift(FDModel.makeParagraph('Action', 'New'));
      const stackedOutput = FDX.serialize(stacked);
      checks.stackedRangesRemainSeparate = [...read(stackedOutput).querySelectorAll('ScriptNote')].map(n => n.getAttribute('Range')).join('|') === '14,19|10,10' &&
        FDX.parse(stackedOutput).paragraphs[2].note === 'Check prop.\nOn set.\nSecond';
      stacked.paragraphs[3].note = 'Last note';
      const joined = FDCoreWriting.deleteAdjacent(stacked, { id: stacked.paragraphs[3].id, offset: 0 }, -1).doc;
      const joinedOutput = FDX.serialize(joined);
      checks.joinKeepsStackedNoteTextsDistinct = read(joinedOutput).querySelectorAll('ScriptNote').length === 3 &&
        FDX.parse(joinedOutput).paragraphs[2].note === 'Check prop.\nOn set.\nSecond\nLast note';
      const changedRange = noteXML.replace('10,15', '10,14');
      checks.comparisonDetectsRangeOnlyChange = FDXExchange.compareFiles(noteXML, changedRange).metadataChanged.includes('Document ScriptNotes');
      const dualNote = FDX.parse(`<FinalDraft><Content>
        <Paragraph Type="Action"><DualDialogue>
          <Paragraph Type="Character"><Text>LEFT</Text></Paragraph><Paragraph Type="Dialogue"><Text>Go.</Text></Paragraph>
          <Paragraph Type="Character"><Text>RIGHT</Text></Paragraph><Paragraph Type="Dialogue"><Text>Wait!</Text></Paragraph>
        </DualDialogue></Paragraph>
        <Paragraph Type="Action"><Text>A</Text></Paragraph><Paragraph Type="Action"><Text>B</Text></Paragraph>
        </Content><ScriptNotes><ScriptNote Range="5,5"><Paragraph><Text>On B</Text></Paragraph></ScriptNote></ScriptNotes></FinalDraft>`);
      dualNote.paragraphs[1].html += ' A longer line.';
      checks.noteAfterDualIgnoresNestedText = dualNote.paragraphs[5].note === 'On B' &&
        read(FDX.serialize(dualNote)).querySelector('ScriptNote').getAttribute('Range') === '5,5';
      const omittedNote = FDX.parse(`<FinalDraft><Content>
        <Paragraph Type="Scene Heading"><Text>Omitted</Text><OmittedScene>
          <Paragraph Type="Action"><Text>Hidden action.</Text></Paragraph>
        </OmittedScene></Paragraph>
        <Paragraph Type="Action"><Text>End</Text></Paragraph>
        </Content><ScriptNotes><ScriptNote Range="12,12"><Paragraph><Text>Last note</Text></Paragraph></ScriptNote></ScriptNotes></FinalDraft>`);
      omittedNote.paragraphs.unshift(FDModel.makeParagraph('Action', 'Test'));
      const omittedOut = FDX.serialize(omittedNote);
      checks.noteAfterOmissionKeepsItsAnchor = omittedNote.paragraphs[2].note === 'Last note' &&
        read(omittedOut).querySelector('ScriptNote').getAttribute('Range') === '17,17' && FDX.parse(omittedOut).paragraphs[2].note === 'Last note';
      const invalidRange = FDX.parse(noteXML.replace('10,15', '200,205'));
      checks.unresolvedNoteStaysInSource = !invalidRange.paragraphs.some(p => p.note) &&
        !!read(FDX.serialize(invalidRange)).querySelector('ScriptNote[Range="200,205"]') &&
        FDX.compatibility(invalidRange).risks.some(item => item.code === 'unresolved-script-note');
      const externalDual = read(FDX.serialize(FDModel.sampleDocument()));
      const pair = externalDual.querySelector('Content > Paragraph > DualDialogue');
      pair.parentNode.replaceWith(...pair.querySelectorAll(':scope > Paragraph'));
      const unpaired = FDX.parse(serial(externalDual));
      checks.externalUnpairOverridesStaleExtras = unpaired.paragraphs.every(p => !p.dualGroup && p.dualSide == null) &&
        !read(FDX.serialize(unpaired)).querySelector('DualDialogue');
      const wrapped = read(xml);
      const wrapper = wrapped.querySelector('Paragraph[Type="DualDialogue"]');
      wrapper.setAttribute('Type', 'Action');
      wrapper.setAttribute('id', 'wrapper-id');
      const nativeDual = FDX.exchangeStructure(serial(wrapped));
      const nativeDoc = nativeDual.readDocument();
      checks.actionWrapperImportsBothDialogueColumns = nativeDoc.paragraphs.length === doc.paragraphs.length &&
        nativeDoc.paragraphs.slice(-4).every((paragraph, index) => paragraph.dualSide === Math.floor(index / 2)) &&
        nativeDual.paragraphs.every((node, index) => node.getAttribute('id') === nativeDoc.paragraphs[index].id);
      const speech = nativeDoc.paragraphs.find(paragraph => FDModel.paragraphText(paragraph) === 'Left dialogue.');
      if (speech) speech.html = 'Edited left dialogue.';
      const editedWrapper = read(FDX.serialize(nativeDoc)).querySelector('Paragraph[id="wrapper-id"][Type="Action"] > DualDialogue');
      checks.actionWrapperKeepsEditedDialogueAndMetadata = editedWrapper?.querySelector('FutureDualMetadata') != null &&
        editedWrapper.textContent.includes('Edited left dialogue.') && editedWrapper.textContent.includes('Right dialogue.');
      const scene = (heading, body, id = '') => `<Paragraph Type="Scene Heading"${id ? ` id="${id}"` : ''}><Text>${heading}</Text></Paragraph><Paragraph Type="Action"><Text>${body}</Text></Paragraph>`;
      const one = scene('INT. LAB - NIGHT', 'A blue signal.'), two = scene('EXT. ROAD - DAY', 'A busy road.');
      const whitespaceOnly = FDXExchange.compareFiles(screenplay(one, two), screenplay(one, two).replaceAll('><', '>\n<'));
      checks.compareIgnoresIdlessXmlFormatting = !whitespaceOnly.events.length && !whitespaceOnly.metadataChanged.length;
      const reorder = FDXExchange.compareFiles(screenplay(one, two), screenplay(two, one));
      checks.compareFindsIdlessSceneOrder = reorder.counts.changed === 2 && reorder.events.every(event => event.changes.includes('Order') && event.match === 'Exact scene content');
      const withIds = screenplay(scene('INT. LAB - NIGHT', 'A blue signal.', '100'), scene('EXT. ROAD - DAY', 'A busy road.', '200'));
      const rewritten = screenplay(scene('EXT. ROAD - DAY', 'A busy road.', '300'), scene('INT. LAB - NIGHT', 'A blue signal.', '400'));
      const idRewrite = FDXExchange.compareFiles(withIds, rewritten);
      checks.compareFindsMovedScenesAfterIdRewrite = idRewrite.events.length === 2 && idRewrite.events.every(event => event.kind === 'changed' && event.changes.includes('Order'));
      const reusedIds = screenplay(scene('EXT. ROAD - DAY', 'A busy road.', '100'), scene('INT. LAB - NIGHT', 'A blue signal.', '200'));
      const idReuse = FDXExchange.compareFiles(withIds, reusedIds);
      checks.comparePrefersExactScenesOverReusedIds = idReuse.events.length === 2 && idReuse.events.every(event =>
        event.match === 'Exact scene content' && JSON.stringify(event.changes) === '["Order"]');
      const renamed = screenplay(scene('INT. LAB - DAWN', 'A red signal.', '100'), scene('EXT. ROAD - DAY', 'A busy road.', '200'));
      const stableId = FDXExchange.compareFiles(withIds, renamed);
      checks.compareStillMatchesRewrittenScenesById = stableId.events.length === 1 && stableId.events[0].match === 'Paragraph ID' &&
        stableId.events[0].changes.includes('Screenplay text or element type');
      const replaced = FDXExchange.compareFiles(screenplay(one, two), screenplay(one, scene('INT. NEW - DAY', 'New scene.')));
      checks.compareDistinguishesSceneReplacement = replaced.counts.added === 1 && replaced.counts.removed === 1 && replaced.counts.changed === 0;
      const repeated = FDXExchange.compareFiles(screenplay(one, scene('INT. LAB - NIGHT', 'A radio.')),
        screenplay(scene('INT. LAB - NIGHT', 'A red signal.'), scene('INT. LAB - NIGHT', 'A speaker.')));
      checks.compareLeavesDuplicateHeadingsUncertain = repeated.counts.ambiguous === 1 && !repeated.counts.added && !repeated.counts.removed;
      const nativeChange = read(xml);
      nativeChange.querySelector('SceneProperties').setAttribute('Omit', 'Yes');
      nativeChange.documentElement.querySelector(':scope > Content > Paragraph > Text').setAttribute('Style', 'Bold');
      nativeChange.documentElement.querySelector(':scope > Content > Paragraph > Text').setAttribute('RevisionID', '13');
      nativeChange.querySelector('FutureVendorSection').remove();
      const comparison = FDXExchange.compareFiles(xml, serial(nativeChange));
      checks.compareClassifiesChangeTypes = ['Omitted','Formatting','Revision marks'].every(label => comparison.events[0]?.changes.includes(label)) && comparison.metadataChanged.includes('Unmodeled FDX data');
      checks.compareIsDeterministic = JSON.stringify(comparison) === JSON.stringify(FDXExchange.compareFiles(xml, serial(nativeChange)));
      const reSaved = read(xml);
      const lyric = reSaved.querySelector('Paragraph[Type="Lyrics"] > Text');
      lyric.removeAttribute('Style');
      lyric.removeAttribute('RevisionID');
      reSaved.querySelector('Revisions > Revision').setAttribute('Name', 'Renamed pass');
      const changedFields = FDXExchange.compareScreenplay(FDX.parse(xml), FDX.parse(serial(reSaved)))
        .filter(check => !check.retained).map(check => check.label);
      checks.vendorScreenplayComparisonFindsFormatAndRevisionsWithUnchangedText = JSON.stringify(changedFields) === JSON.stringify([
        'Paragraph and inline formatting', 'Paragraph revision marks', 'Revision sets',
      ]);
      const nativeRunDoc = FDX.parse(screenplay('<Paragraph Type="Action"><Text RevisionID="13">Marked.</Text><Text> Unmarked.</Text></Paragraph>'));
      nativeRunDoc.paragraphs[0].html = nativeRunDoc.paragraphs[0].html.replace('Unmarked.', 'Still unmarked.');
      const savedRuns = [...read(FDX.serialize(nativeRunDoc)).querySelectorAll('Content > Paragraph > Text')];
      checks.editingUnmarkedTextDoesNotExtendNativeRevision = savedRuns.length === 2 && savedRuns[0].getAttribute('RevisionID') === '13' &&
        !savedRuns[1].hasAttribute('RevisionID') && savedRuns[1].textContent === ' Still unmarked.';
      nativeRunDoc.paragraphs[0].revision = 14;
      const reassigned = read(FDX.serialize(nativeRunDoc)).querySelector('Content > Paragraph');
      checks.deliberateRevisionChangeAppliesToWholeParagraph = reassigned.getAttribute('RevisionID') === '14' &&
        [...reassigned.querySelectorAll('Text')].every(run => run.getAttribute('RevisionID') === '14');
      const inheritedDoc = FDX.parse(screenplay('<Paragraph Type="Action" RevisionID="13"><Text>Before.</Text></Paragraph>'));
      const mixedMarks = FDX.parse(screenplay('<Paragraph Type="Action" RevisionID="11"><Text>Inherited.</Text><Text RevisionID="13">Marked.</Text><Text RevisionID="0">Plain.</Text></Paragraph>'));
      const mixedSource = mixedMarks.sourceFDX.xml;
      const inheritedChange = mixedSource.replace('RevisionID="11"', 'RevisionID="12"');
      const extendedMark = mixedSource.replace(' RevisionID="11"', '').replace('<Text>Inherited.', '<Text RevisionID="13">Inherited.');
      const partiallyMarked = mixedSource.replace(' RevisionID="11"', '');
      const revisionCheck = (before, after) => FDXExchange.compareScreenplay(before, after)
        .find(check => check.label === 'Paragraph revision marks').retained;
      checks.detectInheritedRevisionChange = !revisionCheck(mixedMarks, FDX.parse(inheritedChange)) &&
        FDXExchange.compareFiles(mixedSource, inheritedChange).events[0]?.changes.includes('Revision marks');
      checks.detectExtensionOverUnmarkedRun = !revisionCheck(FDX.parse(partiallyMarked), FDX.parse(extendedMark)) &&
        FDXExchange.compareFiles(partiallyMarked, extendedMark).events[0]?.changes.includes('Revision marks');
      checks.equivalentExplicitMarks = revisionCheck(mixedMarks, FDX.parse(FDX.serializeReview(mixedMarks)));
      checks.reassignedMarksMatchWrittenOutput = revisionCheck(nativeRunDoc, FDX.parse(FDX.serialize(nativeRunDoc)));
      const reviewRuns = [...read(FDX.serializeReview(mixedMarks)).querySelectorAll('Content > Paragraph > Text')];
      checks.cleanCopyPreservesInheritedAndExplicitMarks = reviewRuns.map(run => run.getAttribute('RevisionID') ?? run.parentElement.getAttribute('RevisionID')).join(',') === '11,13,0';
      const cleanReassigned = read(FDX.serializeReview(nativeRunDoc)).querySelectorAll('Content > Paragraph > Text');
      checks.cleanCopyKeepsReassignedMarks = [...cleanReassigned].every(run => run.getAttribute('RevisionID') === '14');
      nativeRunDoc.paragraphs[0].revision = null;
      checks.clearedMarksMatchWrittenOutput = revisionCheck(nativeRunDoc, FDX.parse(FDX.serialize(nativeRunDoc)));
      checks.cleanCopyKeepsClearedMarks = !read(FDX.serializeReview(nativeRunDoc)).querySelector('Content > Paragraph > Text[RevisionID]');
      const issued = FDProduction.lock(FDModel.blankDocument());
      issued.paragraphs.push(FDModel.makeParagraph('Scene Heading', 'INT. INSERT - DAY', {scene:{omit:true}}));
      const issuedXml = FDX.serialize(issued);
      const wrongNumber = issuedXml.replace('Number="1A"', 'Number="97"');
      const externalIssue = FDX.parse(wrongNumber);
      checks.externalNumberOverridesIssuedFallback = FDModel.getScenes(externalIssue)[1].number === '97' &&
        read(FDX.serialize(externalIssue)).querySelectorAll('Content > Paragraph[Type="Scene Heading"]')[1].getAttribute('Number') === '97';
      externalIssue.paragraphs.at(-1).scene.number = '';
      checks.clearedExternalNumberRestoresIssuedLabel = FDModel.getScenes(FDX.parse(FDX.serialize(externalIssue)))[1].number === '1A';
      const credits = FDProduction.importText('Title:\n    The Long\n    Way Home\nAuthor:\n    Lee\n    Sam\n\n!A bus arrives.').doc;
      const withCredits = FDX.parse(FDX.serialize(credits));
      checks.fountainTitleAndAuthorWithoutTitlePage = withCredits.title === 'The Long\nWay Home' &&
        withCredits.author === 'Lee\nSam' && !withCredits.titlePage.enabled;
      checks.redactedCreditDoesNotReappear = !/The Long|Lee|Sam/.test(FDX.serializeReview(withCredits,true));
      const duplicates = FDModel.blankDocument();
      duplicates.paragraphs[0].scene.number = '2';
      duplicates.paragraphs.push(FDModel.makeParagraph('Scene Heading','INT. HALL - NIGHT'));
      checks.warningsIncludeDuplicateNumbers = FDX.compatibility(duplicates).risks.some(risk => risk.code === 'duplicate-scene-number');
      checks.outgoingIssuedLabelMismatch = FDXExchange.reviewOutput(issued, wrongNumber).checked
        .some(check => check.label === 'Scene numbers and omissions' && !check.retained);
      checks.detectNativeIssuedLabelChange = FDXExchange.compareFiles(issuedXml, wrongNumber).events[0]?.changes.includes('Scene number');
      const namedNumber = screenplay('<Paragraph Type="Scene Heading" Number="12"><SceneProperties Number="12"/><Text>INT. ROOM</Text></Paragraph>');
      const changedOverride = namedNumber.replace('SceneProperties Number="12"', 'SceneProperties Number="14"');
      checks.detectChangedNumberOverride = FDXExchange.compareFiles(namedNumber, changedOverride).events[0]?.changes.includes('Scene number');
      const conflict = FDModel.blankDocument();
      conflict.paragraphs[0].scene.number = '12';
      const disagreement = FDX.serialize(FDProduction.lock(conflict)).replace('Number="12"', 'Number="97"');
      const disputed = FDX.parse(disagreement);
      disputed.paragraphs[0].html = 'INT. UPDATED ROOM - DAY';
      const conflictingReview = FDXExchange.reviewOutput(disputed);
      const numbers = xml => {
        const node = read(xml).querySelector('Content > Paragraph[Type="Scene Heading"]');
        return [node.getAttribute('Number'), node.querySelector('SceneProperties').getAttribute('Number')].join(',');
      };
      checks.preserveConflictingNativeNumbers = numbers(conflictingReview.contents) === '97,12';
      checks.reportConflictingNativeNumbers = conflictingReview.issues.some(issue => issue.code === 'conflicting-scene-number') &&
        FDXExchange.compareFiles(disagreement, conflictingReview.contents).beforeIssues.some(issue => issue.code === 'conflicting-scene-number');
      disputed.paragraphs[0].scene.number = '45B';
      const resolved = FDXExchange.reviewOutput(disputed);
      checks.resolveConflictingNativeNumbers = numbers(resolved.contents) === '45B,45B' &&
        !resolved.issues.some(issue => issue.code === 'conflicting-scene-number');
      checks.reviewPreservesIssuedInsertAndOmission = [true,false].every(redact => {
        const insert = FDModel.getScenes(FDX.parse(FDX.serializeReview(issued, redact)))[1];
        return insert.number === '1A' && insert.omit;
      });
      inheritedDoc.paragraphs[0].html = 'After.';
      const inherited = read(FDX.serialize(inheritedDoc)).querySelector('Content > Paragraph');
      checks.editingInheritingTextKeepsTheNativeParagraphRevision = inherited.getAttribute('RevisionID') === '13' &&
        !inherited.querySelector('Text').hasAttribute('RevisionID');
      const samePass = FDX.parse(screenplay('<Paragraph Type="Action" RevisionID="11"><Text RevisionID="13">Marked.</Text><Text RevisionID="0"> Unmarked.</Text></Paragraph>'));
      samePass.revision.current = 13;
      samePass.paragraphs[0].html = samePass.paragraphs[0].html.replace('Unmarked.', 'Edited.');
      FDModel.markRevision(samePass, samePass.paragraphs[0]);
      const samePassOutput = read(FDX.serialize(samePass)).querySelector('Content > Paragraph');
      checks.deliberateMarkInSameRevisionPassAppliesToWholeParagraph = samePassOutput.getAttribute('RevisionID') === '13' &&
        [...samePassOutput.querySelectorAll('Text')].every(run => run.getAttribute('RevisionID') === '13');
      const numericFormat = screenplay('<Paragraph Type="Action" Spacing="1.0"><Text Size="12.00">Same formatting.</Text></Paragraph>');
      const reformattedNumbers = numericFormat.replace('Spacing="1.0"', 'Spacing="1"').replace('Size="12.00"', 'Size="12"');
      checks.vendorScreenplayComparisonNormalizesNumericFormatting = FDXExchange.compareScreenplay(FDX.parse(numericFormat), FDX.parse(reformattedNumbers))
        .every(check => check.retained);
      const many = FDXExchange.compareFiles(withIds, screenplay(...Array.from({length:105}, (_,i) => scene('EXT. SECRET ' + i, '&lt;script&gt;alert(1)&lt;/script&gt;', String(i+300)))));
      const summary = FDXReports.comparison(many, false);
      checks.allEventsRedacted = summary.events.length === 107 && !/SECRET|alert|LAB/.test(JSON.stringify(summary));
      const html = FDXReports.render(FDXReports.comparison(many, true), 'html');
      checks.safeStandaloneReport = html.includes('EXT. SECRET 104') && html.includes('&lt;script&gt;') && !html.includes('<script>');
      return { checks, compatibility: FDX.compatibility(doc), output };
    }, fixture);
    assert.deepEqual(Object.entries(result.checks).filter(([, ok]) => !ok), []);
    assert.equal(result.compatibility.mode, 'preserve-source');
    assert.equal(result.compatibility.vendorVerified, false);
    if (await page.locator('#startCenter').evaluate(el => el.open)) await page.locator('#startContinue').click();
    await page.locator('[data-ribbon-tab="file"]').click();
    const currentDraft = () => page.locator('.para').allTextContents();
    const live = await currentDraft();
    await page.locator('.ribbon-tab-panel:not([hidden]) [data-ribbon-command="file-compatibility"]').click();
    await page.evaluate(() => {
      window.feedbackCopies = [];
      window.feedbackLinks = [];
      navigator.clipboard.writeText = async text => { window.feedbackCopies.push(text); };
      window.open = url => { window.feedbackLinks.push(url); };
    });
    const feedback = page.locator('summary').filter({ hasText: 'FDX handoff feedback' });
    const preview = page.getByLabel('Handoff preview');
    const download = async name => {
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name, exact:true }).click();
      const file = await pending;
      return fs.readFile(await file.path(), 'utf8');
    };
    const reportDownload = async format => {
      await page.getByLabel('Report format').selectOption(format);
      return download('Export report');
    };
    const report = JSON.parse(await reportDownload('json'));
    assert.equal(report.kind, 'fdx-review');
    assert.ok(report.checks.length >= 6);
    assert.equal(report.contents, undefined);
    assert.match(await download('Export archive'), /<AzkriptData/);
    assert.doesNotMatch(await download('Export redacted FDX'), /<TitlePage|<AzkriptData/);
    assert.deepEqual(await currentDraft(), live);
    await feedback.click({ timeout: 3000 });
    await page.getByRole('button', { name: 'Copy handoff feedback' }).click();
    assert.deepEqual(await page.evaluate(() => window.feedbackCopies), []);
    await page.getByLabel('Which file').selectOption({ label: 'Real draft from another editor' });
    await page.getByLabel('What did you do').selectOption({ label: 'Checked the file more closely' });
    assert.match(await preview.inputValue(), /Check: Compatibility review/);
    await page.getByRole('button', { name: 'Compare FDX files', exact: true }).click();
    await page.getByLabel('Earlier FDX').setInputFiles({ name: 'earlier.fdx', mimeType: 'application/xml', buffer: Buffer.from(fixture) });
    await page.getByLabel('Later FDX').setInputFiles({ name: 'later.fdx', mimeType: 'application/xml', buffer: Buffer.from('<FinalDraft>') });
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#fdxCompareStatus').textContent.includes('Invalid FDX XML'));
    await page.getByLabel('Later FDX').setInputFiles({ name: 'later.fdx', mimeType: 'application/xml', buffer: Buffer.from(fixture.replace('INT. LAB - NIGHT', 'INT. LAB - DAWN')) });
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#fdxCompareStatus').textContent.includes('1 changed'));
    assert.deepEqual(await currentDraft(), live, 'comparison does not replace or edit the active screenplay');
    assert.match(await page.locator('#fdxCompareResults').innerText(), /INT\. LAB - DAWN/);
    const comparison = JSON.parse(await reportDownload('json'));
    assert.equal(comparison.counts.changed, 1);
    assert.doesNotMatch(JSON.stringify(comparison), /LAB|earlier\.fdx|later\.fdx|native note/);
    await page.getByLabel('Include scene headings').check();
    assert.match(await reportDownload('txt'), /INT\. LAB - DAWN/);
    assert.match(await reportDownload('html'), /INT\. LAB - NIGHT/);
    await feedback.click();
    await page.getByLabel('Which file').selectOption({ label: 'Real draft from another editor' });
    await page.getByLabel('What did you do').selectOption({ label: 'Sent it unchanged' });
    await page.getByLabel('How accurate').selectOption({ label: 'False alarm' });
    await page.getByLabel('How long').selectOption({ label: 'Under a minute' });
    await page.getByLabel('What did the check miss').selectOption({ label: 'Formatting' });
    await page.getByLabel('Used this check before').selectOption({ label: 'Yes, on another editor’s FDX' });
    const expected = [
      `Azkript ${require('../../package.json').version} (browser) · FDX handoff`,
      'Check: Compare FDX files', 'File: Real draft from another editor', 'Action: Sent it unchanged',
      'Findings: False alarm', 'Time to understand: Under a minute', 'Missed: Formatting',
      'Repeat use: Yes, on another editor’s FDX',
    ].join('\n');
    assert.equal(await preview.inputValue(), expected);
    await page.getByRole('button', { name: 'Copy handoff feedback' }).click();
    assert.deepEqual(await page.evaluate(() => [window.feedbackCopies, window.feedbackLinks]), [[expected], []]);
    await page.getByRole('button', { name: 'Open issue tracker' }).click();
    assert.deepEqual(await page.evaluate(() => window.feedbackLinks), ['https://github.com/darrenprx/azkript/issues/new/choose']);
    await page.getByLabel('Later FDX').setInputFiles([]);
    assert.equal(await page.getByLabel('Report format').count(), 0);
    assert.equal(await preview.count(), 0);
    assert.deepEqual(await currentDraft(), live);
    console.log('PASS: handoff feedback copies only the preview and resets on file change');
    console.log('PASS: read-only two-file comparison through Compatibility Review');
    await page.keyboard.press('Escape');
    await page.locator('[data-ribbon-tab="tools"]').click();
    const tool = name => page.locator(`.ribbon-tab-panel:not([hidden]) [data-ribbon-command="tools-${name}"]`).click();
    await tool('script-compare');
    assert.equal(await page.getByLabel('Earlier FDX').count(), 1);
    assert.equal(await page.getByLabel('Later FDX').count(), 1);
    await page.keyboard.press('Escape');
    await page.locator('#appDialog').waitFor({state:'hidden'});
    await page.keyboard.press('Control+k');
    await page.locator('#commandInput').fill('Script Compare');
    assert.equal(await page.locator('#commandList .command-item').count(), 1);
    await page.keyboard.press('Enter');
    await page.getByLabel('Earlier FDX').waitFor();
    await page.keyboard.press('Escape');
    await tool('collaboration');
    await page.locator('[data-collab="compare"]').click();
    assert.equal(await page.getByLabel('Later FDX').count(), 1);
    await page.keyboard.press('Escape');
    await tool('collaboration');
    await page.locator('[data-collab="export"]').click();
    assert.equal(await page.getByRole('button', {name:'Export redacted FDX'}).count(), 1);
    assert.equal(await page.getByRole('button', {name:'Export a copy'}).count(), 1);
    assert.deepEqual(await currentDraft(), live);
    console.log('PASS: Tools compares selected files and offers sharing presets before exporting');
    const templateFolder = process.env.FDX_TEMPLATE_DIR || 'C:/Program Files (x86)/Final Draft 13/Templates';
    const templates = await walk(templateFolder).catch(error => {
      if (error.code === 'ENOENT' && !process.env.FDX_TEMPLATE_DIR) return [];
      throw error;
    });
    if (process.env.FDX_TEMPLATE_DIR) assert.ok(templates.length, 'FDX_TEMPLATE_DIR must contain FDX or FDXT files');
    const corpus = [];
    for (const file of templates) {
      const xml = await fs.readFile(file, 'utf8');
      const checks = await page.evaluate(xml => {
        const read = text => new DOMParser().parseFromString(text, 'application/xml');
        const serial = node => new XMLSerializer().serializeToString(node);
        const source = read(xml), doc = FDX.parse(xml), output = read(FDX.serialize(doc, { template: true }));
        const sections = [...source.documentElement.children].filter(e => !['AzkriptData', 'StudioData', 'DocumentRef'].includes(e.nodeName));
        return { allSections: sections.every(section => {
            const target = [...output.documentElement.children].find(e => e.nodeName === section.nodeName && e.getAttribute('Type') === section.getAttribute('Type'));
            return target && serial(target) === serial(section);
          }),
          customTypes: [...source.querySelectorAll('Content > Paragraph, Content > Paragraph > DualDialogue > Paragraph')]
            .filter(p => p.getAttribute('Type') && !p.querySelector(':scope > DualDialogue'))
            .every(p => doc.paragraphs.some(model => model.type === p.getAttribute('Type'))),
          identity: doc.documentId === FDX.parse(new XMLSerializer().serializeToString(output)).documentId };
      }, xml);
      assert.equal(checks.allSections, true, `${path.basename(file)}: unedited native sections changed`);
      assert.equal(checks.customTypes, true, `${path.basename(file)}: custom body type lost`);
      assert.equal(checks.identity, true, `${path.basename(file)}: document identity changed`);
      corpus.push({ file: path.relative(templateFolder, file), ...checks });
    }
    const outputFolder = path.join(root, 'reports/practical-interchange');
    await fs.mkdir(outputFolder, { recursive: true });
    await fs.writeFile(path.join(outputFolder, 'fixture-export.fdx'), result.output);
    await fs.writeFile(path.join(outputFolder, 'verification.json'), JSON.stringify({
      generatedAt: new Date().toISOString(), syntheticChecks: result.checks, corpus, vendorRuntimeVerified: false,
    }, null, 2));
    console.log(`PASS: ${Object.keys(result.checks).length} synthetic interchange checks`);
    console.log(corpus.length ? `PASS: ${corpus.length} untouched template round-trips` : 'SKIP: no local vendor template corpus');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
