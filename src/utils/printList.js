// Print a simple checklist table (shelf audits, files with an officer).
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const CSS = `
  @page { size: A4; margin: 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 10.5pt; margin: 0; }
  h1 { font-size: 14pt; margin: 0 0 2px; }
  .sub { color: #555; margin-bottom: 10px; }
  h2 { font-size: 11.5pt; margin: 14px 0 4px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #999; padding: 3px 6px; text-align: left; vertical-align: top; }
  th { background: #eee; }
  td.tick { width: 34px; }
`

/**
 * sections = [{ heading, columns: [..], rows: [[..], ..] }]. A "✓" column is
 * added for ticking files off by hand.
 */
export function printList(title, subtitle, sections) {
  const win = window.open('', '_blank', 'width=900,height=1000')
  if (!win) { alert('Please allow pop-ups for this site to print.'); return }
  const body = sections.map((s) => `
    ${s.heading ? `<h2>${esc(s.heading)}</h2>` : ''}
    ${s.rows.length ? `<table><thead><tr><th>✓</th>${s.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${s.rows.map((r) => `<tr><td class="tick"></td>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : '<div class="sub">No files recorded here.</div>'}
  `).join('')
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><h1>${esc(title)}</h1><div class="sub">${esc(subtitle)}</div>${body}</body></html>`)
  win.document.close()
  win.onload = () => setTimeout(() => win.print(), 200)
}
