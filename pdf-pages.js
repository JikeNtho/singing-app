// Turns a PDF of sheet music into one image per page, so the rest of the
// app only ever deals with images.
//
// Worth having because most scores online are downloaded as PDFs, and a PDF
// is a BETTER source than a photograph, not a worse one: the page is drawn
// from vectors at whatever resolution is asked for, so there is no camera
// shake, no shadow, no page curl and no JPEG mush on the small marks that
// decide a pitch. Rendering at the same long edge a photo is reduced to
// gives the model a cleaner image than any phone can take.
//
// pdf.js is large, so it is fetched only when a PDF is actually opened, and
// pinned - a renderer that changes under the app would be a silent source of
// wrong pages.

const PdfPages = (() => {
  const VERSION = '6.5.438';
  const LIB_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${VERSION}/build/pdf.min.mjs`;
  const WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${VERSION}/build/pdf.worker.min.mjs`;

  let libPromise = null;

  function isPdf(file) {
    if (!file) return false;
    return file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  }

  async function library() {
    if (libPromise) return libPromise;
    libPromise = (async () => {
      const lib = await import(LIB_URL);
      // The worker runs the parsing off the main thread. Without this the
      // library either fails outright or blocks the page while it renders.
      lib.GlobalWorkerOptions.workerSrc = WORKER_URL;
      return lib;
    })().catch((err) => {
      libPromise = null;
      const wrapped = new Error('pdf-load-failed');
      wrapped.cause = err;
      throw wrapped;
    });
    return libPromise;
  }

  async function open(file) {
    const lib = await library();
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      return await lib.getDocument({ data: bytes }).promise;
    } catch (err) {
      // A password-protected file is the one failure worth naming: nothing
      // the app does will ever open it.
      const name = String((err && err.name) || '');
      throw new Error(name === 'PasswordException' ? 'pdf-password' : 'pdf-unreadable');
    }
  }

  async function pageCount(file) {
    const doc = await open(file);
    const count = doc.numPages;
    await doc.destroy();
    return count;
  }

  // Renders chosen pages (1-based; all of them by default) to JPEG files,
  // each scaled so its long edge matches `maxEdge` - the same budget a
  // photograph is reduced to, since beyond it the API downscales anyway.
  async function toImages(file, { maxEdge = 2576, pages = null, onProgress } = {}) {
    const doc = await open(file);
    try {
      const wanted = (pages && pages.length ? pages : null)
        || Array.from({ length: doc.numPages }, (unused, i) => i + 1);
      const out = [];

      for (let i = 0; i < wanted.length; i++) {
        const number = wanted[i];
        if (number < 1 || number > doc.numPages) continue;
        if (onProgress) onProgress({ done: i, total: wanted.length, page: number });

        const page = await doc.getPage(number);
        const unscaled = page.getViewport({ scale: 1 });
        const scale = maxEdge / Math.max(unscaled.width, unscaled.height);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const context = canvas.getContext('2d');
        // A PDF page is transparent where nothing is drawn, and transparency
        // flattens to black in a JPEG - which would hand the model a black
        // page with invisible notes.
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: context, viewport }).promise;
        page.cleanup();

        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
        const base = (file.name || 'score').replace(/\.pdf$/i, '');
        out.push(new File([blob], `${base}-p${number}.jpg`, { type: 'image/jpeg' }));
      }

      if (onProgress) onProgress({ done: wanted.length, total: wanted.length, page: null });
      return out;
    } finally {
      await doc.destroy();
    }
  }

  // Expands a mixed selection of images and PDFs into images only, keeping
  // the order the user chose.
  async function expand(files, options = {}) {
    const out = [];
    for (const file of files) {
      if (isPdf(file)) out.push(...await toImages(file, options));
      else out.push(file);
    }
    return out;
  }

  return { isPdf, pageCount, toImages, expand, LIB_URL, VERSION };
})();

if (typeof module !== 'undefined') module.exports = PdfPages;
