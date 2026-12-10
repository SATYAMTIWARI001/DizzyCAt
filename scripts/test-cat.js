/**
 * PixelPaw — Cat-Only Diagnostic Launch (`npm run test:cat`)
 * Sets PIXELPAW_TEST_CAT=1 and boots main/main.js so ONLY the cat overlay window
 * opens with DevTools detached, showing WebGL initialization and frame lifecycle logs.
 */

process.env.PIXELPAW_TEST_CAT = '1';
if (!process.argv.includes('--test-cat')) {
  process.argv.push('--test-cat');
}

require('../main/main.js');
