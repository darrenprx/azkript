from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from dataclasses import replace
from html.parser import HTMLParser
from pathlib import Path

from fdformat.fdx import FDXDocument

SYNTHETIC = """<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<FinalDraft DocumentType="Script" Template="No" Version="6">
  <Content>
    <Paragraph Type="Scene Heading" id="scene-1">
      <SceneProperties Length="1/8" Page="1" Title=""/>
      <Text>INT. ROOM - DAY</Text>
    </Paragraph>
    <Paragraph Type="Action" id="action-1">
      <Text>She opens the </Text>
      <Text Style="Italic">only</Text>
      <Text> door.</Text>
    </Paragraph>
    <Paragraph Type="DualDialogue" id="dual-1">
      <DualDialogue>
        <Paragraph Type="Character"><Text>ALICE</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Left side.</Text></Paragraph>
        <Paragraph Type="Character"><Text>BOB</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Right side.</Text></Paragraph>
      </DualDialogue>
    </Paragraph>
  </Content>
  <PageLayout BottomMargin="72" HeaderMargin="36" FooterMargin="36"
              TopMargin="72" UsesSmartQuotes="Yes">
    <PageSize Height="11.00" Width="8.50"/>
  </PageLayout>
  <ElementSettings Type="Action">
    <FontSpec Font="Courier Final Draft" Size="12" Style=""/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" LeftIndent="1.50"
                    RightIndent="7.50" SpaceBefore="12" Spacing="1"
                    StartsNewPage="No" Type="Action"/>
    <Behavior ReturnKey="Action"/>
    <Outline Level="1"/>
  </ElementSettings>
  <ElementSettings Type="Scene Heading">
    <FontSpec Font="Courier Final Draft" Size="12" Style="AllCaps"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" LeftIndent="1.50"
                    RightIndent="7.50" SpaceBefore="24" Spacing="1"
                    StartsNewPage="No" Type="Scene Heading"/>
    <Behavior ReturnKey="Action"/>
    <Outline Level="2"/>
  </ElementSettings>
</FinalDraft>
"""


