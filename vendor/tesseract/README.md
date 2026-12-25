# Text recognition for "Read from screenshot"

Used only by `js/shots.js`, and loaded only when someone taps
**Read from screenshot** in Heroes. Kept here so the admin page doesn't
depend on another server on match day.

- `tesseract.min.js`, `worker.min.js`: [tesseract.js](https://github.com/naptha/tesseract.js)
  7.0.0 (`dist/`), Apache-2.0 (`LICENSE.md`).
- `core/`: tesseract.js-core 7.0.0, Apache-2.0: the three LSTM builds. The
  browser picks one: relaxed SIMD, SIMD, or plain.
- `lang/eng.traineddata.gz`: `@tesseract.js-data/eng` 1.0.0, `4.0.0_best_int`
  (Tesseract's English model, Apache-2.0; the package is MIT).

To update: `npm i tesseract.js @tesseract.js-data/eng`, copy the same files,
and test the reader with a real leaderboard screenshot.
