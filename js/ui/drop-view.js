// Files dropped on the page: a route, a backup or recordings.
import { $, toast } from './shared.js';
import { openTab } from './tabs-view.js';

const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
const mark = (on) => document.body.classList.toggle('dropping', on);

/** The field that takes such files. They are handled as if they had been chosen there. */
async function fieldFor(names) {
  const all = (pattern) => names.every((n) => pattern.test(n));
  if (names.length === 1 && all(/\.json$/i)) return $('backup-file');
  // A GPX can be a route or a recording: it is a recording while that tab is open, and so are several at once.
  const recordings = !$('tab-recorded').hidden || names.length > 1 || all(/\.(fit|tcx)$/i);
  if (!all(recordings ? /\.(fit|gpx|tcx)$/i : /\.gpx$/i)) return null;
  if (!recordings) return $('file');
  await openTab('recorded');
  return $('rec-files');
}

document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); // or the browser would leave the app to show the file
  mark(true);
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) mark(false); });
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  mark(false);
  // The browser takes the files back as soon as this function waits, so copy them first.
  const kept = new DataTransfer();
  for (const f of e.dataTransfer.files) kept.items.add(f);
  if (!kept.files.length) return; // a folder, or something dragged from a page
  const field = await fieldFor([...kept.files].map((f) => f.name));
  if (!field) { toast('Drop a GPX route, a backup, or recordings as FIT, GPX or TCX.'); return; }
  field.files = kept.files;
  field.dispatchEvent(new Event('change', { bubbles: true }));
});
