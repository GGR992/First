# Third-party files

These files are copied here unchanged so the app needs no build step and no outside server (and keeps working offline).
They are only loaded when you add a receipt in the **Shop** tab. Licences are next to the files.

| Folder / file | What it is | Version | Licence |
|---|---|---|---|
| `tesseract/tesseract.esm.min.js`, `tesseract/worker.min.js` | [Tesseract.js](https://github.com/naptha/tesseract.js): reads text from pictures, in the browser | 7.0.0 | Apache-2.0 |
| `tesseract/core/*.wasm.js` | [Tesseract.js core](https://github.com/naptha/tesseract.js-core) (the OCR engine compiled to WebAssembly). Three builds; the browser picks the fastest one it supports | 7.0.0 | Apache-2.0 |
| `tesseract/lang/ron.traineddata.gz` | Romanian language data (`tessdata_best` model, integer version) from [tesseract-ocr/tessdata_best](https://github.com/tesseract-ocr/tessdata_best), packaged by `@tesseract.js-data/ron` 1.0.0 | 4.0.0_best_int | Apache-2.0 (the model; the npm wrapper is MIT) |
| `pdfjs/pdf.min.mjs`, `pdfjs/pdf.worker.min.mjs` | [PDF.js](https://github.com/mozilla/pdf.js) (legacy build): reads the text of PDF receipts and draws scanned PDFs | 6.5.438 | Apache-2.0 |

To update one, download the new version from npm (`tesseract.js`, `tesseract.js-core`, `@tesseract.js-data/ron`, `pdfjs-dist`), replace the files, run the
Shop tab on a few receipts, and bump `VENDOR` in `app/sw.js` (so phones fetch the new files once).
