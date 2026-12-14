// Runs in the extension's isolated world and hands the extension URL to the page-world script (psfx.js).
document.documentElement.dataset.psfxBase = chrome.runtime.getURL("");
