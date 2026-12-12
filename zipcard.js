// The .zip card: how to bring a Letterboxd export, as three steps, each with what the person will
// see: the export page's address, the label of Letterboxd's button and the file it downloads.
// The home page shows it beside the username card; on a results page, Add more data (left of
// Share) shows the same card in front of the page. It has no DOM code, so it also runs in Node.
// The button's label is Letterboxd's own, which its site shows in English only.
export const EXPORT_URL = 'https://letterboxd.com/data/export/';
const EXPORT_URL_SHOWN = 'letterboxd.com/data/export';
const EXPORT_BUTTON = 'Export Data';
// The downloaded file: a sheet with a zipper, beside its name, with no box around it.
const DOC_ICON = '<svg class="docic" viewBox="0 0 26 32" aria-hidden="true"><path class="sheet" d="M5 1.5h11.5l6.5 6.5v20.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-25a2 2 0 0 1 2-2z"/><path class="fold" d="M16.5 1.5V6a2 2 0 0 0 2 2H23"/><path class="teeth" d="M11 4h2.2M12.8 6.4H15M11 8.8h2.2M12.8 11.2H15M11 13.6h2.2"/><rect class="pull" x="10.8" y="16" width="4.4" height="6" rx="1.2"/></svg>';
const EXT_ICON = '<svg class="ext" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5h5v5M9.5 2.5 3 9"/></svg>';
// Shown over the .zip card while a file is dragged over the page: a tray with an arrow into it.
const TRAY_ICON = '<svg class="tray" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 6v18M13 17l7 7 7-7"/><path d="M6 24v7a3 3 0 0 0 3 3h22a3 3 0 0 0 3-3v-7"/></svg>';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The three steps, with the file field in the third, then what shows over them while a file is
// dragged over the page. `fileId` names the field (the home page's "file"); `error` shows under
// its button, and `status` says what is being done with a file chosen there while `busy` holds
// the field.
export function zipSteps(T, { fileId = '', error = '', status = '', busy = false } = {}) {
  return `<ol class="shows">
    <li><span class="n">1</span><span>${esc(T.stepOpen)} <a class="inl" href="${EXPORT_URL}" target="_blank" rel="noopener">${esc(EXPORT_URL_SHOWN)}${EXT_ICON}</a></span></li>
    <li><span class="n">2</span><span>${esc(T.stepClick)} <b class="key">${esc(EXPORT_BUTTON)}</b>${esc(T.stepDownloads)}</span>
      <span class="fdoc">${DOC_ICON}<span>${esc(T.exportFile)}</span></span></li>
    <li><span class="n">3</span><span>${esc(T.stepDrop)}</span>
      <label class="btn${busy ? ' busy' : ''}">${esc(T.choose)}<input type="file" accept=".zip,application/zip"${fileId ? ` id="${fileId}"` : ''}${error ? ' aria-describedby="err-zip"' : ''}${busy ? ' disabled' : ''}></label>${error ? `<p class="err" id="err-zip" role="alert">${esc(error)}</p>` : ''}${status ? `<p class="sub zip-status" role="status">${esc(status)}</p>` : ''}</li>
  </ol>
  <div class="dropto" aria-hidden="true">${TRAY_ICON}<span>${esc(T.dropHere)}</span></div>`;
}