class FDXDocumentTests(unittest.TestCase):
    def setUp(self) -> None:
        self.document = FDXDocument.from_bytes(SYNTHETIC.encode("utf-8"))

    def test_cli_reports_invalid_xml_and_protects_the_source_from_html_export(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "draft.fdx"
            source.write_text(SYNTHETIC, encoding="utf-8")
            command = [sys.executable, "-m", "fdformat"]
            export = subprocess.run(command + ["html", str(source), "-o", str(source)], capture_output=True, text=True)
            self.assertEqual(export.returncode, 2)
            self.assertIn("separate from the screenplay", export.stderr)
            self.assertEqual(source.read_text(encoding="utf-8"), SYNTHETIC)
            source.write_text("<FinalDraft>", encoding="utf-8")
            invalid = subprocess.run(command + ["validate", str(source)], capture_output=True, text=True)
            self.assertEqual(invalid.returncode, 2)
            self.assertTrue(invalid.stderr.startswith("error:"), invalid.stderr)

    def test_core_model(self) -> None:
        self.assertEqual(self.document.version, "6")
        self.assertEqual(self.document.document_type, "Script")
        self.assertEqual(len(self.document.paragraphs), 3)
        self.assertEqual(self.document.scene_count, 1)
        self.assertEqual(self.document.word_count, 14)
        self.assertEqual(self.document.paragraphs[1].text, "She opens the only door.")
        self.assertEqual(len(self.document.paragraphs[1].inlines), 3)
        self.assertEqual(self.document.paragraphs[1].inlines[1].font.style, "Italic")

    def test_scene_settings(self) -> None:
        scene = self.document.paragraphs[0]
        self.assertIsNotNone(scene.scene)
        assert scene.scene is not None
        self.assertEqual(scene.scene.page, 1)
        settings = self.document.settings_for(scene)
        self.assertIsNotNone(settings)
        assert settings is not None
        self.assertEqual(settings.paragraph.space_before, 24)
        self.assertTrue(settings.font.style)

    def test_script_notes_are_inspectable_but_do_not_count_as_screenplay(self) -> None:
        document = FDXDocument.from_bytes(b"""
        <FinalDraft Version="6"><Content>
          <Paragraph Type="Action"><Text>Door closes.</Text>
            <ScriptNote><Paragraph Type="Scene Heading"><Text>Private cue</Text></Paragraph></ScriptNote>
            <ScriptNotes><ScriptNote><Paragraph><Text>Private edit</Text></Paragraph></ScriptNote></ScriptNotes>
          </Paragraph>
        </Content>
        <ScriptNotes><ScriptNote Range="0,4" DateModified="123"><Paragraph><Text>Private range</Text></Paragraph></ScriptNote></ScriptNotes>
        </FinalDraft>""")
        report = document.to_dict()
        self.assertEqual(report["statistics"]["script_notes"], 3)
        self.assertEqual(report["statistics"]["all_paragraphs"], 4)
        self.assertEqual([n["paragraphs"][0]["text"] for n in report["paragraphs"][0]["notes"]],
                         ["Private cue", "Private edit"])
        self.assertEqual(report["notes"][0]["range"], "0,4")
        self.assertEqual(report["notes"][0]["date_modified"], "123")
        self.assertEqual(document.word_count, 2)
        self.assertEqual(document.scene_count, 0)
        self.assertNotIn("Private", document.render_text())
        self.assertNotIn("Private", document.render_html())
        self.assertNotIn("missing-paragraph-type", {issue.code for issue in document.validate()})

    def test_validate_requires_one_screenplay_content_section(self) -> None:
        for body, code in [("", "missing-content"), ("<Content/><Content/>", "duplicate-content")]:
            with self.subTest(body=body):
                document = FDXDocument.from_bytes(f'<FinalDraft Version="6">{body}</FinalDraft>'.encode())
                self.assertIn(("error", code), [(i.severity, i.code) for i in document.validate()])

    def test_dual_dialogue(self) -> None:
        dual = self.document.paragraphs[2]
        self.assertEqual(len(dual.dual_dialogue), 4)
        text = self.document.render_text(width=80)
        self.assertIn("ALICE", text)
        self.assertIn("BOB", text)
        self.assertIn("Left side.", text)
        self.assertIn("Right side.", text)

    def test_render_html(self) -> None:
        rendered = self.document.render_html(title="Test")
        self.assertIn("width: 8.5in", rendered)
        self.assertIn("margin-left:1.500in", rendered)
        self.assertIn("Test", rendered)
        self.assertIn("Left side.", rendered)

    def test_layout_keeps_zero_margins_and_ignores_nonfinite_dimensions(self) -> None:
        source = SYNTHETIC.replace('TopMargin="72"', 'TopMargin="0"')
        source = source.replace('HeaderMargin="36"', 'HeaderMargin="0"')
        source = source.replace('Width="8.50"', 'Width="NaN"').replace('Height="11.00"', 'Height="Infinity"')
        layout = FDXDocument.from_bytes(source.encode("utf-8")).page_layout
        self.assertEqual((layout.top_margin, layout.header_margin), (0, 0))
        self.assertEqual((layout.width, layout.height), (8.5, 11.0))

    def test_render_html_keeps_both_text_decorations(self) -> None:
        source = SYNTHETIC.replace('Style="Italic"', 'Style="Underline+Strikethrough"')
        rendered = FDXDocument.from_bytes(source.encode("utf-8")).render_html()
        self.assertIn("text-decoration: underline line-through", rendered)

    def test_validation_and_duplicate_ids(self) -> None:
        codes = [issue.code for issue in self.document.validate()]
        self.assertGreaterEqual(codes.count("unregistered-paragraph-type"), 2)
        broken = SYNTHETIC.replace('id="action-1"', 'id="scene-1"')
        issues = FDXDocument.from_bytes(broken.encode("utf-8")).validate()
        self.assertIn("duplicate-paragraph-id", {issue.code for issue in issues})

    def test_html_preview_escapes_font_attributes(self) -> None:
        run = self.document.paragraphs[1].inlines[0]
        run.font = replace(run.font, font='Courier" onmouseover="bad()"><img src=x onerror=bad()>')
        settings = self.document.element_settings["Action"]
        self.document.element_settings["Action"] = replace(
            settings, paragraph=replace(settings.paragraph, alignment='left;background-image:url(https://example.invalid)'),
        )

        class Tags(HTMLParser):
            def __init__(self) -> None:
                super().__init__()
                self.tags: list[tuple[str, list[tuple[str, str | None]]]] = []

            def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
                self.tags.append((tag, attrs))

        parsed = Tags()
        parsed.feed(self.document.render_html())
        self.assertNotIn("img", [tag for tag, _ in parsed.tags])
        self.assertFalse(any(name.startswith("on") for _, attrs in parsed.tags for name, _ in attrs))
        self.assertNotIn("background-image", self.document.render_html())

    def test_write_round_trip(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "out.fdx"
            self.document.write(path)
            again = FDXDocument.from_path(path)
        self.assertEqual(again.word_count, self.document.word_count)
        self.assertEqual(again.scene_count, 1)
        self.assertEqual(len(again.paragraphs[2].dual_dialogue), 4)


class InstalledTemplateTests(unittest.TestCase):
    TEMPLATE_ROOT = Path(r"C:\Program Files (x86)\Final Draft 13\Templates")

    @unittest.skipUnless(TEMPLATE_ROOT.is_dir(), "Final Draft templates are not installed")
    def test_all_installed_templates_parse(self) -> None:
        templates = sorted(self.TEMPLATE_ROOT.rglob("*.fdxt"))
        self.assertGreaterEqual(len(templates), 50)
        for path in templates:
            with self.subTest(path=path.name):
                document = FDXDocument.from_path(path)
                self.assertEqual(document.version, "6")
                self.assertIsNotNone(document.page_layout)


if __name__ == "__main__":
    unittest.main()
