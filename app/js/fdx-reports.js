/* Keep exported fields explicit. Source XML, filenames, document IDs and
 * feedback never belong in a report. Finding messages can contain source data. */
window.FDXReports = (() => {
  'use strict';
  const findings = (items, details) => items.map(({code, severity, message}) =>
    ({code, severity, ...(details ? {message} : {})}));

  function review(output, risks, details) {
    return {
      kind: 'fdx-review', version: 1, details,
      hasAzkriptData: output.hasAzkriptData,
      checks: output.checked.map(({label, retained}) => ({label, retained})),
      findings: findings([...output.opaque, ...output.issues, ...risks], details),
    };
  }

  function comparison(result, details) {
    return {
      kind: 'fdx-comparison', version: 1, details,
      counts: result.counts, metadataChanged: result.metadataChanged,
      beforeIssues: findings(result.beforeIssues, details),
      afterIssues: findings(result.afterIssues, details),
      events: result.events.map(({kind, match, changes, label, beforeText, afterText}) =>
        ({kind, match, changes, ...(details ? {label, beforeText, afterText} : {})})),
    };
  }

  function sections(report) {
    const list = items => items.map(item => [item.code, item.message].filter(Boolean).join(' · '));
    if (report.kind === 'fdx-review') return [
      ['Reopened in Azkript', report.checks.map(item => item.label + ' · ' + (item.retained ? 'Retained' : 'Different'))],
      ['App data', [report.hasAzkriptData ? 'AzkriptData present. This copy may contain private notes and media.' : 'No AzkriptData detected.']],
      ['Findings', list(report.findings)],
    ];
    const labels = { changed:'Changed', added:'Added', removed:'Removed', ambiguous:'Uncertain match' };
    return [
      ['Scene changes', Object.entries(report.counts).map(([kind, n]) => labels[kind] + ' · ' + n)],
      ['Document fields changed', report.metadataChanged],
      ['Earlier file findings', list(report.beforeIssues)],
      ['Later file findings', list(report.afterIssues)],
      ['Scene findings', report.events.map(event => [
        [labels[event.kind], event.label, event.match && 'Matched by ' + event.match, event.changes?.join(', ')].filter(Boolean).join(' · '),
        event.kind === 'ambiguous' && 'Repeated heading. Scene identity is uncertain.',
        event.beforeText !== undefined && 'Earlier excerpt\n' + (event.beforeText || 'No paragraphs here.'),
        event.afterText !== undefined && 'Later excerpt\n' + (event.afterText || 'No paragraphs here.'),
      ].filter(Boolean).join('\n'))],
    ];
  }

  function render(report, format) {
    if (format === 'json') return JSON.stringify(report, null, 2);
    const title = report.kind === 'fdx-review' ? 'FDX compatibility review' : 'FDX comparison';
    const note = report.details ? 'Detailed report. Check for private content before sharing.' :
      'Summary only. Scene headings, excerpts and source-specific messages are excluded.';
    const groups = sections(report).map(([heading, rows]) => [heading, rows.length ? rows : ['None']]);
    if (format === 'txt') return [title, note, ...groups.map(([heading, rows]) => [heading, ...rows].join('\n'))].join('\n\n');
    const escape = FDModel.escapeHtml;
    return '<!doctype html><html lang="en"><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' + title + '</title>' +
      '<style>body{max-width:48rem;margin:3rem auto;padding:0 1.25rem;color:#182737;font:1rem/1.5 system-ui}' +
      'h2{font-size:1.2rem;margin:2rem 0 .5rem;color:#14577a}ul{padding:0;list-style:none}' +
      'li{white-space:pre-wrap;overflow-wrap:anywhere;padding:.55rem 0;border-top:1px solid #ccd5dc;break-inside:avoid}</style>' +
      '<main><h1>' + title + '</h1><p>' + note + '</p>' +
      groups.map(([heading, rows]) => '<h2>' + heading + '</h2><ul>' +
        rows.map(text => '<li>' + escape(text) + '</li>').join('') + '</ul>').join('') + '</main></html>';
  }
  return { review, comparison, render };
})();
