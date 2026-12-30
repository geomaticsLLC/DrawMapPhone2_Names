// app.js - DrawMap Names in the browser: draws the Shape file layers named in DrawMap_Names.cfg
// (LAYER1 on top), each with its own symbol, with the same tools as DrawMapPC_Names, the simplified
// Windows DrawMap for first names.  Made from the earlier DrawMapWeb_Names.
//
// The map is a simple equirectangular view: longitude is scaled by cos(middle latitude) so one
// degree east and one degree north have about the same length on screen.  Zoom 1 shows the whole
// search box; each Zoom In doubles the scale.  The view center (centerLon, centerLat) is drawn at
// the center of the map.  All map drawing is in device pixels (CSS pixels x devicePixelRatio).
// The map image is drawn by a Web Worker (worker.js), OVERSCAN of the map size larger on every
// side, so dragging shows real map at the edges; the old image is shown moved/scaled meanwhile.

import { parseConfig, CONFIG_FILE_NAME, cssColor, inScaleRange } from './config.js?v=28';
import { pickFolder, folderFromFileList, storedFolder, canPickFolder, readText, findShapeFile, sampleFolder } from './sources.js?v=28';
import { geodeticDistance } from './geo.js?v=28';
import { screenCanvas, pagePdf } from './savepdf.js?v=28';

const MARGIN_MM = 6;
const MAX_ZOOM = 2 ** 20;
const MIN_ZOOM = 2 ** -10;
const HIGHLIGHT_MS = 2000;
const OVERSCAN = 0.5;
const SCALEBAR_MAX_MM = 40;
const NORTH_ARROW_MM = 13;
const FEET_PER_MILE = 5280;
const ID_PROMPT = 'Tap near a symbol, or inside a polygon, to see its record (Tools > ID again to stop)';
const DOUBLE_TAP_MS = 350;          // Two taps this close in time (and DOUBLE_TAP_MM in place) zoom in.
const DOUBLE_TAP_MM = 8;
const HELP_TEXT =
  'Move the map: drag it with one finger.\n' +
  'Zoom: spread two fingers to zoom in, pinch them to zoom out; double-tap to zoom in; or use + and −.\n' +
  'Tools > ID: choose it, then tap a state to see its record.  Close keeps ID on; Cancel, or Tools > ID again, stops it.  Tools is blue while ID is on.\n' +
  'Full: shows the whole map again.  ◀ Prev and Next ▶: go back to the last map view, and forward again.\n' +
  '\n' +
  'Names ▾ shows the list of the first names tools, over the left side of the map; tap Names again to hide it.  Only one tool can be checked: checking another ends the one before.  Tap the checked tool to go back to its window; when its window is on the screen, the tap unchecks it and ends it.\n' +
  'Name: type a first name (spellings joined with + are added together), choose Girls or Boys, the years and what to shade by, and tap Show.  ' +
  'The states are shaded light to dark, with the key and the trend chart under the map.  The chart follows the state at the middle of the map until you tap a state: ' +
  'then it holds the states you tap, up to six, and a tap on one of them takes it off.  Another name starts the chart anew.  A tap also shows the state\'s figures.  ' +
  'Put a finger on the chart to see a year\'s figures.  Name clears the name from the map and opens its window for another one.  Clear empties the chart, Save CSV downloads its figures, and Cancel closes it.  To end First Name, uncheck its tool in the Names list.\n' +
  'Origin (beside the name under the map): where the name comes from and its history, from Wikipedia or Wiktionary.  Only the name is sent to them, and only when you tap Origin.  Rare names are often not there.\n' +
  'Least popular and Most popular: every name with its number of babies, the fewest or the most first, for a state (at first the one at the middle of the map) or All.  ' +
  'Name and Count sort the list; tap again to reverse it.  Go to jumps to the first name that starts with the letters you type.  ' +
  'Tap a name for its map and trend chart; List goes back to the list.\n' +
  'Compare names: two girls\' or two boys\' names in one chart.\n' +
  'Boys & Girls: for a name given to both, such as Riley or Jordan.  Each state is orange where more girls and blue where more boys got the name in the years you choose, darker from 90%.  ' +
  'The chart shows the girls and the boys of each year, for all the states together until you tap a state; tap it again to go back to All.  Put a finger on the chart for a year\'s figures and its share of girls.  ' +
  'When fewer than 5 girls, or fewer than 5 boys, got the name in a state in a year, they are not in the file and count as none, so the share is less exact for a rare name.\n' +
  'Rising / Falling: the names that rose or fell the most from the first year to the last, with their babies in the two years.  ' +
  'Change is in babies per 10,000 of that sex.\n' +
  'Birth year: when the people with a name were born, and so about how old they are.  The pale band is the middle half of them; people who have died count too.\n' +
  'Starts / Ends with: the names that start or end with the letters you type, or both.  Show puts them all on the map, added together.  You can type Mar* or *lyn in Name, Compare names and Birth year too.\n' +
  'New / Vanished: the names that are in the file for the first time, or the last time, in the years you choose.  They may only have been too rare for it before or since.\n' +
  'Top name by state: each state\'s first name, on the map.  Move the slider to change the year, or choose from the list, which has the top name of each year for a state or All; tap a state for its first five names; zoom in to see more names.\n' +
  'The years are the same everywhere.  A name given to fewer than 5 babies in a state in a year is not in the Social Security file: "fewer than 5" is not 0.\n\n' +
  'Tools ▾:\n' +
  '  Favorites: the names you like.  Tap the star ☆ beside a name in a list, or beside the name under the map, to put it there; tap it again to take it out.  ' +
  'In Favorites, tap a name to show it on the map, or check two girls\' or two boys\' names and tap Compare.  You can also type a name and tap Add.  They are kept in this browser on this phone and are not sent anywhere.\n' +
  '  Save screen as PDF: saves the whole screen as it is now, the map with the boxes open on it (such as the trend chart or a list), as a one-page PDF file in your downloads.  Hide the Names list first if you do not want it on the page.\n' +
  '  How to use DrawMap Phone Names: this page.\n\n' +
  'MapTips: with no tool on, tap a state for a small box with its people and people per square mile.  It goes at the next touch.\n' +
  'Rotate (under the north arrow): drag one finger on the map to turn it, or type the degrees.  Tap the north arrow for north up.\n' +
  'The map view is kept in this browser on this phone.';

const $ = (id) => document.getElementById(id);
// The release number: the ?v=N this file was loaded with (tools/set-version.ps1 raises it); only for loading new files.  The end of the help shows PUBLISHED.
const APP_VERSION = new URL(import.meta.url).searchParams.get('v') || '?';
// When this release was published, YYYYMMDD:HH (written by tools/set-version.ps1): the version people see.
const PUBLISHED = '20261230:06';
const canvas = $('map');
const ctx = canvas.getContext('2d');
const ui = {
  full: $('btnFull'), zoomIn: $('btnZoomIn'), zoomOut: $('btnZoomOut'),
  prev: $('btnPrev'), next: $('btnNext'),
  id: $('btnId'), zoomLabel: $('zoomLabel'),
  tools: $('btnTools'), toolsMenu: $('toolsMenu'), savePdf: $('btnSavePdf'),
  prompt: $('prompt'), start: $('startPanel'),
  firstName: $('btnName'), least: $('btnLeast'), most: $('btnMost'), moves: $('btnMoves'), top: $('btnTop'), names: $('btnNames'), namesMenu: $('namesMenu'), compare: $('btnCompare'), birth: $('btnBirth'), part: $('btnPart'), news: $('btnNews'), both: $('btnBoth'), favorites: $('btnFavorites'),
  status: $('statusText'), progress: $('progress'), coords: $('coordText'),
  rotate: $('btnRotate'), rotateDeg: $('rotateDeg'), rotateBox: $('rotateBox'),
};

// ---- Worker requests ----
const worker = new Worker(new URL('./worker.js?v=28', import.meta.url), { type: 'module' });
const pending = new Map();
let nextId = 1;
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'progress') { ui.progress.value = m.percent; return; }
  if (m.type === 'loaded') { settle('load', m, true); return; }
  if (m.type === 'layerLoaded') { laterLayerLoaded(m); return; }
  if (m.type === 'loadError') { settle('load', m, false); return; }
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  if (m.type.endsWith('Error')) p.reject(new Error(m.message));
  else p.resolve(m);
};
worker.onerror = (e) => console.error('Worker error', e.message);
function settle(key, m, ok) {
  const p = pending.get(key);
  if (!p) return;
  pending.delete(key);
  if (ok) p.resolve(m); else p.reject(new Error(m.message));
}
function request(type, payload, key) {
  const id = key || nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...payload, type, id });
  });
}

// ---- State ----
let cfg = null;             // Parsed configuration (with the files found for each layer).
let data = null;            // {searchBox, layers: [{isLine, featureCount, ...}], elapsedMs} once loaded.
let background = [255, 255, 255];
let zoomFactor = 1;
let centerLon = 0, centerLat = 0;
// <Prev / Next>: every view shown (zoom, window, wheel, pan, drag, Full Extent, Find) is kept;
// <Prev steps back through them and Next> forward again.  A new view after <Prev drops the
// views ahead of it, as a browser's Back/Forward do.
const MAX_VIEWS = 100;
let viewHistory = [], viewIndex = -1, navigating = false;
let cosLat = 1, mapScale = 0, offsetX = 0, offsetY = 0;     // screenX = offsetX + (lon - box.minX) * cosLat * mapScale
let dpr = 1, W = 0, H = 0;                                // Device pixel ratio and map size (device pixels).
// Rotate: the map is turned this many degrees clockwise about the middle of the map (0 = north up).
// Everything on the map is drawn north up (the "map frame") and then turned; taps are turned back.
let rotation = 0;
let rotateMode = false;                // Rotate is on: a drag on the map turns it.
let rotating = null;                  // A rotate drag: {a0 (pointer angle at the start), r0 (rotation then)}.
let northArrowBox = null;             // The north arrow's box on the screen: a click puts north back up.

let mapImage = null, mapImageView = null;                 // ImageBitmap and the view it was drawn for.
let renderBusy = false, renderingView = null, failedView = null;

let idMode = false, idBusy = false;
let shapesVersion = 0;                                    // Raised when a layer read after the map was shown arrives.
let labelsVersion = 0;                                    // Raised when a layer's label texts arrive.
let nameVersion = 0;                                      // Raised when First Name shades the states again (or stops).
let loadStatus = '';                                      // Status bar text after loading.
// Last view: the map area on the screen is kept in this browser for each data folder (saved a
// moment after each change, and when the page is closed or hidden) and shown again at the next
// visit, if it overlaps the map frame.  Full Extent shows the whole frame.
let lastViewKey = '';
let lastViewSaved = '', lastViewTimer = 0;
/** A phone: too small for a list beside the map. */
function smallScreen() { return Math.min(innerWidth, innerHeight) < 600; }
let arrowTap = false;                 // The finger went down on the north arrow.

let highlight = null, highlightTimer = 0;
let dragging = false, dragStart = { x: 0, y: 0 }, dragOffset = { x: 0, y: 0 }, dragMoved = false, lastDragMoved = false;
let wheelDelta = 0;
const touches = new Map();          // Fingers (pointers) on the map: pointerId -> position.
let pinch = null;                   // Two fingers down: {d0, z0, ll0} (start distance, zoom, Lat/Lon under the midpoint).
let pinchEnded = false;             // Ignore the last finger after a pinch until all fingers are up.
let lastTap = null;                 // {t, x, y} of the last tap, for double-tap.
let nameTapTimer = 0;               // First Name: a tap on a state waits for this, in case it is a double-tap.
let dragSlop = 3;                   // Device pixels a pointer may move before a tap becomes a drag.

// ======================================================================================
// Opening a folder and loading the layers
async function openFolder(folder) {
  let entries;
  try {
    entries = await folder.entries();
  } catch (err) {
    showMessage('DrawMap', 'The folder cannot be read: ' + err.message);
    return;
  }
  // The configuration file: any .cfg file, or a .txt file whose name starts with "DrawMap" (some
  // browsers do not show .cfg files to web pages).  DrawMap_Names.cfg/.txt come first.
  const cfgs = entries.filter((e) => e.kind === 'file' && (/\.cfg$/i.test(e.name) || /^drawmap.*\.txt$/i.test(e.name)))
    .map((e) => e.name);
  const stem = CONFIG_FILE_NAME.replace(/\.cfg$/i, '').toLowerCase();
  let name = cfgs.find((n) => n.toLowerCase() === stem + '.cfg') || cfgs.find((n) => n.toLowerCase() === stem + '.txt');
  if (!name && cfgs.length === 1) name = cfgs[0];
  if (!name && cfgs.length > 1) name = await chooseConfig(cfgs);
  if (!name) {
    if (cfgs.length === 0) {
      // Say what the browser listed (counts and file types only), to tell a browser that hides
      // files apart from a wrong folder.
      const files = entries.filter((e) => e.kind === 'file');
      const types = new Map();
      for (const f of files) {
        const dot = f.name.lastIndexOf('.');
        const ext = dot > 0 ? f.name.substring(dot).toLowerCase() : '(none)';
        types.set(ext, (types.get(ext) || 0) + 1);
      }
      const typeList = [...types].sort((a, b) => a[0].localeCompare(b[0])).map(([e, n]) => `${e} ${n}`).join(', ');
      showMessage('DrawMap - configuration',
        `${CONFIG_FILE_NAME} was not found in the folder "${folder.name}".\n\n` +
        'Put the configuration file in the folder that holds the Shape files (or in a folder above them) and open that folder.  ' +
        'If it is there, rename it DrawMap_Names.txt: some browsers do not show .cfg files to web pages.\n\n' +
        `The browser listed ${files.length} files and ${entries.length - files.length} folders there` +
        (typeList ? ` (file types: ${typeList})` : '') + `; read with: ${folder.mode || 'unknown'}; ` +
        `browser: ${browserName()}.`);
    }
    return;
  }

  setStatus(`Reading ${name}...`);
  const c = parseConfig(await readText(await folder.file(name)));
  const cache = new Map();
  for (const lc of c.layers) {
    const fileName = lc.shapePath.split(/[\\/]/).pop();
    lc.displayName = `${lc.name} (${fileName})`;
    if (!/\.shp$/i.test(lc.shapePath)) continue;
    const found = await findShapeFile(folder, lc.shapePath, cache);
    if (!found) {
      c.errors.push(`${lc.name} file not found: ${lc.shapePath} (looked for ${fileName} in the folder "${folder.name}" and its subfolders).`);
    } else {
      lc.files = found;
    }
  }
  // LAYERn_NAMES_FILE (First Name): found by name, like the layers.
  for (const lc of c.layers) {
    if (!lc.namesFile) continue;
    const s = await findShapeFile(folder, lc.namesFile, cache);
    if (!s) c.errors.push(`${lc.name}_NAMES_FILE was not found: ${lc.namesFile} (looked for ${lc.namesFile.split(/[\\/]/).pop()} in the folder "${folder.name}" and its subfolders).`);
    else lc.namesDesc = { ...s.shp, pack: s.namesz };        // pack: its compact copy, read instead when it is there.
  }
  if (c.errors.length > 0) {
    setStatus('Configuration problems - see message.');
    showMessage('DrawMap - configuration', `Problems in ${folder.name}/${name}:\n` + c.errors.map((s) => '  - ' + s).join('\n'));
    return;
  }
  document.title = 'DrawMap Phone Names';
  lastViewKey = 'drawmap.lastview:' + folder.name;
  await loadLayers(c);
}

async function loadLayers(c) {
  resetMap();
  cfg = c;
  background = c.background;
  ui.start.hidden = true;
  setStatus('Loading...');
  ui.progress.value = 0;
  ui.progress.hidden = false;
  invalidate();
  let res;
  try {
    res = await request('load', {
      searchBox: c.useWholeFiles ? null : c.searchBox,
      layers: c.layers.map((lc, k) => ({
        later: isLaterLayer(c, k),          // Read when the map first shows it: see askLaterLayers.
        name: lc.name, displayName: lc.displayName, files: lc.files,
        symbolType: lc.symbolType, symbolTypeGiven: lc.symbolTypeGiven, fill: lc.fill,
        colorField: lc.colorField, colorRanges: lc.colorRanges, colorByValue: lc.colorByValue, indexEvery: lc.indexEvery, colorFieldKey: lc.colorFieldKey, highlight: lc.highlight,
      })),
    }, 'load');
  } catch (err) {
    ui.progress.hidden = true;
    setStatus('Error - see message.');
    showMessage('DrawMap', err.message);
    return;
  }
  ui.progress.hidden = true;
  // data.searchBox (used for the view from here on) is the map frame: the extent plus 10%.
  data = { ...res, extent: res.searchBox, searchBox: res.frameBox };
  data.layers.forEach((l, k) => { l.pending = isLaterLayer(c, k); });
  showLoadStatus();
  hideMapTip();
  mapTipError = false;
  setupNames();                     // First Name (LAYERn_NAMES_FILE).
  showFullExtent();
  restoreLastView();
  loadLabels();
}

/** Ask for the next layer not read yet that the map now shows (zoomed in far enough): the smallest first and one at a time, so
 *  the map keeps answering, and none while the names file is being read: someone is waiting for that. */
function askLaterLayers() {
  if (nameReading || data.layers.some((l) => l.pending && l.asked)) return;
  const size = (k) => { const f = cfg.layers[k].files.shpz || cfg.layers[k].files.shp; return f.file ? f.file.size : f.size; };
  const next = data.layers.map((_, k) => k).filter((k) => data.layers[k].pending && isLayerInScale(k)).sort((a, b) => size(a) - size(b))[0];
  if (next === undefined) return;
  data.layers[next].asked = true;
  worker.postMessage({ type: 'readLater', layerIndex: next });
  const other = ui.status.textContent, shown = other === loadStatus;
  showLoadStatus();
  if (!shown && !(cfg.layers[next].maxScale > 0)) setStatus(other);     // Do not replace another message (but say so when zooming in reads a layer).
}

/** Layers read after the map is on the screen, so it comes up sooner: those drawn only when zoomed in (LAYERn_MAX_SCALE) and, when there is a
 *  names file, all but the states it shades: the names buttons need no more. */
function isLaterLayer(c, k) {
  const lc = c.layers[k], states = c.layers.find((x) => x.namesFile && x.namesDesc);
  if (c.useWholeFiles || lc.labelFields.length || lc.namesFile) return false;
  return lc.maxScale > 0 || (!!states && lc.shapePath.toLowerCase() !== states.shapePath.toLowerCase());
}

/** The layers' counts in the status bar. */
function showLoadStatus() {
  const box = data.extent;
  const counts = data.layers.map((l, k) =>
    `${cfg.layers[k].name}: ${l.failed ? 'not read' : l.pending ? (l.asked ? 'loading...' : 'not read yet') : `${l.featureCount.toLocaleString()} ${l.isLine ? 'lines' : 'points'}`}`).join(';  ');
  loadStatus = `${counts}   Lat ${box.minY.toFixed(6)} to ${box.maxY.toFixed(6)}, Lon ${box.minX.toFixed(6)} to ${box.maxX.toFixed(6)}  ` +
    `(${(data.elapsedMs / 1000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s)` +
    (cfg.useWholeFiles ? '  - whole Shape files' : '');
  setStatus(loadStatus);
}

/** A layer read after the map was shown has arrived (or could not be read). */
function laterLayerLoaded(m) {
  if (!data) return;
  const shown = ui.status.textContent === loadStatus;     // Do not replace another message.
  if (m.message) {
    Object.assign(data.layers[m.layerIndex], { pending: false, failed: true });
    showMessage('DrawMap', m.message);
  } else {
    data.layers[m.layerIndex] = m.layer;
    shapesVersion++;
    invalidate();
  }
  const other = ui.status.textContent;
  showLoadStatus();
  if (!shown) setStatus(other);
  askLaterLayers();                     // The next one.
}

function resetMap() {
  resetNames();
  closeToolsMenu();
  closeToolWin();
  setIdMode(false);
  setRotateMode(false);
  rotation = 0;
  data = null;
  highlight = null;
  if (mapImage) mapImage.close();
  mapImage = null;
  mapImageView = null;
  failedView = null;
  viewHistory = [];
  viewIndex = -1;
  setZoom(1);
}

function browserName() {
  const ua = navigator.userAgent;
  const m = ua.match(/Edg\/[\d.]+/) || ua.match(/Firefox\/[\d.]+/) || ua.match(/Chrome\/[\d.]+/) || ua.match(/Version\/[\d.]+.*Safari/);
  return m ? m[0].replace('Edg/', 'Edge/') : 'unknown';
}

function chooseConfig(names) {
  const dlg = $('cfgDlg'), sel = $('cfgSelect');
  sel.innerHTML = '';
  for (const n of names) sel.add(new Option(n, n));
  sel.selectedIndex = 0;
  return new Promise((resolve) => {
    dlg.onclose = () => resolve(dlg.returnValue === 'ok' ? sel.value : null);
    sel.ondblclick = () => dlg.close('ok');
    dlg.returnValue = '';
    dlg.showModal();
  });
}

// ======================================================================================
// View
function showFullExtent() {
  if (!data) return;
  const box = data.searchBox;
  centerLon = (box.minX + box.maxX) / 2;
  centerLat = (box.minY + box.maxY) / 2;
  setZoom(1);
}

/** Add the current view to the <Prev/Next> list (unless it is the view already there). */
function recordView() {
  if (!data || navigating) return;
  const cur = viewHistory[viewIndex];
  if (cur && cur.zoom === zoomFactor && cur.lon === centerLon && cur.lat === centerLat) return;
  viewHistory.splice(viewIndex + 1);
  viewHistory.push({ zoom: zoomFactor, lon: centerLon, lat: centerLat });
  if (viewHistory.length > MAX_VIEWS) viewHistory.shift();
  viewIndex = viewHistory.length - 1;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  ui.prev.disabled = !(data && viewIndex > 0);
  ui.next.disabled = !(data && viewIndex < viewHistory.length - 1);
}

/** <Prev (step -1) or Next> (step +1). */
function stepView(step) {
  const i = viewIndex + step;
  if (!data || i < 0 || i >= viewHistory.length) return;
  viewIndex = i;
  const v = viewHistory[i];
  centerLon = v.lon;
  centerLat = v.lat;
  navigating = true;
  setZoom(v.zoom);
  navigating = false;
}

function setZoom(z) {
  zoomFactor = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  const loaded = !!data;
  ui.zoomIn.disabled = !(loaded && zoomFactor < MAX_ZOOM);
  ui.zoomOut.disabled = !(loaded && zoomFactor > MIN_ZOOM);
  for (const b of [ui.full, ui.id, ui.savePdf]) b.disabled = !loaded;
  for (const b of [ui.firstName, ui.least, ui.most, ui.moves, ui.top, ui.names, ui.compare, ui.birth, ui.part, ui.news, ui.both, ui.favorites]) b.disabled = !loaded || nameLayer < 0;   // They need LAYERn_NAMES_FILE.
  recordView();
  updateHistoryButtons();
  if (loaded) computeTransform(W, H);
  ui.zoomLabel.textContent = loaded ? zoomText() : '';
  invalidate();
}

/** The scale box text, for example 1" = 50 ft, or 1" = 2.5 mi above 5,280 ft: the ground distance to one inch of screen,
 *  measured like LABEL_SCALE, MIN_SCALE and MAX_SCALE. Needs mapScale for the current view. */
function zoomText() {
  const fpi = currentFeetPerInch();
  if (!isFinite(fpi)) return '';
  if (fpi > 5280) return `1" = ${(fpi / 5280).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi`;
  return `1" = ${scaleFeetText(fpi)} ft`;
}

/** Feet rounded for the zoom box: 3 significant digits from 100 ft up, whole feet from 10, one decimal below. */
function scaleFeetText(feet) {
  if (feet >= 100) {
    const p = 10 ** (Math.floor(Math.log10(feet)) - 2);
    return (Math.round(feet / p) * p).toLocaleString('en-US');
  }
  return feet >= 10 ? String(Math.round(feet)) : feet.toFixed(1);
}

function marginPx() { return MARGIN_MM * 96 * dpr / 25.4; }

function computeTransform(width, height) {
  const box = data.searchBox;
  cosLat = Math.cos((box.minY + box.maxY) / 2 * Math.PI / 180);
  if (cosLat < 0.01) cosLat = 0.01;
  const m = marginPx();
  const w = Math.max(1, width - 2 * m), h = Math.max(1, height - 2 * m);
  mapScale = Math.min(w / ((box.maxX - box.minX) * cosLat), h / (box.maxY - box.minY)) * zoomFactor;
  offsetX = width / 2 - (centerLon - box.minX) * cosLat * mapScale;
  offsetY = height / 2 - (box.maxY - centerLat) * mapScale;
}

/** The current transform as a view, extended by margin pixels on every side and moved by shift. */
function currentView(margin, shift) {
  const box = data.searchBox;
  const kx = cosLat * mapScale;
  return {
    kx, ky: mapScale,
    ox: offsetX - box.minX * kx + margin + shift.x,
    oy: offsetY + box.maxY * mapScale + margin + shift.y,
    width: W + 2 * margin, height: H + 2 * margin, dpr, labels: labelsVersion, shapes: shapesVersion, names: nameVersion,
    rot: rotation,                       // Street labels are kept upright on the turned map.
  };
}

function sameView(a, b) {
  return a && b && a.ox === b.ox && a.oy === b.oy && a.kx === b.kx && a.ky === b.ky &&
    a.width === b.width && a.height === b.height && a.dpr === b.dpr && a.labels === b.labels && a.shapes === b.shapes && a.names === b.names && a.rot === b.rot;
}

function targetView() {
  computeTransform(W, H);
  return currentView(Math.round(Math.max(W, H) * OVERSCAN), { x: 0, y: 0 });
}

function toScreen(lon, lat) {
  const box = data.searchBox;
  return { x: offsetX + (lon - box.minX) * cosLat * mapScale, y: offsetY + (box.maxY - lat) * mapScale };
}

function screenToLatLon(p) {
  const box = data.searchBox;
  return { lon: box.minX + (p.x - offsetX) / (cosLat * mapScale), lat: box.maxY - (p.y - offsetY) / mapScale };
}

/** Symbol size (or line width for LINE layers) in device pixels. */
function dotPixels(k) {
  const lc = cfg.layers[k];
  const isLine = data ? data.layers[k].isLine : lc.symbolType === 'LINE';
  return Math.max(isLine ? 1 : 2, lc.symbolSizeMm * 96 * dpr / 25.4);
}

/** Width in pixels of a LAYERn_HIGHLIGHT band (HIGHLIGHT_SIZE_MM; 0 = no highlight). */
function highlightPixels(lc) {
  return lc.highlight && lc.highlight.length ? Math.max(2, lc.highlightSizeMm * 96 * dpr / 25.4) : 0;
}

function symbolsForWorker() {
  // rank: the layer's place in LAYER_ORDER_BOTTOM_TO_TOP (0 is drawn first, at the bottom).
  return cfg.layers.map((lc, k) => ({ featFill: (namesOn || topOn || bothOn) && k === nameLayer ? nameFill : null, rank: cfg.drawOrder.indexOf(k), sizePx: dotPixels(k), hlPx: highlightPixels(lc), hlOpacity: lc.highlightOpacity, classPx: lc.colorRanges.map((g) => (g.sizeMm > 0 ? Math.max(1, g.sizeMm * 96 * dpr / 25.4) : 0)), color: lc.color, fill: lc.fill, fillOpacity: lc.fillOpacity, hidden: !isLayerInScale(k),
    label: lc.labelFields.length ? { scale: lc.labelScale, dpi: 96 * dpr, onLine: !!lc.labelOnLine, indexOnly: !!lc.labelIndexOnly } : null }));
}

/** Labels (LAYERn_LABEL_FIELDS): the worker reads each layer's texts once; the map is then redrawn. */
async function loadLabels() {
  const loadedData = data;
  for (let k = 0; k < cfg.layers.length; k++) {
    const lc = cfg.layers[k];
    if (!lc.labelFields.length || !data.layers[k].isLine) continue;
    try {
      await request('labelBuild', { layerIndex: k, fields: lc.labelFields });
    } catch (err) {
      if (data === loadedData) showMessage('Labels', err.message);
      continue;
    }
    if (data !== loadedData) return;               // Another folder was opened meanwhile.
    labelsVersion++;
    invalidate();
  }
}

// ======================================================================================
// Painting
let paintQueued = false;
function invalidate() {
  if (!paintQueued) {
    paintQueued = true;
    requestAnimationFrame(paint);
  }
}

function fitCanvas() {
  const r = canvas.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (w !== canvas.width || h !== canvas.height) {
    canvas.width = w;
    canvas.height = h;
  }
  W = w;
  H = h;
}

function paint() {
  paintQueued = false;
  fitCanvas();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = cssColor(background);
  ctx.fillRect(0, 0, W, H);
  if (!data || W < 2 || H < 2) return;

  // Start a new background drawing if the view has changed (not while dragging: the overscan
  // margin is shown meanwhile, and the map is redrawn when the button is released).
  const target = targetView();
  askLaterLayers();
  const zt = zoomText();             // The scale also changes when the window is resized.
  if (ui.zoomLabel.textContent !== zt) ui.zoomLabel.textContent = zt;
  if (!dragging && !pinch && !rotating && (!mapImage || !sameView(mapImageView, target)) && !(renderBusy && sameView(renderingView, target)) &&
      !sameView(failedView, target)) {
    startRender(target);
  }
  ctx.save();
  turnContext();              // The map and everything on it turn with Rotate; the scale bar and north arrow do not.
  if (mapImage) drawMapImage();
  if (highlight) drawHighlight();
  drawNameStates();           // First Name: the states in the trend chart.
  ctx.restore();
  drawTopLabels();            // Top name by state: each state's name, upright.
  if (!dragging) scheduleSaveLastView();
  if (nameChartFollows && !pinch) followMapCenter();   // First Name: the trend chart shows the state at the center.
  const R = furnitureRect();
  drawScaleBar(scaleBarRect(R));
  drawNorthArrow(R);
  drawMapTip();               // MapTips: on top of everything, upright.
}

/** Where the scale bar and north arrow go: in the corners of the map area, not of the map frame, which is small on a phone. */
function furnitureRect() {
  if (rotation) {             // The turned frame is not a rectangle on the screen; below the prompt, so it does not hide the north arrow.
    const top = ui.prompt.hidden ? 0 : Math.min(H / 2, (ui.prompt.offsetTop + ui.prompt.offsetHeight + 4) * dpr);
    return { left: 0, top, right: W, bottom: H };
  }
  return { left: 0, top: 0, right: W, bottom: H };
}

/** R made narrower so the scale bar stays left of the zoom box when they are at the same height;
 *  when that leaves too little room, R ends above the zoom box instead. */
function scaleBarRect(R) {
  const el = ui.zoomLabel;
  if (!el.textContent || !el.offsetWidth) return R;
  const left = el.offsetLeft * dpr, top = el.offsetTop * dpr, gap = 4 * dpr;
  if (R.bottom <= top - gap || R.right <= left) return R;
  const right = Math.max(R.left + 1, left - gap);
  if (right - R.left < SCALEBAR_ROOM_MM * 96 * dpr / 25.4) return { ...R, bottom: Math.max(R.top + 1, top - gap) };
  return { ...R, right };
}
const SCALEBAR_ROOM_MM = 45;   // Room the scale bar needs beside the zoom box (its longest bar is SCALEBAR_MAX_MM).

function startRender(v) {
  if (renderBusy) return;
  renderBusy = true;
  renderingView = v;
  request('render', { view: v, symbols: symbolsForWorker(), background }).then((res) => {
    renderBusy = false;
    if (!data) { res.bitmap.close(); return; }
    if (mapImage) mapImage.close();
    mapImage = res.bitmap;
    mapImageView = v;
    invalidate();
  }, (err) => {
    renderBusy = false;
    failedView = v;
    ui.coords.textContent = 'Drawing error: ' + err.message;
  });
}

/** mapImage where it belongs in the current view (moved by the drag; scaled as a preview). */
function drawMapImage() {
  const img = mapImageView;
  const cur = currentView(0, dragOffset);
  const sx = cur.kx / img.kx, sy = cur.ky / img.ky;
  const dx = cur.ox - img.ox * sx, dy = cur.oy - img.oy * sy;
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) {
    ctx.drawImage(mapImage, Math.round(dx), Math.round(dy));
  } else {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mapImage, dx, dy, img.width * sx, img.height * sy);
    ctx.imageSmoothingEnabled = true;
  }
}

function drawSymbol(c, shape, x, y, size) {
  const h = size / 2;
  c.beginPath();
  switch (shape) {
    case 'SQUARE': c.fillRect(x - h, y - h, size, size); return;
    case 'TRIANGLE': c.moveTo(x, y - h); c.lineTo(x + h, y + h); c.lineTo(x - h, y + h); c.closePath(); c.fill(); return;
    case 'DIAMOND': c.moveTo(x, y - h); c.lineTo(x + h, y); c.lineTo(x, y + h); c.lineTo(x - h, y); c.closePath(); c.fill(); return;
    case 'CROSS':
      c.lineWidth = Math.max(2, size / 5);
      c.moveTo(x - h, y); c.lineTo(x + h, y); c.moveTo(x, y - h); c.lineTo(x, y + h); c.stroke(); return;
    case 'STAR':                           // Five points, one straight up; the inner corners are at 0.4 of the radius.
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? h * 0.4 : h, a = (i * 36 - 90) * Math.PI / 180;
        c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      c.closePath(); c.fill(); return;
    default: c.ellipse(x, y, h, h, 0, 0, 2 * Math.PI); c.fill();
  }
}

/** The selected feature in yellow: a point symbol with a dark ring, or the whole line, wider. */
function drawHighlight() {
  const size = dotPixels(highlight.layerIndex);
  if (highlight.parts) {
    const v = currentView(0, dragOffset);
    const w = Math.max(4, size + 3);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgb(105,105,105)', w + 2], ['rgb(255,255,0)', w]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const part of highlight.parts) {
        for (let i = 0; i < part.length; i += 2) {
          const x = v.ox + part[i] * v.kx, y = v.oy - part[i + 1] * v.ky;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  } else {
    const s = toScreen(highlight.lon, highlight.lat);
    s.x += dragOffset.x;
    s.y += dragOffset.y;
    ctx.fillStyle = 'rgb(255,255,0)';
    ctx.strokeStyle = 'rgb(255,255,0)';
    drawSymbol(ctx, data.layers[highlight.layerIndex].symbolType, s.x, s.y, size);
    const ring = size * 0.75 + 2;
    ctx.strokeStyle = 'rgb(105,105,105)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, ring, ring, 0, 0, 2 * Math.PI);
    ctx.stroke();
  }
}

function uiFont(scale = 1, bold = false) {
  return `${bold ? 'bold ' : ''}${12 * scale * dpr}px "Segoe UI", system-ui, sans-serif`;
}

/** Ground distance of one screen pixel, east-west along the view center latitude. */
function metersPerPixel() {
  if (mapScale <= 0) return 0;
  const degPerPixel = 1 / (cosLat * mapScale);
  const pixels = Math.max(1, Math.min(100, 1 / degPerPixel));       // Keep the test line <= 1 degree.
  const lat = Math.max(-89, Math.min(89, centerLat));
  return geodeticDistance(lat, centerLon, lat, centerLon + pixels * degPerPixel) / pixels;
}

function niceNumber(max) {
  if (max <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [5, 2, 1]) if (m * p <= max) return m * p;
  return p;
}

/**
 * Scale bar centered at the bottom of R: 4 black/white segments in feet (under 1 mile) or miles.
 */
function drawScaleBar(R) {
  const mpp = metersPerPixel();
  if (!(mpp > 0)) return;
  const pxPerMm = 96 * dpr / 25.4;
  const margin = 2 * pxPerMm;
  ctx.font = uiFont();
  // Shorter than SCALEBAR_MAX_MM if R has less room (keeping space for the end label).
  const room = R.right - margin - 4 * dpr - ctx.measureText('000 miles').width / 2 - (R.left + margin);
  const maxPx = Math.max(10 * dpr, Math.min(SCALEBAR_MAX_MM * pxPerMm, room));
  const maxFeet = maxPx * mpp / 0.3048;
  let length, unit, feet;
  if (maxFeet < FEET_PER_MILE) {
    length = niceNumber(maxFeet); unit = 'ft'; feet = length;
  } else {
    length = niceNumber(maxFeet / FEET_PER_MILE); unit = length === 1 ? 'mile' : 'miles'; feet = length * FEET_PER_MILE;
  }
  if (length <= 0) return;
  const barW = feet * 0.3048 / mpp, barH = 1.6 * pxPerMm;
  const label = `${length.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${unit}`;
  ctx.textBaseline = 'top';
  const textH = 15 * dpr;
  const labelW = ctx.measureText(label).width;
  const maxLeft = R.right - margin - 4 * dpr - labelW / 2 - barW;
  const x = Math.round(Math.min(Math.max((R.left + R.right - barW) / 2, R.left + margin), Math.max(R.left + margin, maxLeft)));
  const y = Math.round(R.bottom - margin - barH);
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(x - 4 * dpr, y - textH - 4 * dpr, barW + labelW / 2 + 8 * dpr, textH + barH + 8 * dpr);
  const segW = barW / 4;
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = k % 2 === 0 ? '#000' : '#fff';
    ctx.fillRect(x + k * segW, y, segW, barH);
  }
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, Math.round(barW), Math.round(barH));
  ctx.fillStyle = '#000';
  ctx.fillText('0', x - ctx.measureText('0').width / 2, y - textH);
  ctx.fillText(label, x + barW - labelW / 2, y - textH);
}

/** True north arrow at the upper right of R (meridians are vertical, so north is straight up). */
function drawNorthArrow(R) {
  const pxPerMm = 96 * dpr / 25.4;
  const h = NORTH_ARROW_MM * pxPerMm, w = h * 0.5, margin = 2 * pxPerMm;
  ctx.font = uiFont(1.3, true);
  ctx.textBaseline = 'top';
  const nW = ctx.measureText('N').width, nH = 20 * dpr;
  let cx = R.right - margin - Math.max(w, nW) / 2;
  const nTop = R.top + margin;
  const top = nTop + nH;
  let bw = Math.max(w, nW) + 8 * dpr, bh = nH + h + 8 * dpr, bx = cx - bw / 2, by = nTop - 4 * dpr;
  if (rotation) { cx -= (bh - bw) / 2; bx = cx - bh / 2; bw = bh; }   // Turned: a square box (same right edge), so the arrow fits at any angle.
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(bx, by, bw, bh);
  northArrowBox = { left: bx, top: by, right: bx + bw, bottom: by + bh };
  placeRotateBox();
  ctx.save();
  if (rotation) {
    const mx = bx + bw / 2, my = by + bh / 2;
    ctx.translate(mx, my);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.translate(-mx, -my);
  }
  const tip = [cx, top], notch = [cx, top + h * 0.75], left = [cx - w / 2, top + h], right = [cx + w / 2, top + h];
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  poly([tip, left, notch], '#000');
  poly([tip, notch, right], '#fff');
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  [tip, left, notch, right].forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#000';
  ctx.fillText('N', cx - nW / 2, nTop);
  ctx.restore();
}

// ======================================================================================
// ID mode.  One finger moves the map, also in ID (Rotate: it turns the map); two fingers always zoom.
function setCursor() {
  canvas.classList.toggle('cross', idMode);
  canvas.classList.toggle('grab', rotateMode);
}

function showPrompt(text) {
  ui.prompt.textContent = text;
  ui.prompt.hidden = text.length === 0;
  if (rotation) invalidate();           // The turned map's north arrow sits below the prompt.
}

function setIdMode(on) {
  idMode = on;
  if (!on) closeRecord();
  ui.id.setAttribute('aria-pressed', String(on));
  setCursor();
  showPrompt(on ? ID_PROMPT : '');
  ui.coords.textContent = '';
}

// ---- ID ----
const ID_PREFER_POINT_FEET = 25;   // A point (intersection) this close to the street found is shown instead.

// ID: a click inside a polygon counts as this many CSS pixels from it, so a point or line closer still wins.
const ID_INSIDE_PX = 5;

async function identify(p) {
  // ID mode stays on, so the user can identify one feature after another: the record window does
  // not block the map, and each new tap closes it and opens it again with the new record.
  closeRecord();
  computeTransform(W, H);
  const v = currentView(0, { x: 0, y: 0 });
  const halves = cfg.layers.map((_, k) => dotPixels(k) / 2);
  const mpp = metersPerPixel();
  const preferPx = mpp > 0 ? ID_PREFER_POINT_FEET * 0.3048 / mpp : 0;
  const sel = (await request('nearest', { view: v, x: p.x, y: p.y, halves, preferPx, insidePx: ID_INSIDE_PX * dpr, hidden: cfg.layers.map((_, k) => !isLayerInScale(k)) })).result;
  if (!sel) {
    showMessage('ID', 'There is no map feature in the map area.');
    return;
  }
  highlight = sel;
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => { highlight = null; invalidate(); }, HIGHLIGHT_MS);
  invalidate();

  idBusy = true;
  document.body.style.cursor = 'progress';
  let rec;
  try {
    rec = await request('record', { layerIndex: sel.layerIndex, record: sel.record });
  } catch (err) {
    showMessage('ID', err.message);
    return;
  } finally {
    idBusy = false;
    document.body.style.cursor = '';
  }
  showRecord(sel, rec);
}

function showRecord(sel, rec) {
  $('recordTitle').textContent = `DBF Record ${sel.record.toLocaleString()}`;
  $('recordInfo').textContent = `${cfg.layers[sel.layerIndex].displayName}\n` +
    `Record ${sel.record.toLocaleString()}   Lat ${sel.lat.toFixed(6)}   Lon ${sel.lon.toFixed(6)}` +
    (rec.deleted ? '\n(This record is marked as deleted in the .DBF file.)' : '');
  const body = $('recordTable').tBodies[0];
  body.innerHTML = '';
  for (const f of rec.fields) {
    const tr = body.insertRow();
    tr.insertCell().textContent = f.name;
    tr.insertCell().textContent = f.value;
  }
  $('recordCopy').onclick = () => {
    navigator.clipboard.writeText(rec.fields.map((f) => `${f.name}\t${f.value}`).join('\n')).catch(() => {});
  };
  // Close keeps ID on for the next tap; Cancel (or Esc) ends ID.
  const dlg = $('recordDlg');
  dlg.oncancel = () => { dlg.returnValue = 'cancel'; };
  dlg.onclose = () => { if (dlg.returnValue === 'cancel' && idMode) setIdMode(false); };
  dlg.returnValue = '';
  dlg.classList.add('sheet');        // Non-modal, along the bottom of the screen, so the map can still be tapped.
  dlg.show();
}

/** ID: close the record window, if open, without ending ID (a new click replaces it, or ID was ended). */
function closeRecord() {
  const dlg = $('recordDlg');
  if (dlg.open) dlg.close('replaced');
}

function showMessage(title, text) {
  $('msgTitle').textContent = title;
  $('msgText').textContent = text;
  const dlg = $('msgDlg');
  if (!dlg.open) dlg.showModal();
}

/** A message that closes by itself after ms milliseconds (or with OK). */
let noteTimer = 0;
function showTimedNote(text, ms, title) {
  const dlg = $('noteDlg');
  $('noteTitle').textContent = title;
  $('noteText').textContent = text;
  clearTimeout(noteTimer);
  if (!dlg.open) dlg.showModal();
  noteTimer = setTimeout(() => { if (dlg.open) dlg.close('timeout'); }, ms);
}

function setStatus(text) {
  ui.status.textContent = text;
  ui.status.title = text;
}

// ======================================================================================
// Mouse and keyboard
// ---- Rotate ----
/** A screen vector (device pixels) turned back into the map frame. */
function unturn(x, y) {
  if (!rotation) return { x, y };
  const a = -rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

/** The map-frame position (north up) under a screen position. */
function toFrame(p) {
  if (!rotation) return p;
  const v = unturn(p.x - W / 2, p.y - H / 2);
  return { x: W / 2 + v.x, y: H / 2 + v.y };
}

/** Turn the drawing context about the middle of the map (the map is drawn north up after this). */
function turnContext() {
  if (!rotation) return;
  ctx.translate(W / 2, H / 2);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.translate(-W / 2, -H / 2);
}

function pointerAngle(p) { return Math.atan2(p.y - H / 2, p.x - W / 2); }

function onNorthArrow(p) {
  const b = northArrowBox;
  return !!b && p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom;
}

/** Set the rotation (degrees clockwise, kept from 0 to 360). */
function setRotation(deg) {
  if (!Number.isFinite(deg)) return;
  let r = ((deg % 360) + 360) % 360;
  if (Math.abs(r) < 1e-9 || Math.abs(r - 360) < 1e-9) r = 0;
  if (r === rotation) return;
  rotation = r;
  showRotation();
  invalidate();
}

/** The degrees box below Rotate: shown while Rotate is on or the map is turned. */
function showRotation() {
  const box = ui.rotateDeg;
  box.hidden = rotation === 0 && !rotateMode;
  if (document.activeElement !== box) box.value = `${Math.round(rotation * 10) / 10}°`;
}

/** The Rotate button and the degrees box go just below the north arrow. */
function placeRotateBox() {
  const b = northArrowBox, el = ui.rotateBox;
  el.hidden = !data || !b;
  if (el.hidden) return;
  el.style.left = `${Math.min((b.left + b.right) / 2 / dpr - el.offsetWidth / 2, W / dpr - el.offsetWidth - 6)}px`;
  el.style.top = `${b.bottom / dpr + 6}px`;
}

function setRotateMode(on) {
  if (on === rotateMode) return;
  rotateMode = on;
  ui.rotate.setAttribute('aria-pressed', String(on));
  setCursor();
  showRotation();
  showPrompt(on ? 'Rotate: drag one finger on the map to turn it, or type the degrees below Rotate.  Tap the North arrow for north up.' : '');
}

function endRotateDrag() {
  if (!rotating) return;
  rotating = null;
  canvas.classList.remove('move');
  invalidate();                        // The map is drawn again, with its street labels upright.
}

/** North arrow: north back up; the degrees box goes away. */
function northUp() {
  setRotateMode(false);
  setRotation(0);
  showRotation();
}

ui.rotate.onclick = () => {
  if (!data) return;
  if (!rotateMode) endOtherTools(ui.rotate);
  setRotateMode(!rotateMode);
};
ui.rotateDeg.onkeydown = (e) => {
  e.stopPropagation();                 // Typing here is not a map shortcut.
  if (e.key === 'Enter') {
    e.preventDefault();
    setRotation(parseFloat(ui.rotateDeg.value.replace(/[^\d.+-]/g, '')));
    ui.rotateDeg.blur();
    showRotation();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    ui.rotateDeg.blur();
    showRotation();
  }
};
ui.rotateDeg.onfocus = () => ui.rotateDeg.select();
ui.rotateDeg.onblur = () => showRotation();

function eventPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * dpr, y: (e.clientY - r.top) * dpr };
}

// One finger (or the left mouse button) drags the map; two fingers pinch to zoom; a double-tap
// zooms in on the tapped place.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const mmPx = (mm) => mm * 96 * dpr / 25.4;

/** Set the zoom so that ll (a Lat/Lon) is drawn at the screen point p.  No redraw is started. */
function placeAt(ll, p, z) {
  zoomFactor = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  computeTransform(W, H);
  centerLon = ll.lon - (p.x - W / 2) / (cosLat * mapScale);
  centerLat = ll.lat + (p.y - H / 2) / mapScale;
}

/** Zoom to z keeping the place under the screen point p where it is. */
function zoomAbout(p, z) {
  computeTransform(W, H);
  placeAt(screenToLatLon(p), p, z);
  setZoom(zoomFactor);
}

function startPinch() {
  if (dragging) endDrag();
  if (rotating) endRotateDrag();
  const [a, b] = [...touches.values()].map(toFrame);
  computeTransform(W, H);
  pinch = { d0: Math.max(1, dist(a, b)), z0: zoomFactor, ll0: screenToLatLon(mid(a, b)) };
  lastTap = null;
}

function movePinch() {
  const [a, b] = [...touches.values()].map(toFrame);
  placeAt(pinch.ll0, mid(a, b), pinch.z0 * dist(a, b) / pinch.d0);
  computeTransform(W, H);
  ui.zoomLabel.textContent = zoomText();
  invalidate();
}

function endPinch() {
  pinch = null;
  pinchEnded = touches.size > 0;         // The finger still down must not start a drag.
  setZoom(zoomFactor);                   // Records the view and draws the map at the new scale.
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus();
  lastDragMoved = false;
  if (!data || mapScale <= 0) return;
  const sp = eventPos(e), p = toFrame(sp);
  touches.set(e.pointerId, sp);
  try { canvas.setPointerCapture(e.pointerId); } catch { /* Not capturable. */ }
  if (touches.size === 2) { dropPresses(); hideMapTip(); startPinch(); return; }
  if (touches.size > 2 || pinch || pinchEnded || e.button !== 0) return;
  hideMapTip();
  if (onNorthArrow(sp)) { arrowTap = true; return; }   // A tap on the north arrow puts north back up.
  if (rotateMode) {                                   // Rotate: the drag turns the map about its middle.
    rotating = { a0: pointerAngle(sp), r0: rotation };
    canvas.classList.add('move');
    return;
  }
  dragging = true;                                    // Also in ID: a tap identifies, a drag moves the map.
  dragMoved = false;
  dragSlop = e.pointerType === 'mouse' ? 3 * dpr : mmPx(2);
  dragStart = p;
  dragOffset = { x: 0, y: 0 };
});

/** Forget what the finger went down on (a second finger came, or the touch was cancelled). */
function dropPresses() {
  arrowTap = false;
}

canvas.addEventListener('pointermove', (e) => {
  if (!data || mapScale <= 0) return;
  const sp = eventPos(e), p = toFrame(sp);
  if (touches.has(e.pointerId)) touches.set(e.pointerId, sp);
  if (pinch) { if (touches.size >= 2) movePinch(); return; }
  if (e.pointerType === 'mouse') canvas.classList.toggle('press', !dragging && !rotating && onNorthArrow(sp));
  if (rotating) {
    setRotation(Math.round(rotating.r0 + (pointerAngle(sp) - rotating.a0) * 180 / Math.PI));
    return;
  }
  if (dragging) {
    const dx = p.x - dragStart.x, dy = p.y - dragStart.y;
    if (!dragMoved && (Math.abs(dx) > dragSlop || Math.abs(dy) > dragSlop)) {
      dragMoved = true;
      canvas.classList.add('move');
    }
    if (dragMoved) {
      dragOffset = { x: Math.round(dx), y: Math.round(dy) };
      invalidate();
    }
  }
  if (e.pointerType === 'mouse') {
    const ll = screenToLatLon({ x: p.x - dragOffset.x, y: p.y - dragOffset.y });
    ui.coords.textContent = `Lat ${ll.lat.toFixed(6)}  Lon ${ll.lon.toFixed(6)}`;
  }
});

/** A finger was lifted (or the touch cancelled): true when it was part of a pinch, so it is not a tap. */
function pointerEnd(e, cancelled) {
  touches.delete(e.pointerId);
  if (pinch) { if (touches.size < 2) endPinch(); return true; }
  if (pinchEnded) { if (touches.size === 0) pinchEnded = false; endDrag(); return true; }
  if (cancelled) { endDrag(); return true; }
  return false;
}

canvas.addEventListener('pointerup', (e) => {
  if (pointerEnd(e, false) || !data) { dropPresses(); return; }
  const sp = eventPos(e), p = toFrame(sp);
  if (arrowTap) {                        // Lifted on the north arrow: north back up.
    arrowTap = false;
    if (onNorthArrow(sp)) northUp();
    return;
  }
  if (rotating) { endRotateDrag(); return; }
  if (e.button !== 0) return;
  const wasDown = dragging;
  endDrag();
  if (lastDragMoved || !wasDown) return;
  if (idMode) { if (!idBusy) identify(p); return; }
  if (lastTap && e.timeStamp - lastTap.t < DOUBLE_TAP_MS && dist(lastTap, p) < mmPx(DOUBLE_TAP_MM)) {
    lastTap = null;
    clearTimeout(nameTapTimer);
    hideMapTip();
    zoomAbout(p, zoomFactor * 2);         // Double-tap: zoom in on that place.
    return;
  }
  lastTap = { t: e.timeStamp, x: p.x, y: p.y };
  if (namesOn) {                          // First Name: the state's figures at once, and its line in the chart unless this was half a double-tap.
    updateNameTip(p);
    clearTimeout(nameTapTimer);
    nameTapTimer = setTimeout(() => { if (namesOn && data) nameClick(p); }, DOUBLE_TAP_MS);
  } else if (bothOn) {                    // Boys & Girls: the same, and the chart is for that state.
    updateNameTip(p);
    clearTimeout(nameTapTimer);
    nameTapTimer = setTimeout(() => { if (bothOn && data) bothClick(p); }, DOUBLE_TAP_MS);
  } else if (topOn) updateNameTip(p);     // Top name by state: the state's first names.
  else updateMapTip(p);                   // MapTips: the feature tapped.
});
canvas.addEventListener('pointercancel', (e) => { dropPresses(); endRotateDrag(); pointerEnd(e, true); });
canvas.addEventListener('lostpointercapture', () => { endDrag(); endRotateDrag(); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function endDrag() {
  if (!dragging) return;
  dragging = false;
  lastDragMoved = dragMoved;
  dragMoved = false;
  canvas.classList.remove('move');
  const d = dragOffset;
  dragOffset = { x: 0, y: 0 };
  if (d.x !== 0 || d.y !== 0) {
    centerLon -= d.x / (cosLat * mapScale);
    centerLat += d.y / mapScale;
    recordView();
  }
  invalidate();
}

// Each wheel notch forward zooms in (x2), back zooms out; the point under the mouse becomes the
// center of the zoomed map.  Touchpads send less than a notch at a time, so movement adds up.
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!data || mapScale <= 0) return;
  const unit = e.deltaMode === 1 ? 100 / 3 : e.deltaMode === 2 ? 300 : 1;
  wheelDelta -= e.deltaY * unit;
  const n = wheelDelta / 100;                       // A notch can arrive as 99.9999997 on scaled displays.
  const notches = Math.trunc(n + Math.sign(n) * 0.001);
  if (notches === 0) return;
  wheelDelta -= notches * 100;
  const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomFactor * 2 ** notches));
  if (newZoom === zoomFactor) return;
  const ll = screenToLatLon(toFrame(eventPos(e)));
  centerLon = ll.lon;
  centerLat = ll.lat;
  setZoom(newZoom);
}, { passive: false });

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]:modal') || e.target.matches?.('option')) return;   // A modal box, or an open state or year list, handles its own Esc.
  if (!ui.toolsMenu.hidden) closeToolsMenu();
  else if (rotateMode) setRotateMode(false);
  else if (favoritesOpen()) closeFavorites();
  else if (toolWin || nameListOpen() || compareOpen() || birthOpen()) { closeToolWin(); closeNameList(); closeCompare(); closeBirth(); }   // First Name; Least or Most popular; Compare names.
  else if (idMode) setIdMode(false);
  else return;
  e.preventDefault();
});

// ---- Buttons ----
ui.full.onclick = showFullExtent;
ui.zoomIn.onclick = () => setZoom(zoomFactor * 2);
ui.zoomOut.onclick = () => setZoom(zoomFactor / 2);
ui.prev.onclick = () => stepView(-1);
ui.next.onclick = () => stepView(1);
$('btnHelp').onclick = () => { closeToolsMenu(); showMessage('How to use DrawMap Phone Names', HELP_TEXT + `\n\nVersion ${PUBLISHED}`); };
ui.id.onclick = () => { closeToolsMenu(); if (data && !idBusy) setIdMode(!idMode); };
// Choosing a tool (ID, or a tool in the Tools list) ends the other tools; its own click
// (handled first) turned it on or off.  Zoom, pan and <Prev Next> do not.
$('toolbar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b === ui.tools) return;
  if (b === ui.id) {
    endOtherTools(b);
    if (smallScreen()) { closeCompare(); closeBirth(); closeNameList(); closeFavorites(); }   // They cover the map.
  }
});

// ---- Last view (restored at the next visit) ----
/** The map area on the screen as [minLon, minLat, maxLon, maxLat], or null. */
function visibleArea() {
  if (!data || mapScale <= 0 || W < 2 || H < 2) return null;
  const a = screenToLatLon({ x: 0, y: 0 }), c = screenToLatLon({ x: W, y: H });
  return [Math.min(a.lon, c.lon), Math.min(a.lat, c.lat), Math.max(a.lon, c.lon), Math.max(a.lat, c.lat)];
}

function saveLastView() {
  clearTimeout(lastViewTimer);
  const v = visibleArea();
  if (!v || !lastViewKey) return;
  const text = JSON.stringify(v);
  if (text === lastViewSaved) return;
  try {
    localStorage.setItem(lastViewKey, text);
    lastViewSaved = text;
  } catch {
    // The next visit shows the whole map instead.
  }
}

/** Save the view a moment after it stops changing (called by each paint). */
function scheduleSaveLastView() {
  clearTimeout(lastViewTimer);
  lastViewTimer = setTimeout(saveLastView, 1000);
}
addEventListener('pagehide', saveLastView);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveLastView(); });

/** Show the area saved at the last visit, as large as it fits, if it overlaps the frame. */
function restoreLastView() {
  let v;
  try {
    v = JSON.parse(localStorage.getItem(lastViewKey) || 'null');
  } catch {
    return;
  }
  lastViewSaved = '';
  if (!Array.isArray(v) || v.length !== 4 || !v.every(Number.isFinite)) return;
  const [minLon, minLat, maxLon, maxLat] = v, f = data.searchBox;
  if (maxLon <= minLon || maxLat <= minLat || minLon > f.maxX || maxLon < f.minX || minLat > f.maxY || maxLat < f.minY) return;
  fitCanvas();
  computeTransform(W, H);
  const w = (maxLon - minLon) * cosLat * mapScale, h = (maxLat - minLat) * mapScale;
  if (!(w > 0 && h > 0)) return;
  centerLon = (minLon + maxLon) / 2;
  centerLat = (minLat + maxLat) / 2;
  setZoom(zoomFactor * Math.min(W / w, H / h));
}

/** Ground feet shown by one inch of screen at the current scale (as feetPerInch in worker.js). */
function currentFeetPerInch() {
  return mapScale > 0 ? (111320 / mapScale / 0.3048) * 96 * dpr : Infinity;
}

/** Whether layer k is within its LAYERn_MIN_SCALE and _MAX_SCALE at the current scale. */
function isLayerInScale(k) {
  return !cfg || k >= cfg.layers.length || inScaleRange(cfg.layers[k], currentFeetPerInch());
}

// ---- MapTips (LAYERn_MAPTIP) ----
// On the phone a tap takes the place of the mouse: when no tool is on, the feature tapped shows its box until the next touch.
// While the mouse is within MAPTIP_FEET of a feature of a layer with MAPTIP (within its
// scales), a small box above the feature shows its MAPTIP fields side by side on one
// line, in the layer's MAPTIP_COLOR at MAPTIP_OPACITY (default white at 78%), with
// a thin border.  It goes when the mouse moves away, the map moves or the mouse
// leaves the map; near another feature it shows that one.  Only the record under the mouse is read
// from the .DBF (see mapTip in worker.js).  As MainForm.MapTips.vb in DrawMapPC.
const MAPTIP_FONT_SCALE = 0.72;   // The MapTip text is smaller than the rest, with little room above and below: a box about 2/3 as high (as in Windows).
const MAPTIP_FEET = 10;
const MAPTIP_FINGER_MM = 4;       // A finger is not as exact as a mouse: a tap reaches at least 4 mm on the screen.
let mapTip = null;              // {text, x, y (screen, upright), back, lift, key}
let mapTipBusy = false;         // A request is out ...
let mapTipNext = null;          // ... and the latest mouse position waits for it.
let mapTipGen = 0;              // Raised when the box is hidden, so an answer still on its way is dropped.
let mapTipError = false;        // A MapTip problem was shown (once per folder).

function hasMapTip(k) { return !!cfg && k >= 0 && k < cfg.layers.length && cfg.layers[k].mapTipFields.length > 0; }
function hideMapTip() {
  mapTipGen++;
  mapTipNext = null;
  if (mapTip) { mapTip = null; invalidate(); }
}

/** The view a MapTip box belongs to: it goes when the map moves, zooms, turns or is resized. */
function mapTipViewKey() { return `${offsetX},${offsetY},${mapScale},${rotation},${W},${H}`; }

/** The mouse is at map-frame position p: ask the worker for the MapTip there (one request at a time). */
function updateMapTip(p) {
  if (!data || !cfg || mapScale <= 0) return;
  const tips = cfg.layers.map((lc, k) => hasMapTip(k) && isLayerInScale(k)
    ? { fields: lc.mapTipFields, fieldNames: lc.mapTipFieldNames, comma: lc.mapTipComma, format: lc.mapTipFormat } : null);
  if (!tips.some((t) => t)) { hideMapTip(); return; }
  if (mapTipBusy) { mapTipNext = p; return; }
  mapTipBusy = true;
  computeTransform(W, H);
  const v = currentView(0, { x: 0, y: 0 });
  const key = mapTipViewKey(), gen = mapTipGen, loaded = data;
  const mpp = metersPerPixel();
  const tolPx = Math.max(mpp > 0 ? MAPTIP_FEET * 0.3048 / mpp : 0, mmPx(MAPTIP_FINGER_MM));
  const halves = cfg.layers.map((_, k) => dotPixels(k) / 2);
  request('mapTip', { view: v, x: p.x, y: p.y, halves, tolPx, tips }).then((m) => {
    if (data !== loaded || gen !== mapTipGen) return;
    const r = m.result;
    if (!r || key !== mapTipViewKey() || dragging || rotating) {
      if (mapTip) { mapTip = null; invalidate(); }
      return;
    }
    const lc = cfg.layers[r.layerIndex];
    const s = fromFrame({ x: r.x, y: r.y });
    if (mapTip && mapTip.text === r.text && mapTip.x === s.x && mapTip.y === s.y) return;
    mapTip = { text: r.text, x: s.x, y: s.y, key, lift: r.inside ? 12 * dpr : dotPixels(r.layerIndex) / 2,
      back: `rgba(${lc.mapTipColor[0]},${lc.mapTipColor[1]},${lc.mapTipColor[2]},${(lc.mapTipAlpha / 255).toFixed(3)})` };
    invalidate();
  }).catch((err) => {
    if (!mapTipError && data === loaded) { mapTipError = true; showMessage('MapTips', err.message); }
  }).finally(() => {
    mapTipBusy = false;
    if (mapTipNext) { const q = mapTipNext; mapTipNext = null; updateMapTip(q); }
  });
}

/** The screen position (upright) of a map-frame position: the inverse of toFrame. */
function fromFrame(p) {
  if (!rotation) return { x: p.x, y: p.y };
  const a = rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const x = p.x - W / 2, y = p.y - H / 2;
  return { x: W / 2 + x * c - y * s, y: H / 2 + x * s + y * c };
}

/** The MapTip box: centered above the feature, below it if there is no room, kept inside the map. */
function drawMapTip() {
  if (!mapTip) return;
  if (mapTip.key !== mapTipViewKey() || dragging || rotating) { mapTip = null; return; }
  ctx.font = uiFont(MAPTIP_FONT_SCALE);
  ctx.textBaseline = 'middle';
  const pad = 4 * dpr, padY = 2 * dpr, textH = 15 * dpr * MAPTIP_FONT_SCALE;
  const lines = mapTip.text.split('\n');             // First Name's box has three lines.
  const w = Math.ceil(Math.max(...lines.map((t) => ctx.measureText(t).width)) + 2 * pad), h = Math.ceil(textH * lines.length + 2 * padY);
  const lift = mapTip.lift + 4 * dpr;
  let x = Math.round(mapTip.x - w / 2), y = Math.round(mapTip.y - lift - h);
  if (y < 0) y = Math.round(mapTip.y + lift);
  x = Math.max(0, Math.min(W - w, x));
  y = Math.max(0, Math.min(H - h, y));
  ctx.fillStyle = mapTip.back;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = '#000';
  lines.forEach((t, i) => ctx.fillText(t, x + pad, y + padY + textH * (i + 0.5)));
}

// ---- Tools: the drop-down list with ID, Save screen as PDF and the help ----
function closeToolsMenu() {
  ui.toolsMenu.hidden = true;
  ui.tools.setAttribute('aria-expanded', 'false');
}
ui.tools.onclick = () => {
  if (!ui.toolsMenu.hidden) { closeToolsMenu(); return; }
  ui.toolsMenu.hidden = false;
  ui.tools.setAttribute('aria-expanded', 'true');
};

// ---- Save screen as PDF: the screen as it is, with the boxes open on it, without the Tools list (savepdf.js) ----
const MAP_WAIT_MS = 20000;            // The map is finished first, at most this long.
async function saveScreenPdf() {
  if (!data || ui.savePdf.disabled) return;
  closeToolsMenu();
  ui.savePdf.disabled = true;
  try {
    const until = performance.now() + MAP_WAIT_MS;
    for (;;) {
      paint();                          // Now, not at the browser's next refresh; it starts drawing the map if that is still to be done.
      if ((!renderBusy && (sameView(mapImageView, targetView()) || sameView(failedView, targetView()))) || performance.now() > until) break;
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    const page = await screenCanvas();
    // The paper has the shape and size of the screen (96 CSS pixels to the inch), so the scale in the scale box stays true.
    const blob = await pagePdf(page, { w: window.innerWidth / 96, h: window.innerHeight / 96 });
    const d = new Date(), two = (n) => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `DrawMap_Names_${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    showTimedNote(`The screen was saved as a PDF file:\n${a.download}`, 3000, 'Save screen as PDF');
  } catch (err) {
    showMessage('Save screen as PDF', 'The screen could not be saved: ' + err.message);
  } finally {
    ui.savePdf.disabled = !data;
  }
}
ui.savePdf.onclick = saveScreenPdf;

// ======================================================================================
// Tools stay on until Esc, their Cancel button, choosing them again, or choosing another tool.
// The map tool (ID) stays on after each use.  Window tools (Name) stay open
// beside the map after each pick, ready for the next one.  Only one tool is on at a time.  Zoom, pan,
// <Prev and Next> leave the tool on, and so do the Least and Most popular lists.
let toolWin = null;                     // The open window tool: {el, button, close}, or null.

/** Note el as the open window tool of button (choosing button again or another tool closes it). */
function openToolWin(el, button, close) {
  closeToolWin();
  toolWin = { el, button, close };
  button.setAttribute('aria-pressed', 'true');
}

/** Close the open window tool (First Name); true if one was open. */
function closeToolWin() {
  if (!toolWin) return false;
  const w = toolWin;
  toolWin = null;
  w.button.setAttribute('aria-pressed', 'false');
  w.close();
  return true;
}

/** End every tool except keep's (the toolbar button or Tools item just chosen; its own click turned it on or off). */
function endOtherTools(keep) {
  if (idMode && keep !== ui.id) setIdMode(false);
  if (toolWin && toolWin.button !== keep) closeToolWin();
  if (rotateMode && keep !== ui.rotate) setRotateMode(false);
}

/** A round step (1, 2 or 5 times a power of 10) of about range / count. */
function niceStep(range, count) {
  if (range <= 0) return 1;
  const raw = range / count, p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}

// ---- Names: the list of the first names tools, one check box each ----
// Names shows the list over the map, at its upper left, and hides it again; nothing else hides it.  At most one box is
// checked: checking another ends the tool before it.  A tap on the checked box brings its window back when
// that was put away to show the map; otherwise it unchecks the box and ends the tool.
ui.names.onclick = () => {
  ui.namesMenu.hidden = !ui.namesMenu.hidden;
  ui.names.setAttribute('aria-expanded', String(!ui.namesMenu.hidden));
};
const namesTools = [...ui.namesMenu.querySelectorAll('.menuItem')];
let namesChosen = null;                 // The box last checked.  A name tapped in its list turns Name on too, but the list's box stays the checked one.

/** The tool whose box is checked, or null: of the tools that are on (aria-pressed), the one chosen in the list. */
function checkedNamesTool() {
  const on = namesTools.filter((b) => b.getAttribute('aria-pressed') === 'true');
  return on.includes(namesChosen) ? namesChosen : on[0] || null;
}
new MutationObserver(() => {
  const checked = checkedNamesTool();
  for (const b of namesTools) b.setAttribute('aria-checked', String(b === checked));
}).observe(ui.namesMenu, { subtree: true, attributeFilter: ['aria-pressed'] });

function endNamesTools() { closeFavorites(); closeNameList(); closeToolWin(); closeCompare(); closeBirth(); }
ui.namesMenu.addEventListener('click', (e) => {   // Before the tool's own onclick, which opens it.
  const b = e.target.closest('.menuItem');
  if (!b || b.disabled) return;
  const again = b === checkedNamesTool();
  if (favoritesOpen() && again) { closeFavorites(); e.stopPropagation(); return; }     // It was over the tool's window or map: back to those.
  if (again && (b === ui.firstName ? namesOn && $('fnPanel').hidden : b === ui.both ? bothOn && $('bgPanel').hidden : nameListParked())) return;
  endNamesTools();
  namesChosen = again ? null : b;
  if (again) e.stopPropagation();
}, true);

document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#toolsWrap') && !ui.toolsMenu.hidden) closeToolsMenu();
});

async function chooseFolder() {
  if (canPickFolder) {
    let folder;
    try {
      folder = await pickFolder();
    } catch (err) {
      if (err.name !== 'AbortError') showMessage('DrawMap', 'The folder cannot be opened: ' + err.message);
      return;
    }
    await openFolder(folder);
  } else {
    $('folderInput').click();
  }
}
$('btnStartOpen').onclick = chooseFolder;
$('folderInput').onchange = (e) => {
  if (e.target.files.length > 0) openFolder(folderFromFileList(e.target.files));
  e.target.value = '';
};

/** Open a sample data set published with the page (data/<name>/). */
async function openSample(name) {
  let folder;
  try {
    folder = sampleFolder(name);
    await folder.list();
  } catch (err) {
    showMessage('DrawMap', `The sample data "${name}" cannot be opened: ${err.message}`);
    return;
  }
  await openFolder(folder);
}
$('btnSample').onclick = () => openSample('us');


new ResizeObserver(invalidate).observe($('mapArea'));
window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener?.('change', invalidate);

// ---- Start: reopen the folder of the last visit if the browser allows it. ----
async function start() {
  setZoom(1);
  $('browserNote').hidden = canPickFolder;
  const params = new URLSearchParams(location.search);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (local && params.has('testdata')) {
    const m = await import('./testhooks.js?v=28');
    m.install({ openFolder, request, namesRequest, getState, setView, invalidate });
    return;
  }
  // ?data=<name> opens a sample data set published with the page (e.g. ?data=maine).
  if (params.get('data')) {
    await openSample(params.get('data'));
    return;
  }
  const stored = await storedFolder();
  if (!stored) return;
  if (await stored.granted()) {
    try { await openFolder(await stored.open()); return; } catch { /* Ask with the button below. */ }
  }
  const btn = $('btnReopen');
  btn.textContent = `Open "${stored.name}" again`;
  $('reopenRow').hidden = false;
  btn.onclick = async () => {
    try {
      await openFolder(await stored.open());
    } catch (err) {
      showMessage('DrawMap', err.message);
    }
  };
}


// ======================================================================================
// The Name button on the map (First Name): how popular a first name is, state by state (as MainForm.Names.vb
// and MainForm.NamesChart.vb in DrawMapPC_Names).
//
//   It works on the polygon layer with LAYERn_NAMES_FILE (namesworker.js reads that file, at the
//   first use in a visit).  The window asks for a name, girls or boys, and a year or a range of years,
//   and stays open:
//
//   1 Map:     the states are shaded light to dark in up to five groups with about the same number
//              of states each; the key gives each group's range.  The shade is the babies per
//              10,000 of that sex (so big and small states compare fairly), the name's rank in the
//              state, or the number of babies.  A gray state had fewer than 5 such babies in each
//              year: the Social Security file leaves those out, so the number is not known (not 0).
//   2 Details: a tap on a state shows its babies, rank and share.
//   3 Trend:   Show opens a chart of every year in the file with the state at the center of the map, and
//              while that is its only state the chart follows the map: move the map and it changes to
//              the state now at the center.  A click on a state adds its line and ends the
//              following; clicks on more states add theirs (up to six), a click on one of them takes
//              it off.  The key gives each state's babies in the years shown on the map.  Each state
//              keeps its color while it is in the chart and is outlined in that color on the map.
//              Save CSV downloads the figures; Cancel closes the chart (the shading stays) until the
//              next Show.
//
//   Names joined with + are added together as if they were one name (Catherine + Katherine).
//   Changing any setting redraws the map at once.  Cancel, Esc or another tool ends First Name and
//   gives the map its own colors back.
const NAME_BOYS = 0, NAME_GIRLS = 1;
const NAME_SHARE = 0, NAME_RANK = 1, NAME_COUNT = 2;
// One hue, light to dark (a lighter shade = less popular); gray = too few to be in the file.
const NAME_SHADES = ['#CCE3FD', '#84B9F3', '#338CED', '#1B64BE', '#0E3D7E'];
const NAME_TOO_FEW = '#D0D0D0';
const NAME_MAX_SERIES = 6;
// The chart lines' colors, in this order: neighbors in the list can be told apart by color-blind readers too.
const NAME_SERIES_COLORS = ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#008A17'];
const NAME_INK = 'rgb(25,25,25)';
// Top name by state: a color for each of the names that are first in the most states, light enough for the name written on it; then gray, the others.
const TOP_FILLS = ['#7CB1EC', '#F8AA83', '#66D4BF', '#F7CA66', '#F5B2CD', '#66B974', '#AF95DF', '#C2A68C', '#D0D0D0'];
let topOn = false;                  // The map shows the top name of each state.
let topYear = 0, topSex = NAME_GIRLS;
let topTables = {};                 // Per sex, from namesworker.js: {names, top, color}, for every year.
let topSpots = null;                // Per state on the map: where its name goes: {lon, lat, wide (degrees of longitude), area}.
let topSeq = 0;                     // Raised with each change (and on closing), so an older answer is dropped.
let topTip = { key: '', text: '' }; // The last box under the mouse.
let topLabels = [];                 // The names written on the map at the last drawing: [{state, name}].

let nameLayer = -1;                 // The layer with NAMES_FILE (and the file found), or -1.
let nameIdx = null;                 // From namesworker.js: {firstYear, lastYear, states, numNames, ...}.
let nameReading = null;             // The names file being read (a Promise), or null.
let nameStateOf = [];               // Per feature of the layer: its state in nameIdx.states, or -1.
let namesOn = false;                // A name is shown on the map.
let nameFill = null;                // Per feature: its shade (null = not filled).
let nameLegend = [];                // The lines of the key: {label, fill} (fill null = text only).
let nameStats = [];                 // Per state of nameIdx: {count, total, rank}.
let nameIds = [], nameTitle = '', nameSex = NAME_GIRLS, nameYear0 = 0, nameYear1 = 0, nameShow = NAME_COUNT;
const NAME_START_FROM = 2000, NAME_START_TO = 2025;    // The years the window opens with the first time (kept within the names file's years).
let nameLastText = '', nameLastFrom = NAME_START_FROM, nameLastTo = NAME_START_TO, nameFilling = false;
let nameSeq = 0;                    // Raised with each search, so an older answer is dropped.
const NAME_ALL_STATES = -2;          // In the chart: all the states added together (as in namesworker.js).
let nameChart = [];                 // The states in the trend chart: {state, slot, years, parts}.
let nameChartFollows = false;       // The chart shows the state at the center of the map (no state was clicked yet).
let nameChartListed = false;        // It shows the state (or All) of a name clicked in the Least or Most popular list: Show replaces it.
let nameFollowing = false, nameFollowedAt = '';    // Looking up the state at the center; the center last looked up.
let nameTipBusy = false, nameTipNext = null;

// ---- The names worker ----
let namesWorker = null;
const namesPending = new Map();
let namesNextId = 1;
function namesRequest(type, payload) {
  if (!namesWorker) {
    namesWorker = new Worker(new URL('./namesworker.js?v=28', import.meta.url), { type: 'module' });
    namesWorker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') { ui.progress.value = m.percent; return; }
      const p = namesPending.get(m.id);
      if (!p) return;
      namesPending.delete(m.id);
      if (m.type.endsWith('Error')) p.reject(new Error(m.message)); else p.resolve(m);
    };
    namesWorker.onerror = (e) => console.error('Names worker error', e.message);
  }
  const id = namesNextId++;
  return new Promise((resolve, reject) => {
    namesPending.set(id, { resolve, reject });
    namesWorker.postMessage({ ...payload, type, id });
  });
}

/** After loading: First Name... is available when a polygon layer has LAYERn_NAMES_FILE and the file was found. */
function setupNames() {
  nameLayer = cfg.layers.findIndex((lc, k) => lc.namesFile && lc.namesDesc && /^POLYGON/.test(data.layers[k].shapeType));
  const why = nameLayer >= 0 ? ''
    : cfg.layers.some((lc) => lc.namesFile) ? 'The layer with NAMES_FILE must be a polygon layer of states' : 'Not set up in the config file (LAYERn_NAMES_FILE)';
  ui.firstName.title = why || 'Shade the states by how popular a first name is; tap a state for its figures and its trend';
  ui.least.title = why || 'List the names and their number of babies, the fewest first';
  ui.most.title = why || 'List the names and their number of babies, the most first';
  ui.moves.title = why || 'List the names that rose or fell the most from the first year to the last';
  ui.top.title = why || "Color the states by their most popular girls' or boys' name, year by year";
  ui.compare.title = why || "Compare two girls' or two boys' names, year by year";
  ui.birth.title = why || 'When the people with a name were born, and so about how old they are';
  ui.part.title = why || 'List or map the names that start or end with some letters';
  ui.both.title = why || 'Color the states by which sex a name is given to more, and see how that changed over the years';
  ui.favorites.title = why || 'The names you like: show one on the map, or compare two';
  ui.news.title = why || 'List the names that are in the file for the first time, or the last time, in the years you choose';
}

/** A new folder: First Name starts again (the names file is read again if it is another one). */
function resetNames() {
  if (toolWin && (toolWin.button === ui.firstName || toolWin.button === ui.top || toolWin.button === ui.both)) closeToolWin();
  closeFavorites();
  closeCompare(); closeBirth();
  closeNameList();
  clearNames();
  nameIdx = null;
  nameReading = null;
  nameStateOf = [];
  nameLayer = -1;
  topTables = {};
  topSpots = null;
}

/** Read the names file and the layer's state field, at the first use.  False if it failed (the message was shown). */
async function readNames() {
  if (nameIdx) return true;
  if (!nameReading) {
    const loaded = data;
    nameReading = (async () => {
      const lc = cfg.layers[nameLayer];
      ui.progress.value = 0;
      ui.progress.hidden = false;
      setStatus(`Reading the names file ${lc.namesFile.split(/[\\/]/).pop()}...`);
      try {
        const idx = await namesRequest('load', { desc: lc.namesDesc });
        const texts = (await request('featureTexts', { k: nameLayer, field: lc.namesField })).texts;
        if (data !== loaded) return false;
        const at = new Map(idx.states.map((s, i) => [s, i]));
        const stateOf = texts.map((t) => (t === null ? -1 : at.has(t.trim().toUpperCase()) ? at.get(t.trim().toUpperCase()) : -1));
        if (!stateOf.some((s) => s >= 0)) throw new Error(`${lc.name}: no value of the field ${lc.namesField} is a state of the names file.`);
        nameIdx = idx;
        nameStateOf = stateOf;
        setStatus(`${idx.numNames.toLocaleString()} names, ${idx.firstYear} to ${idx.lastYear}, read in ${(Math.max(0.1, idx.ms / 1000)).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s.`);
        return true;
      } catch (err) {
        if (data === loaded) { setStatus(loadStatus); showMessage('First Name', err.message); }
        return false;
      } finally {
        ui.progress.hidden = true;
        nameReading = null;
        if (data) askLaterLayers();     // Those that waited.
      }
    })();
  }
  return nameReading;
}

/** The Name button: open the window over the top of the map.  Show puts it away, so the map and
 *  the chart have the room; the button brings it back for another name, and clears the one shown.  Cancel (or unchecking its box) ends
 *  First Name.  quiet: a name was tapped in a list, so the window does not show and no keyboard opens. */
async function openFirstName(quiet = false) {
  if (!data || nameLayer < 0) return;
  if (toolWin && toolWin.button === ui.firstName) {
    const p = $('fnPanel');
    if (!namesOn) { closeToolWin(); return; }
    if (!p.hidden) { p.hidden = true; return; }
    closeCompare(); closeBirth();
    clearNames();                                            // For another name: nothing of the one before stays on the screen.
    $('fnInfo').textContent = namesFileText();
    p.hidden = false;
    $('fnText').focus();                                     // The old name is marked, so typing replaces it.
    $('fnText').select();
    return;
  }
  if (!quiet) { closeCompare(); closeBirth(); parkNameList(); }
  endOtherTools(ui.firstName);
  const panel = $('fnPanel'), input = $('fnText');
  input.value = nameLastText;
  $(nameSex === NAME_GIRLS ? 'fnGirls' : 'fnBoys').checked = true;
  $('fnShow').selectedIndex = nameShow;
  for (const id of ['fnFrom', 'fnTo', 'fnGo']) $(id).disabled = true;
  $('fnFrom').value = nameLastFrom;
  $('fnTo').value = nameLastTo;
  $('fnInfo').textContent = 'Reading the names file...';
  openToolWin(panel, ui.firstName, () => {
    panel.hidden = true;
    nameLastText = input.value;
    clearNames();
    if (nameListParked()) closeNameList();
    canvas.focus();
  });
  panel.hidden = quiet;
  if (!quiet) { input.focus(); input.select(); }
  if (!(await readNames())) { if (toolWin && toolWin.el === panel) closeToolWin(); return; }
  if (!toolWin || toolWin.el !== panel) return;              // Closed meanwhile.
  setNameYearRange('fn');
  $('fnInfo').textContent = namesFileText();
  $('fnGo').disabled = false;
}

function namesFileText() { return `${nameIdx.numNames.toLocaleString()} names, ${nameIdx.firstYear} to ${nameIdx.lastYear}.`; }

/** The year in a box, kept within the file's years (other when it is not a number). */
function nameYearIn(box, other) {
  const v = Math.round(Number(box.value));
  return Math.max(nameIdx.firstYear, Math.min(nameIdx.lastYear, box.value.trim() && Number.isFinite(v) ? v : other));
}

/** A year is being typed: it counts once it is a whole year of the file (the arrow keys always give one). */
function nameYearTyped(win, first) {
  const v = $(win + (first ? 'From' : 'To')).value;
  if (/^\d{4}$/.test(v) && Number(v) >= nameIdx.firstYear && Number(v) <= nameIdx.lastYear) nameYearChanged(win, first);
}

/** A year was changed in the First Name window (win 'fn'), in the Least or Most popular list ('nl') or in Compare names ('cp'): the years are
 *  kept in order, and the same in all of them.  While both are the same year, the first year takes the second along. */
function nameYearChanged(win, first) {
  if (nameFilling) return;
  let from = nameYearIn($(win + 'From'), nameLastFrom), to = nameYearIn($(win + 'To'), nameLastTo);
  if (first && (nameLastFrom === nameLastTo || from > to)) to = from;
  if (!first && to < from) from = to;
  putNameYears(from, to);
  if (from === nameLastFrom && to === nameLastTo) return;    // Already shown.
  nameLastFrom = from;
  nameLastTo = to;
  findName(false);
  updateNameList();
  showCompared();
  showBoth(false);
}

/** Put the years in the First Name window and in the list. */
function putNameYears(from, to) {
  for (const win of ['fn', 'nl', 'cp', 'bg']) {
    for (const [id, year] of [[win + 'From', from], [win + 'To', to]]) if ($(id).value !== String(year)) $(id).value = year;
  }
}

/** The names file has been read: let a window's boxes take its years. */
function setNameYearRange(win) {
  [nameLastFrom, nameLastTo] = currentNameYears();
  for (const id of [win + 'From', win + 'To']) {
    const n = $(id);
    n.min = nameIdx.firstYear;
    n.max = nameIdx.lastYear;
    n.disabled = false;
  }
  putNameYears(nameLastFrom, nameLastTo);
}

/** Show the name in the window on the map.  asked: the Show button (listPlace: a name chosen in the Least or Most popular
 *  list, which keeps the keyboard, and the state the list is for or NAME_ALL_STATES); otherwise a setting changed, which only matters once a name is shown. */
async function findName(asked, listPlace = null) {
  if (nameFilling || !nameIdx || (!asked && !namesOn)) return;
  const problem = await setName(asked ? $('fnText').value : nameTitle, $('fnGirls').checked ? NAME_GIRLS : NAME_BOYS,
    nameYearIn($('fnFrom'), nameLastFrom), nameYearIn($('fnTo'), nameLastTo), $('fnShow').selectedIndex, asked);
  if (problem === null) return;                              // A newer search came meanwhile.
  $('fnInfo').textContent = problem || await nameSummary();
  if (asked && !problem) {                                   // The map and the chart get the room, and the keyboard goes.
    document.activeElement?.blur();
    $('fnPanel').hidden = true;
  } else if (problem && listPlace !== null) showMessage('First Name', problem);
  if (!problem || !namesOn) showNameBar();                   // With nothing typed, the bar keeps the name on the map.
  if (!problem && asked) { if (listPlace === null) startNameChart(); else startListedChart(listPlace); }
}

/** The bar under the map while a name is shown: its summary, and the key of the shades. */
function showNameBar() {
  const bar = $('nameBar');
  bar.hidden = !namesOn;
  if (!namesOn) return;
  $('nbText').textContent = $('fnInfo').textContent;
  $('nbList').hidden = !nameListParked();
  $('nbOrigin').hidden = originNames().length === 0;
  showNameStar();
  const what = document.createElement('span');
  what.textContent = nameMeasureText() + ':';
  $('nbKey').replaceChildren(what, ...nameLegend.filter((l) => l.fill).map((l) => {
    const s = document.createElement('span'), box = document.createElement('i');
    box.style.background = l.fill;
    s.append(box, l.label);
    return s;
  }));
}

/** A name was shown: the windows that ask for one get it, in place of the name before it. */
function passNameOn(title) {
  if (toolWin && toolWin.button === ui.firstName) $('fnText').value = title;
  nameLastText = title;
  $('byName').value = $('cpA').value = $('bgName').value = title;
  $('cpB').value = '';
}

/** Look up the name(s) and shade the map.  Returns '' or why it cannot be shown (null: dropped for a newer search).  With fresh (Show,
 *  or a name tapped in a list) nothing of the name before stays: another name starts its chart anew, and one not in the file clears the map. */
async function setName(text, sex, y0, y1, show, fresh) {
  const asked = text.split(/[+,]/).map((t) => t.trim()).filter((t) => t.length > 0);
  if (asked.length === 0) return 'Type a first name.';
  let seq = ++nameSeq;
  const look = await namesRequest('lookup', { names: asked });
  if (seq !== nameSeq) return null;
  if (look.unknown.length && fresh) { clearNames(); seq = nameSeq; }
  if (look.unknown.length) return `Not in the names file: ${look.unknown.join(', ')}.  It has only names given to 5 or more babies in a state in one year.`;
  const res = await namesRequest('stats', { ids: look.ids, sex, y0, y1 });
  if (seq !== nameSeq || !toolWin || toolWin.button !== ui.firstName) return null;
  const another = fresh && (look.ids.length !== nameIds.length || look.ids.some((id) => !nameIds.includes(id)));
  nameIds = look.ids;
  nameTitle = look.spelled.join(' + ');
  if (another) {
    nameChart = [];
    nameChartFollows = nameChartListed = false;
    trendView.hover = -1;
    passNameOn(nameTitle);
  }
  nameSex = sex; nameYear0 = y0; nameYear1 = y1; nameShow = show;
  nameStats = res.stats;
  shadeStates();
  namesOn = true;
  hideMapTip();
  invalidate();
  for (const s of nameChart.slice()) {                        // The chart follows the name.
    const years = (await namesRequest('years', { ids: nameIds, sex: nameSex, state: s.state })).years;
    if (nameIds !== look.ids) return null;                  // A newer search takes over.
    s.years = years;
  }
  updateNameChart();
  invalidate();
  return '';
}

function nameValue(st, show = nameShow) { return show === NAME_RANK ? st.rank : show === NAME_COUNT ? st.count : (st.total > 0 ? st.count * 10000 / st.total : 0); }
function nameSexWord() { return nameSex === NAME_GIRLS ? 'girls' : 'boys'; }
function nameYearsText() { return String(nameYear0) + (nameYear1 > nameYear0 ? '-' + nameYear1 : ''); }
function nameMeasureText() { return nameShow === NAME_RANK ? 'Rank among ' + nameSexWord() : nameShow === NAME_COUNT ? 'Number of babies' : 'Babies per 10,000 ' + nameSexWord(); }
/** A number with N decimals, with commas. */
function nameNum(v, decimals) { return v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); }
/** A share with as many decimals as its size needs. */
function nameShareText(v) { return nameNum(v, v >= 10 ? 1 : 2); }
function namePer10000(st) { return st.total > 0 ? st.count * 10000 / st.total : 0; }

/** The highest value of each group: values (in order) split in up to groups parts of about the same size. */
function nameGroups(values, groups) {
  const tops = [];
  if (!values.length) return tops;
  for (let k = 1; k <= groups; k++) {
    const v = values[Math.max(0, Math.ceil(values.length * k / groups) - 1)];
    if (!tops.length || v > tops[tops.length - 1]) tops.push(v);
  }
  return tops;
}

/** nameFill and nameLegend from nameStats: the states on the map that have the name, in up to five groups of about the same size. */
function shadeStates() {
  const onMap = [...new Set(nameStateOf.filter((s) => s >= 0))];
  const values = onMap.filter((s) => nameStats[s].count > 0).map((s) => nameValue(nameStats[s])).sort((a, b) => a - b);
  const tops = nameGroups(values, NAME_SHADES.length), n = tops.length;
  const shadeOf = (group) => {
    // Spread over the shades; a rank is the other way round (1 is the darkest).
    const shade = n === 1 ? 2 : Math.round(group * (NAME_SHADES.length - 1) / (n - 1));
    return NAME_SHADES[nameShow === NAME_RANK ? NAME_SHADES.length - 1 - shade : shade];
  };
  nameFill = nameStateOf.map((s) => {
    if (s < 0 || nameStats[s].total === 0) return null;      // No data for this place.
    if (nameStats[s].count === 0) return NAME_TOO_FEW;
    const v = nameValue(nameStats[s]);
    return shadeOf(tops.findIndex((t) => v <= t));
  });
  nameVersion++;                                             // The map is drawn again with the new shades.
  const title = nameTitle.length > 40 ? nameTitle.slice(0, 39) + '...' : nameTitle;
  nameLegend = [{ label: `${title}, ${nameSexWord()}, ${nameYearsText()}`, fill: null }, { label: nameMeasureText(), fill: null }];
  const dec = nameShow !== NAME_SHARE ? 0 : values.length && values[values.length - 1] < 10 ? 2 : 1;
  const rows = [];
  for (let k = 0; k < n; k++) {
    const under = k === 0 ? -Infinity : tops[k - 1];
    const lo = nameNum(values.find((v) => v > under), dec), hi = nameNum(tops[k], dec);
    rows.push({ fill: shadeOf(k), label: lo === hi ? lo : `${lo} - ${hi}` });
  }
  if (nameShow !== NAME_RANK) rows.reverse();                 // The most popular first.
  nameLegend.push(...rows);
  if (onMap.some((s) => nameStats[s].total > 0 && nameStats[s].count === 0)) {
    nameLegend.push({ fill: NAME_TOO_FEW, label: 'Fewer than 5' + (nameYear1 > nameYear0 ? ' in every year' : '') });
  }
}

/** The window's text about the name shown: the whole country (every state in the file), and the top state. */
async function nameSummary() {
  const shown = nameStats.map((_, s) => s).filter((s) => nameStats[s].count > 0);
  if (!shown.length) {
    const other = (await namesRequest('stats', { ids: nameIds, sex: 1 - nameSex, y0: nameYear0, y1: nameYear1 })).stats.some((st) => st.count > 0);
    return `No state has 5 or more ${nameSexWord()} named ${nameTitle} in ${nameYear1 > nameYear0 ? 'any year of ' : ''}${nameYearsText()}.` +
      (other ? `  There are ${nameSex === NAME_GIRLS ? 'boys' : 'girls'} with the name.` : '  Try other years.');
  }
  let top, topText;
  if (nameShow === NAME_RANK) {
    top = shown.slice().sort((a, b) => nameStats[a].rank - nameStats[b].rank || namePer10000(nameStats[b]) - namePer10000(nameStats[a]))[0];
    topText = 'rank ' + nameNum(nameStats[top].rank, 0);
  } else if (nameShow === NAME_COUNT) {
    top = shown.slice().sort((a, b) => nameStats[b].count - nameStats[a].count)[0];
    topText = nameNum(nameStats[top].count, 0) + ' babies';
  } else {
    top = shown.slice().sort((a, b) => namePer10000(nameStats[b]) - namePer10000(nameStats[a]))[0];
    topText = nameShareText(namePer10000(nameStats[top])) + ' per 10,000';
  }
  let t = `${nameTitle}, ${nameSexWord()}, ${nameYearsText()}: ${nameNum(shown.reduce((s, i) => s + nameStats[i].count, 0), 0)} babies in ${shown.length} of the ` +
    `${nameStats.filter((st) => st.total > 0).length} states in the file. Highest: ${nameIdx.states[top]} (${topText}).`;
  const onMap = new Set(nameStateOf);
  const offMap = shown.filter((s) => !onMap.has(s)).map((s) => nameIdx.states[s]);
  if (offMap.length > 0 && offMap.length <= 6) t += `  Not on this map: ${offMap.join(', ')}.`;
  return t;
}

/** First Name ends: the map gets its own colors back and the chart closes. */
function clearNames() {
  closeNameChart();
  nameSeq++;
  if (!namesOn) return;
  namesOn = false;
  nameFill = null;
  nameVersion++;
  nameLegend = [];
  hideMapTip();
  clearTimeout(nameTapTimer);
  showNameBar();
  invalidate();
}

/** The figures of a state, for the box under the mouse (lines joined with \n). */
function nameTipText(state) {
  if (state < 0 || nameStats[state].total === 0) return 'No name data here';
  const st = nameStats[state];
  const what = `\n${nameTitle}, ${nameSexWord()}, ${nameYearsText()}`;
  if (st.count === 0) return `${nameIdx.states[state]}: fewer than 5 babies${nameYear1 > nameYear0 ? ' in every year' : ''}${what}`;
  return `${nameIdx.states[state]}: ${nameNum(st.count, 0)} babies, rank ${nameNum(st.rank, 0)}\n${nameShareText(namePer10000(st))} per 10,000 ${nameSexWord()}${what}`;
}

/** The state feature of the names layer at a Lat/Lon, or -1 (a state not in the names file counts as none). */
async function stateFeatureAt(lon, lat) {
  const f = (await request('polygonAt', { k: nameLayer, view: { kx: 1, ky: 1, ox: 0, oy: 0 }, x: lon, y: -lat })).feature;
  return f >= 0 && nameStateOf[f] >= 0 ? f : -1;
}

/** The feature of the names layer under map-frame position p, or -1. */
async function nameFeatureAt(p) {
  if (!isLayerInScale(nameLayer)) return -1;
  computeTransform(W, H);
  return (await request('polygonAt', { k: nameLayer, view: currentView(0, { x: 0, y: 0 }), x: p.x, y: p.y })).feature;
}

/** The mouse over the map while a name is shown: the box with the state's figures. */
function updateNameTip(p) {
  if (nameTipBusy) { nameTipNext = p; return; }
  nameTipBusy = true;
  const key = mapTipViewKey(), gen = mapTipGen;
  nameFeatureAt(p).then(async (f) => {
    const text = f < 0 ? '' : topOn ? await topTipText(nameStateOf[f]) : bothOn ? bothTipText(nameStateOf[f]) : namesOn ? nameTipText(nameStateOf[f]) : '';
    if (!(namesOn || topOn || bothOn) || gen !== mapTipGen || key !== mapTipViewKey() || dragging || rotating) return;
    if (f < 0) { if (mapTip) { mapTip = null; invalidate(); } return; }
    const s = fromFrame(p);
    if (mapTip && mapTip.text === text && mapTip.x === s.x && mapTip.y === s.y) return;
    mapTip = { text, x: s.x, y: s.y, key, lift: 12 * dpr, back: 'rgba(255,255,255,0.92)' };
    invalidate();
  }).catch(() => {}).finally(() => {
    nameTipBusy = false;
    if (nameTipNext) { const q = nameTipNext; nameTipNext = null; if (namesOn || topOn || bothOn) updateNameTip(q); }
  });
}

/** The line of a state for the chart, in the first color not in use; null if the name changed or First Name ended meanwhile. */
async function nameSeriesOf(state) {
  const ids = nameIds;                                       // A new list with each search.
  const features = nameStateOf.map((s, i) => (s === state ? i : -1)).filter((i) => i >= 0);
  const [years, parts] = await Promise.all([
    namesRequest('years', { ids: nameIds, sex: nameSex, state }).then((r) => r.years),
    request('featureParts', { k: nameLayer, features }).then((r) => r.parts),
  ]);
  return ids === nameIds && namesOn ? { state, slot: 0, years, parts } : null;
}

/** Show was pressed: the chart opens with the state at the center of the map (unless states were already clicked). */
function startNameChart() {
  if (nameChart.length > 0 && !nameChartFollows && !nameChartListed) return;
  nameChartFollows = true;
  nameChartListed = false;
  nameFollowedAt = '';
  followMapCenter();
}

/** A name was clicked in the Least or Most popular list: the chart shows the list's state (or NAME_ALL_STATES), so its count
 *  is the one in the list.  With that in the chart already, the chart stays as it is (the name changed in it). */
async function startListedChart(state) {
  if (nameChart.some((s) => s.state === state)) return;
  nameChartFollows = false;
  const ids = nameIds, f = await stateFeatureAt(centerLon, centerLat);
  if (ids !== nameIds || !namesOn) return;                   // Another name was chosen meanwhile.
  if (f >= 0 && nameStateOf[f] === state) {                  // The state at the center: as after Show.
    nameChart = [];
    startNameChart();
    return;
  }
  const s = await nameSeriesOf(state);
  if (!s) return;
  nameChart = [s];
  nameChartListed = true;
  openNameChart();
  updateNameChart();
}

function nameStateText(state) { return state === NAME_ALL_STATES ? 'All' : nameIdx.states[state]; }

/** The map moved, or a name was shown: the chart changes to the state now at the center of the map.
 *  Where there is no state (the sea, Canada) it keeps the last one. */
async function followMapCenter() {
  if (nameFollowing) return;                                 // It looks again at the center when it is done.
  nameFollowing = true;
  try {
    for (;;) {
      const at = `${centerLon},${centerLat},${nameSeq}`;
      if (!nameChartFollows || !namesOn || !data || at === nameFollowedAt || !isLayerInScale(nameLayer)) return;
      const f = await stateFeatureAt(centerLon, centerLat);
      if (!nameChartFollows || !namesOn) return;
      const state = f >= 0 ? nameStateOf[f] : NAME_ALL_STATES;
      if ((f >= 0 || (!nameChart.length && !$('fnChartPanel').hidden)) && !(nameChart.length === 1 && nameChart[0].state === state)) {     // An open chart is not left empty.
        const s = await nameSeriesOf(state);
        if (!s) continue;                                    // The name changed: again.
        if (!nameChartFollows) return;
        nameChart = [s];
        openNameChart();
        updateNameChart();
      }
      nameFollowedAt = at;
    }
  } finally {
    nameFollowing = false;
  }
}

/** A click on the map while a name is shown: the state there goes in the trend chart, or out of it. */
async function nameClick(p) {
  const f = await nameFeatureAt(p);
  if (f < 0 || nameStateOf[f] < 0 || !namesOn) return;
  const state = nameStateOf[f];
  const at = nameChart.findIndex((s) => s.state === state);
  const keepIt = nameChartFollows && nameChart.length === 1 && at === 0;
  nameChartFollows = nameChartListed = false;                // The states in the chart are now the ones clicked.
  let problem = '';
  if (keepIt) {
    // The state the chart opened with: a click keeps it there.
  } else if (at >= 0) {
    nameChart.splice(at, 1);
  } else if (nameChart.length >= NAME_MAX_SERIES) {
    problem = `The chart holds ${NAME_MAX_SERIES} states.  Tap one of them on the map to take it off, or Clear.`;
  } else {
    const s = await nameSeriesOf(state);
    if (!s || nameChart.length >= NAME_MAX_SERIES || nameChart.some((o) => o.state === state)) return;
    while (nameChart.some((o) => o.slot === s.slot)) s.slot++;
    nameChart.push(s);
  }
  if (nameChart.length > 0) openNameChart();
  updateNameChart();
  if (problem) $('fnChartInfo').textContent = problem;
}

function nameChartText() {
  if (nameChartFollows) return 'Follows the map. Tap states to compare.';
  return 'Tap states to add or remove. Gap: under 5.';
}

function openNameChart() {
  const panel = $('fnChartPanel');
  if (!panel.hidden) return;
  panel.hidden = false;
}

function closeNameChart() {
  $('fnChartPanel').hidden = true;
  nameChartFollows = false;           // Closed: it stays closed until the next Show.
  if (!nameChart.length && trendView.hover < 0) return;
  nameChart = [];                     // The outlines on the map go too.
  trendView.hover = -1;
  invalidate();
}

function updateNameChart() {
  if (!$('fnChartPanel').hidden) {
    $('fnChartInfo').textContent = nameChartText();
    drawNameChart();
  }
  invalidate();
}

/** The states in the chart, outlined in their colors on the map (with a white edge); Boys & Girls: its state, in black. */
function drawNameStates() {
  const shown = namesOn ? nameChart.map((s) => ({ parts: s.parts, color: NAME_SERIES_COLORS[s.slot] })) : bothOn && bothParts.length ? [{ parts: bothParts, color: NAME_INK }] : [];
  if (!shown.length || !isLayerInScale(nameLayer)) return;
  ctx.save();
  ctx.lineJoin = 'round';
  for (const s of shown) {
    ctx.beginPath();
    for (const part of s.parts) {
      for (let i = 0; i < part.length; i += 2) {
        const q = toScreen(part[i], part[i + 1]);
        if (i === 0) ctx.moveTo(q.x + dragOffset.x, q.y + dragOffset.y); else ctx.lineTo(q.x + dragOffset.x, q.y + dragOffset.y);
      }
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6 * dpr;
    ctx.stroke();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 3 * dpr;
    ctx.stroke();
  }
  ctx.restore();
}

/** The charts on the screen: what the drawing below needs to know of each.  series: {state, slot, years, title (Compare names: the line's
 *  name)}; y0, y1: the years in the pale band, and of the counts in the key; hover: the year under the mouse, or -1. */
const trendView = {
  canvas: $('fnChartCanvas'), emptyText: 'Tap a state on the map.', hover: -1,
  get open() { return !$('fnChartPanel').hidden; }, get series() { return nameChart; }, get show() { return nameShow; }, get y0() { return nameYear0; }, get y1() { return nameYear1; },
};
function seriesText(s) { return s.title ?? nameStateText(s.state); }
/** The same, short enough for the right edge of the chart. */
function seriesShortText(s) { const t = seriesText(s); return t.length > 14 ? t.slice(0, 13) + '…' : t; }
function seriesCount(s, y0, y1) { return s.years.slice(y0 - nameIdx.firstYear, y1 - nameIdx.firstYear + 1).reduce((sum, y) => sum + y.count, 0); }

/** The babies of a line in the chart's years ("<5": too few in every year to be in the file). */
function nameKeyCount(s, view = trendView) {
  const n = view.keyAll ? seriesCount(s, nameIdx.firstYear, nameIdx.lastYear) : seriesCount(s, view.y0, view.y1);      // keyAll: of every year (Birth year).
  return n > 0 ? nameNum(n, 0) : '<5';
}

/** The chart's frame: plot area (device pixels), scales and number format. */
function nameChartFrame(view, c, g, textH) {
  const y0 = nameIdx.firstYear, y1 = nameIdx.lastYear, u = dpr;
  const values = view.series.flatMap((s) => s.years.filter((st) => st.count > 0).map((st) => nameValue(st, view.show)));
  const isRank = view.show === NAME_RANK;
  const most = values.length ? Math.max(...values) : 1;
  // The key: each state with its babies in the years shown on the map, on a second line where they do not fit on one.
  const keys = [];
  let keyX = 0, keyLine = 0;
  for (const s of view.series) {
    const text = `${seriesText(s)} (${nameKeyCount(s, view)})`, w = 21 * u + g.measureText(text).width;
    if (keyX > 0 && keyX + w > c.width - 66 * u) { keyX = 0; keyLine++; }
    keys.push({ s, text, x: keyX, line: keyLine });
    keyX += w + 16 * u;
  }
  const keyH = (keyLine + 1) * textH;
  const rows = Math.max(2, Math.min(5, Math.floor((c.height - keyH - textH - 19 * u) / (textH * 1.5))));   // Fewer grid lines in a low window, so their numbers do not touch.
  let stepV = niceStep(most, rows);
  if (view.show !== NAME_SHARE) stepV = Math.max(1, stepV);
  const topV = Math.max(stepV, Math.ceil(most / stepV - 1e-9) * stepV);
  const dec = view.show !== NAME_SHARE || stepV >= 1 ? 0 : stepV >= 0.1 ? 1 : stepV >= 0.01 ? 2 : 3;
  const left = g.measureText(nameNum(topV, dec)).width + 14 * u;
  const top = keyH + 11 * u, right = Math.max(...['WW', ...view.series.map(seriesShortText)].map((s) => g.measureText(s).width)) + 18 * u, bottom = textH + 8 * u;
  const plot = { left, top, width: Math.max(10, c.width - left - right), height: Math.max(10, c.height - top - bottom) };
  plot.right = plot.left + plot.width; plot.bottom = plot.top + plot.height;
  return {
    plot, keys, y0, y1, topV, stepV, dec, isRank,
    px: (year) => plot.left + (year - y0) / Math.max(1, y1 - y0) * plot.width,
    py: (v) => (isRank ? plot.top + (v - 1) / Math.max(1, topV - 1) * plot.height : plot.bottom - v / topV * plot.height),
  };
}

function nameChartContext(c) {
  const g = c.getContext('2d');
  const fontPx = parseFloat(getComputedStyle(c).fontSize) || 13;
  g.font = `${fontPx * dpr}px ${getComputedStyle(c).fontFamily}`;
  g.textBaseline = 'top';
  return { g, textH: fontPx * 1.25 * dpr };
}

function drawNameChart(view = trendView) {
  const c = view.canvas;
  if (!view.open || !nameIdx) return;
  const d = window.devicePixelRatio || 1;
  c.width = Math.max(1, Math.round(c.clientWidth * d));
  c.height = Math.max(1, Math.round(c.clientHeight * d));
  const { g, textH } = nameChartContext(c), u = dpr;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  if (!view.series.length) {
    g.fillStyle = 'dimgray';
    g.fillText(view.emptyText, 10 * u, 10 * u);
    return;
  }
  const fr = nameChartFrame(view, c, g, textH), P = fr.plot;
  const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  // The key: a short line and the state, across the top.
  for (const k of fr.keys) {
    const kx = P.left + k.x, ky = 3 * u + k.line * textH;
    g.strokeStyle = NAME_SERIES_COLORS[k.s.slot];
    g.lineWidth = 3 * u;
    line(kx, ky + textH / 2, kx + 16 * u, ky + textH / 2);
    g.fillStyle = NAME_INK;
    g.fillText(k.text, kx + 21 * u, ky);
  }
  // The years searched (a band), the value lines and their labels, the year axis.
  const b0 = Math.max(P.left, fr.px(view.y0 - 0.5)), b1 = Math.min(P.right, fr.px(view.y1 + 0.5));
  if (view.y0 > fr.y0 || view.y1 < fr.y1) { g.fillStyle = '#F0F0F0'; g.fillRect(b0, P.top, Math.max(2 * u, b1 - b0), P.height); }
  g.lineWidth = 1;
  for (let k = 0; k <= Math.round(fr.topV / fr.stepV); k++) {
    const v = fr.isRank && k === 0 ? 1 : k * fr.stepV;
    if (fr.isRank && k > 0 && v <= 1) continue;
    const y = Math.round(fr.py(v)) + 0.5;
    g.strokeStyle = '#E7E7E7';
    line(P.left, y, P.right, y);
    const t = nameNum(v, fr.dec);
    g.fillStyle = '#666';
    g.fillText(t, P.left - 6 * u - g.measureText(t).width, y - textH / 2);
  }
  g.strokeStyle = '#C2C2C2';
  line(P.left, Math.round(P.bottom) + 0.5, P.right, Math.round(P.bottom) + 0.5);
  const yearStep = Math.max(1, niceStep(fr.y1 - fr.y0, Math.max(2, Math.floor(P.width / (g.measureText('0000').width * 2.5)))));
  for (let y = Math.ceil(fr.y0 / yearStep) * yearStep; y <= fr.y1; y += yearStep) {
    const x = Math.round(fr.px(y)) + 0.5;
    line(x, P.bottom, x, P.bottom + 4 * u);
    const t = String(y);
    g.fillStyle = '#666';
    g.fillText(t, x - g.measureText(t).width / 2, P.bottom + 5 * u);
  }
  // The lines, with a gap where the name has no figure (fewer than 5 that year).
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const s of view.series) {
    g.strokeStyle = g.fillStyle = NAME_SERIES_COLORS[s.slot];
    g.lineWidth = 2 * u;
    let run = [];
    for (let i = 0; i <= s.years.length; i++) {
      if (i < s.years.length && s.years[i].count > 0) { run.push([fr.px(fr.y0 + i), fr.py(nameValue(s.years[i], view.show))]); continue; }
      if (run.length > 1) { g.beginPath(); g.moveTo(run[0][0], run[0][1]); for (const q of run.slice(1)) g.lineTo(q[0], q[1]); g.stroke(); }
      if (run.length === 1) { g.beginPath(); g.arc(run[0][0], run[0][1], 2.5 * u, 0, 2 * Math.PI); g.fill(); }
      run = [];
    }
  }
  drawNameChartEnds(view, g, fr, textH);
  if (view.hover >= fr.y0 && view.hover <= fr.y1) drawNameChartYear(view, g, fr, c.width, textH);
}

/** The state at the right end of each line that reaches the last years, moved apart so they do not overlap. */
function drawNameChartEnds(view, g, fr, textH) {
  const u = dpr, P = fr.plot, ends = [];
  for (const s of view.series) {
    let last = -1;
    for (let i = s.years.length - 1; i >= 0; i--) if (s.years[i].count > 0) { last = i; break; }
    if (last >= 0 && last >= s.years.length - 3) ends.push({ s, y: fr.py(nameValue(s.years[last], view.show)) - textH / 2 });
  }
  if (!ends.length) return;
  ends.sort((a, b) => a.y - b.y);
  const gap = textH * 0.9, ys = ends.map((e) => e.y);
  for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap);
  ys[ys.length - 1] = Math.min(ys[ys.length - 1], P.bottom - textH * 0.6);
  for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - gap);
  ends.forEach((e, i) => {
    g.fillStyle = NAME_SERIES_COLORS[e.s.slot];
    g.beginPath(); g.arc(P.right + 6.5 * u, ys[i] + textH / 2, 2.5 * u, 0, 2 * Math.PI); g.fill();
    g.fillStyle = NAME_INK;
    g.fillText(seriesShortText(e.s), P.right + 11 * u, ys[i]);
  });
}

/** The mouse on the chart: a line at its year, a dot on each line, and the year's figures in a box. */
function drawNameChartYear(view, g, fr, width, textH) {
  const u = dpr, P = fr.plot, hx = Math.round(fr.px(view.hover)) + 0.5;
  g.strokeStyle = 'rgb(120,120,120)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(hx, P.top); g.lineTo(hx, P.bottom); g.stroke();
  const rows = [{ text: String(view.hover), slot: -1 }];
  for (const s of view.series) {
    const st = s.years[view.hover - nameIdx.firstYear];
    let t = seriesText(s) + '  ';
    if (st.total === 0) t += 'no data';
    else if (st.count === 0) t += 'fewer than 5';
    else {
      t += view.show === NAME_SHARE ? nameShareText(namePer10000(st)) : nameNum(nameValue(st, view.show), 0);
      const cy = fr.py(nameValue(st, view.show));
      g.fillStyle = '#fff'; g.beginPath(); g.arc(hx, cy, 6 * u, 0, 2 * Math.PI); g.fill();
      g.fillStyle = NAME_SERIES_COLORS[s.slot]; g.beginPath(); g.arc(hx, cy, 4 * u, 0, 2 * Math.PI); g.fill();
    }
    rows.push({ text: t, slot: s.slot });
  }
  const note = view.yearNote ? view.yearNote(view.hover - nameIdx.firstYear) : '';
  if (note) rows.push({ text: note, slot: -1 });
  const w = Math.max(...rows.map((r) => g.measureText(r.text).width)) + 26 * u, h = rows.length * textH * 1.1 + 8 * u;
  const bx = hx + 10 * u + w <= width ? hx + 10 * u : Math.max(0, hx - 10 * u - w), by = P.top + 2 * u;
  g.fillStyle = 'rgba(255,255,255,0.94)';
  g.fillRect(bx, by, w, h);
  g.strokeStyle = 'rgb(150,150,150)';
  g.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.round(w), Math.round(h));
  rows.forEach((r, i) => {
    const ry = by + 4 * u + i * textH * 1.1;
    if (r.slot >= 0) {
      g.strokeStyle = NAME_SERIES_COLORS[r.slot];
      g.lineWidth = 3 * u;
      g.beginPath(); g.moveTo(bx + 6 * u, ry + textH / 2); g.lineTo(bx + 16 * u, ry + textH / 2); g.stroke();
      g.lineWidth = 1;
    }
    g.fillStyle = NAME_INK;
    g.fillText(r.text, bx + (r.slot >= 0 ? 20 : 6) * u, ry);
  });
}

function nameChartPointer(view, e) {
  if (!view.series.length || !nameIdx) return;
  const c = view.canvas, r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const { g, textH } = nameChartContext(c);
  const fr = nameChartFrame(view, c, g, textH), x = (e.clientX - r.left) * d, span = fr.y1 - fr.y0;
  const year = x < fr.plot.left - 4 * dpr || x > fr.plot.right + 4 * dpr ? -1
    : fr.y0 + Math.max(0, Math.min(span, Math.round((x - fr.plot.left) / fr.plot.width * span)));
  if (year === view.hover) return;
  view.hover = year;
  drawNameChart(view);
}

/** Save CSV: every year of each state in the chart, as a download. */
function saveNameCsv() {
  if (!nameChart.length) return;
  let s = 'Name,Sex,State,Year,Babies,Per_10000,Rank\r\n';
  const q = (t) => (/[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
  for (const ser of nameChart) {
    ser.years.forEach((st, i) => {
      s += `${q(nameTitle)},${nameSex === NAME_GIRLS ? 'F' : 'M'},${nameStateText(ser.state)},${nameIdx.firstYear + i}`;
      s += st.count === 0 ? ',,,\r\n' : `,${st.count},${namePer10000(st).toFixed(4)},${st.rank}\r\n`;
    });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([s], { type: 'text/csv' }));
  a.download = 'DrawMap_FirstName.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

ui.firstName.onclick = () => openFirstName();
$('fnGo').onclick = (e) => { e.preventDefault(); findName(true); };
$('fnPanel').addEventListener('keydown', (e) => {            // Enter anywhere in the window is Show (on a button it presses that button).
  if (e.key !== 'Enter' || e.target.closest('button') || $('fnGo').disabled) return;
  e.preventDefault();
  if (e.target.type === 'number') nameYearChanged('fn', e.target.id === 'fnFrom');      // A year just typed counts.
  findName(true);
});
$('nbList').onclick = () => { if (nameListParked()) unparkNameList(); };

// ---- Origin: where the name on the map comes from, and its history ----
// Read from Wikipedia's article about the name, or when it has none from the name's entry in Wiktionary.  Nothing is
// asked for until Origin is tapped; then only the name is sent.
const ORIGIN_MAX_NAMES = 4;             // Of names joined with +: the first ones.
const ORIGIN_MAX_SECTION = 3000;        // Characters shown of one section; the link has the rest.
const ORIGIN_SHORT = 300;               // A Wikipedia text shorter than this gets the Wiktionary entry too.
const originFound = new Map();          // name -> what was found, for this visit.
let originSeq = 0;

/** A page's text from the wiki at site ('wikipedia', 'wiktionary'). */
async function wikiPages(site, params) {
  const url = `https://en.${site}.org/w/api.php?` + new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1', explaintext: '1', origin: '*', ...params });
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try {
    const r = await fetch(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error(r.status === 429 ? 'busy' : 'HTTP ' + r.status);
    const q = (await r.json()).query || {};
    return { pages: q.pages || [], moved: new Map([...(q.normalized || []), ...(q.redirects || [])].map((m) => [m.from, m.to])) };
  } finally { clearTimeout(timer); }
}

/** An extract as [{ head, level, text }]; the part before the first heading has head ''. */
function wikiSections(extract) {
  const out = [{ head: '', level: 1, lines: [] }];
  for (const line of extract.split('\n')) {
    const m = /^(=+) *(.*?) *\1$/.exec(line.trim());
    if (m) out.push({ head: m[2], level: m[1].length, lines: [] });
    else if (line.trim()) out[out.length - 1].lines.push(line.trim());
  }
  return out.map((s) => {
    // Take out what is left of a pronunciation, "(; Hebrew", and a last line that only leads to a list of people.
    while (s.lines.length && /:$/.test(s.lines[s.lines.length - 1])) s.lines.pop();
    let text = s.lines.join('\n').replace(/\( *[,;] */g, '(').replace(/ ?\(\s*\)/g, '');
    if (text.length > ORIGIN_MAX_SECTION) text = text.slice(0, text.lastIndexOf(' ', ORIGIN_MAX_SECTION)) + ' ...';
    return { head: s.head, level: s.level, text };
  });
}

const ORIGIN_HEADS = /etymolog|origin|histor|meaning|derivation|background|usage|popularity|cultural influence/i;
const GIVEN_NAME = /\b(given|first|personal|christian|(fe)?male|feminine|masculine|unisex|boy'?s|girl'?s)\b[^.\n]{0,40}\bnames?\b/i;

/** What the wikis tell about a name: [{ parts: [{ head, text }], title, url, site }], empty when neither tells. */
async function findOrigin(name, variants = true) {
  if (originFound.has(name)) return originFound.get(name);
  const found = [];
  const asked = [`${name} (given name)`, `${name} (name)`, name];
  const w = await wikiPages('wikipedia', { titles: asked.join('|'), prop: 'extracts|description|pageprops', ppprop: 'disambiguation', exintro: '1', exlimit: '3' });
  for (const t of asked) {
    let to = t;
    for (let i = 0; i < 3 && w.moved.has(to); i++) to = w.moved.get(to);
    const p = w.pages.find((x) => x.title === to);
    if (!p || p.missing || p.pageprops || !p.extract) continue;                              // Not there, or a list of what the word can mean.
    if (!GIVEN_NAME.test((p.description || '') + '\n' + p.extract.slice(0, 400)) && !/^name list$/i.test(p.description || '')) continue;    // Brooklyn the place.
    const full = (await wikiPages('wikipedia', { titles: p.title, prop: 'extracts' })).pages[0];
    const parts = [];
    let under = 0;                                           // The level of the section being taken: what is below it goes along.
    wikiSections((full && full.extract) || p.extract).forEach((s, i) => {
      if (s.level <= under) under = 0;
      if (!under && i > 0 && s.level === 2 && ORIGIN_HEADS.test(s.head)) under = s.level;
      if ((i === 0 || under) && s.text) parts.push({ head: s.head, text: s.text });
    });
    if (parts.length) found.push(originSource('Wikipedia', p.title, parts));
    break;
  }
  let same = '';                                             // The main spelling, when the entry only names that.
  if (!found.length || found[0].parts.reduce((n, p) => n + p.text.length, 0) < ORIGIN_SHORT) {
    const p = (await wikiPages('wiktionary', { titles: name, prop: 'extracts' })).pages[0];
    const parts = [];
    let english = false, etym = '';
    for (const s of wikiSections((p && p.extract) || '')) {
      if (s.level === 2) { english = s.head === 'English'; etym = ''; }
      else if (english && /^Etymology/.test(s.head)) etym = s.text;
      else if (english && s.head === 'Proper noun') {
        const variant = /\b(?:spelling|form|variant) of (?:the (?:given )?name )?([A-Z][\p{L}'-]+)/u.exec(s.text);
        if (!GIVEN_NAME.test(s.text) && !variant) continue;
        if (etym) parts.push({ head: 'Etymology', text: etym });
        parts.push({ head: 'Meaning', text: s.text });
        if (variant && !same) same = variant[1];
        etym = '';
      }
    }
    if (parts.length) found.push(originSource('Wiktionary', p.title, parts));
  }
  if (same && same !== name && variants && !found.some((f) => f.site === 'Wikipedia')) found.push(...await findOrigin(same, false));
  if (variants) originFound.set(name, found);
  return found;
}

function originSource(site, title, parts) {
  return { site, title, parts, url: `https://en.${site.toLowerCase()}.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}` };
}
/** The names on the map that can be looked up: not Mar* or *lyn. */
function originNames() { return nameTitle.split(' + ').filter((n) => n && !n.includes('*')); }

$('nbOrigin').onclick = async () => {
  const names = originNames().slice(0, ORIGIN_MAX_NAMES), seq = ++originSeq, box = $('originText');
  const add = (tag, text, cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; box.append(e); return e; };
  $('originTitle').textContent = 'Origin of ' + names.join(', ');
  box.replaceChildren();
  add('p', 'Looking it up...');
  $('originDlg').showModal();
  box.scrollTop = 0;
  const results = [];
  for (const n of names) {                                   // One after another: Wikipedia turns away many questions at once.
    try { results.push({ n, found: await findOrigin(n) }); } catch (err) { results.push({ n, err }); }
    if (seq !== originSeq) return;                           // Closed, or another name.
  }
  box.replaceChildren();
  for (const { n, found, err } of results) {
    if (names.length > 1) add('h3', n);
    if (err) add('p', err.message === 'busy' ? 'Wikipedia is busy.  Wait a few seconds and tap Origin again.' : 'Wikipedia cannot be reached.  Origin needs an internet connection.');
    else if (!found.length) add('p', `Neither Wikipedia nor Wiktionary tells where the name ${n} comes from.  Newer and rarer names, and unusual spellings, often are not there: try a more common spelling.`);
    else for (const f of found) {
      for (const p of f.parts) { if (p.head) add('h3', p.head); add('p', p.text); }
      const from = add('p', 'From ', 'note'), a = document.createElement('a');
      a.href = f.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = `${f.site}: ${f.title}`;
      from.append(a, ' (license CC BY-SA 4.0), shortened.');
    }
  }
  box.scrollTop = 0;
};
$('originDlg').addEventListener('close', () => { originSeq++; });
$('fnGirls').onchange = $('fnBoys').onchange = () => findName(false);
$('fnShow').onchange = () => findName(false);
for (const win of ['fn', 'nl', 'cp', 'bg']) {
  $(win + 'From').oninput = () => nameYearTyped(win, true);
  $(win + 'To').oninput = () => nameYearTyped(win, false);
  $(win + 'From').onchange = () => nameYearChanged(win, true);
  $(win + 'To').onchange = () => nameYearChanged(win, false);
}
$('fnCancel').onclick = closeToolWin;
$('fnClose').onclick = closeToolWin;
$('fnChartCanvas').addEventListener('pointermove', (e) => nameChartPointer(trendView, e));
$('fnChartCanvas').addEventListener('pointerdown', (e) => nameChartPointer(trendView, e));
$('fnChartCanvas').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && trendView.hover >= 0) { trendView.hover = -1; drawNameChart(); } });
$('fnChartClear').onclick = () => { nameChartFollows = false; nameChart = []; trendView.hover = -1; updateNameChart(); };
$('fnChartSave').onclick = saveNameCsv;
$('fnChartCancel').onclick = () => { closeNameChart(); canvas.focus(); };
new ResizeObserver(() => drawNameChart()).observe($('fnChartCanvas'));

// ======================================================================================
// The three buttons on the map, at its upper left corner (as MainForm.NameButtons.vb in DrawMapPC_Names):
//
//   Name            The First Name window (above).
//   Least popular   A list of every name with its number of babies, the fewest first.
//   Most popular    The same list, the most first.
//
//   The lists use the years of the First Name window (2000 to 2025 until they are changed) and change
//   with them.  They start with the state at the center of the map (All, the states added together,
//   where there is none); the box at the top picks another.  Name above the list sorts it by name, A-Z,
//   and Z-A when clicked again; Count sorts it by the counts, and the other way round when
//   clicked again.  Opening the list again, or changing between Least and Most popular, starts with that list's own order.  Equal counts are in A-Z order.  A name is
//   in the file only for the states and years in which 5 or more babies got it, so the counts leave
//   out the smaller ones.  A tap on a name shows it on the map with its trend
//   chart, through the First Name window.  Choosing the same button again, Cancel or Esc closes the
//   list; First Name stays as it is.  Only the rows in sight are in the page: a list can have
//   tens of thousands.
//
//   Rising / Falling is the same list of the names that went up, or down, the most from the first of the years to the last:
//   each name's babies in the two years, and the change in babies per 10,000 of that sex, by which the list is sorted (big and
//   small states, and years with more or fewer births, compare fairly).  <5: too few to be in the file, counted as none.
const LIST_ROW_PX = 40;             // High enough for a finger.
let nameListMost = false;           // The open list shows the most popular first (Rising / Falling: the names that rose).
let nameListMoves = false;          // The open list is Rising / Falling.
let nameListPart = false;           // The open list is Starts / Ends with.
let nameListNews = false;           // The open list is New / Vanished (nameListMost: New).
let nameListRows = [];              // [{name, count}], in the order shown; Rising / Falling: {name, from, to, change}; New / Vanished: {name, year, count}.
let nameListSort = 0;               // 0 = by count, 2 = by count the other way round, 1 = by name A-Z, -1 = Z-A.
let nameListAt = -1;                // The row chosen, or -1.
let nameListSeq = 0;                // Raised with each filling (and on closing), so an older answer is dropped.

function nameListOpen() { return !$('nlPanel').hidden; }

/** The years to list, within the names file's. */
function currentNameYears() {
  return [nameLastFrom, nameLastTo].map((y) => Math.max(nameIdx.firstYear, Math.min(nameIdx.lastYear, y)));
}

/** On a phone the list covers the map, so a tap on a name puts it away ("parked"); List, or its button, brings it back as it was. */
function nameListParked() { return nameListOpen() && $('nlPanel').classList.contains('parked'); }
function parkNameList() { if (nameListOpen() && smallScreen()) { $('nlPanel').classList.add('parked'); showNameBar(); } }
function unparkNameList() {
  $('nlPanel').classList.remove('parked');
  $('fnPanel').hidden = true;
  closeCompare(); closeBirth();
  drawNameList();
  showNameBar();
}

async function showNameList(most, moves = false, part = false, news = false) {
  if (!data || nameLayer < 0) return;
  if (nameListOpen()) {
    const parked = nameListParked();
    if (nameListMoves === moves && nameListPart === part && nameListNews === news && (moves || part || news || nameListMost === most)) { if (parked) unparkNameList(); else closeNameList(); return; }  // The same button again closes the list.
    if (parked) unparkNameList();
    nameListMost = most;
    nameListMoves = moves;
    nameListPart = part;
    nameListNews = news;
    nameListSort = 0;
    showNameListTitle();
    if (part) $('nlStart').focus();
    await updateNameList();
    return;
  }
  closeCompare(); closeBirth();
  if (toolWin && toolWin.button === ui.firstName) { if (namesOn) $('fnPanel').hidden = true; else closeToolWin(); }
  nameListMost = most;
  nameListMoves = moves;
  nameListPart = part;
  nameListNews = news;
  nameListSort = 0;
  showNameListTitle();
  nameListRows = [];
  nameListAt = -1;
  const panel = $('nlPanel'), place = $('nlPlace'), seq = ++nameListSeq;
  $(nameSex === NAME_GIRLS ? 'nlGirls' : 'nlBoys').checked = true;
  place.replaceChildren();
  place.disabled = $('nlFrom').disabled = $('nlTo').disabled = true;
  $('nlFrom').value = nameLastFrom;
  $('nlTo').value = nameLastTo;
  $('nlInfo').textContent = 'Reading the names file...';
  panel.classList.remove('parked');
  $('nlFind').value = '';
  panel.hidden = false;
  showListButtons();
  drawNameList();
  $(part ? 'nlStart' : 'nlList').focus();
  if (!(await readNames())) { if (seq === nameListSeq) closeNameList(); return; }
  if (seq !== nameListSeq) return;                           // Closed meanwhile.
  const f = await stateFeatureAt(centerLon, centerLat);
  if (seq !== nameListSeq) return;
  place.append(...['All', ...nameIdx.states].map((t) => new Option(t, t)));
  place.selectedIndex = f >= 0 ? nameStateOf[f] + 1 : 0;     // The state at the center of the map, or All where there is none.
  place.disabled = false;
  setNameYearRange('nl');
  await updateNameList();
}

function showNameListTitle() {
  $('nlTitle').textContent = nameListPart ? 'Starts / Ends with' : nameListNews ? (nameListMost ? 'New names' : 'Vanished names') : nameListMoves ? (nameListMost ? 'Rising names' : 'Falling names') : nameListMost ? 'Most popular names' : 'Least popular names';
  showListButtons();
  $('nlPanel').classList.toggle('moves', nameListMoves || nameListNews);     // Wider, with more columns.
  $('nlPanel').classList.toggle('part', nameListPart);
  $('nlPart').hidden = $('nlGo').hidden = !nameListPart;
  $('nlDirs').hidden = $('nlYear1').hidden = !nameListMoves && !nameListNews;
  $('nlYear0').hidden = !nameListMoves;
  $('nlRisingText').textContent = nameListNews ? 'New' : 'Rising';
  $('nlFallingText').textContent = nameListNews ? 'Vanished' : 'Falling';
  $(nameListMost ? 'nlRising' : 'nlFalling').checked = true;
  $('nlByCount').title = nameListNews ? 'Sort by the babies in all the years of the file; again to reverse' : nameListMoves ? 'Sort by the change in babies per 10,000 of that sex; again to reverse' : 'Sort by the number of babies; again to reverse';
  showNameListSort();
}

/** The button of the open list is down. */
function showListButtons() {
  const open = nameListOpen();
  ui.least.setAttribute('aria-pressed', String(open && !nameListMoves && !nameListPart && !nameListNews && !nameListMost));
  ui.most.setAttribute('aria-pressed', String(open && !nameListMoves && !nameListPart && !nameListNews && nameListMost));
  ui.moves.setAttribute('aria-pressed', String(open && nameListMoves));
  ui.part.setAttribute('aria-pressed', String(open && nameListPart));
  ui.news.setAttribute('aria-pressed', String(open && nameListNews));
}

/** Rising or Falling (New or Vanished) was chosen. */
function chooseMoves(rising) {
  nameListMost = rising;
  nameListSort = 0;
  showNameListTitle();
  return updateNameList();
}

/** The arrow is on the button the list is sorted by: up = A-Z or the fewest first, down = Z-A or the most first. */
function showNameListSort() {
  $('nlByName').textContent = 'Name' + (nameListSort === 1 ? ' ▲' : nameListSort === -1 ? ' ▼' : '');
  const biggestFirst = nameListMoves || nameListNews ? nameListSort === 0 : nameListMostFirst();
  $('nlByCount').textContent = (nameListMoves ? 'Change' : nameListNews ? 'Babies' : 'Count') + (Math.abs(nameListSort) === 1 ? '' : biggestFirst ? ' ▼' : ' ▲');
}

/** By count: the most first? */
function nameListMostFirst() { return nameListMost !== (nameListSort === 2); }

/** Name or Count was clicked: the new nameListSort. */
function sortNameList(sort) {
  nameListSort = sort;
  showNameListSort();
  return updateNameList();
}

function closeNameList() {
  if (!nameListOpen()) return false;
  nameListSeq++;
  $('nlPanel').hidden = true;
  showNameBar();
  showListButtons();
  canvas.focus();
  return true;
}

/** Fill the list for its state, girls or boys, and the current years (nothing if it is not open). */
async function updateNameList() {
  const place = $('nlPlace');
  if (!nameListOpen() || !nameIdx || place.disabled) return;
  const [y0, y1] = currentNameYears(), seq = ++nameListSeq;
  if (nameListMoves) { await updateMoves(place.selectedIndex - 1, y0, y1, seq); return; }
  if (nameListNews) { await updateNews(place.selectedIndex - 1, y0, y1, seq); return; }
  const part = nameListPart ? { start: partText('nlStart'), end: partText('nlEnd') } : undefined, none = nameListPart && !part.start && !part.end;
  $('nlGo').disabled = true;                                 // Until the list is there.
  const r = none ? { names: [] } : await namesRequest('totals', { state: place.selectedIndex - 1, sex: $('nlGirls').checked ? NAME_GIRLS : NAME_BOYS, y0, y1, most: nameListMostFirst(), sort: nameListSort === 2 ? 0 : nameListSort, part });
  if (seq !== nameListSeq) return;
  nameListRows = r.names.map((name, i) => ({ name, count: r.counts[i] }));
  nameListAt = -1;
  $('nlList').scrollTop = 0;
  drawNameList();
  $('nlGo').disabled = !nameListRows.length;
  $('nlInfo').textContent = none ? 'Type the first or the last letters.' : `${y0 === y1 ? y0 : `${y0} to ${y1}`}: ${nameNum(nameListRows.length, 0)} ${part && nameListRows.length === 1 ? 'name' : 'names'}`
    + (part ? partBabies(r) : '');
}

/** The letters typed in a box of Starts / Ends with. */
function partText(id) { return $(id).value.replace(/[^\p{L}]/gu, ''); }

/** The babies with the names listed, and their share of that sex. */
function partBabies(r) {
  const n = r.counts.reduce((sum, c) => sum + c, 0), share = r.total > 0 ? n * 100 / r.total : 0;
  return n === 0 ? '' : `\n${nameNum(n, 0)} babies, ${share < 0.01 ? 'under 0.01' : nameShareText(share)}% of the ${$('nlGirls').checked ? 'girls' : 'boys'}`;
}

/** Show: all the names listed on the map, added together as if they were one name. */
function showListedPart() {
  if (!nameListPart || $('nlGo').disabled) return;
  nameListAt = -1;
  drawNameList();
  return showListedName(partTitle());
}
function partTitle() {
  const s = partText('nlStart');
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() + '*' + partText('nlEnd').toLowerCase();
}

/** Fill the Rising / Falling list. */
async function updateMoves(state, y0, y1, seq) {
  const sex = $('nlGirls').checked ? NAME_GIRLS : NAME_BOYS;
  const r = y0 < y1 ? await namesRequest('moves', { state, sex, y0, y1, rising: nameListMost, sort: nameListSort }) : { names: [] };
  if (seq !== nameListSeq) return;
  nameListRows = r.names.map((name, i) => ({ name, from: r.from[i], to: r.to[i], change: r.changes[i] }));
  nameListAt = -1;
  $('nlList').scrollTop = 0;
  $('nlYear0').textContent = y0;
  $('nlYear1').textContent = y1;
  drawNameList();
  $('nlInfo').textContent = y0 < y1 ? `${nameNum(nameListRows.length, 0)} names ${nameListMost ? 'rose' : 'fell'}, per 10,000 ${sex === NAME_GIRLS ? 'girls' : 'boys'}` : 'Choose two different years.';
}

/** Fill the New / Vanished list. */
async function updateNews(state, y0, y1, seq) {
  const r = await namesRequest('news', { state, sex: $('nlGirls').checked ? NAME_GIRLS : NAME_BOYS, y0, y1, isNew: nameListMost, sort: nameListSort });
  if (seq !== nameListSeq) return;
  nameListRows = r.names.map((name, i) => ({ name, year: r.years[i], count: r.counts[i] }));
  nameListAt = -1;
  $('nlList').scrollTop = 0;
  $('nlYear1').textContent = nameListMost ? 'First' : 'Last';
  drawNameList();
  $('nlInfo').textContent = `${y0 === y1 ? y0 : `${y0} to ${y1}`}: ${nameNum(nameListRows.length, 0)} ${nameListMost ? 'new' : 'vanished'} ${nameListRows.length === 1 ? 'name' : 'names'}\n` +
    'Babies: all years.  Under 5 in a state: not in the file.';
}

/** The figures of a row of the list, from left to right. */
function listFigures(r) {
  if (r.year !== undefined) return [String(r.year), nameNum(r.count, 0)];
  if (r.change === undefined) return [nameNum(r.count, 0)];
  const few = (n) => (n > 0 ? nameNum(n, 0) : '<5');
  return [few(r.from), few(r.to), (r.change < 0 ? '−' : '+') + nameShareText(Math.abs(r.change))];
}

/** Put the rows in sight in the page. */
function drawNameList() {
  const box = $('nlList'), rows = $('nlRows');
  rows.style.height = nameListRows.length * LIST_ROW_PX + 'px';
  if (!box.clientHeight) return;                             // Parked.
  const first = Math.max(0, Math.floor(box.scrollTop / LIST_ROW_PX) - 12);     // More than in sight: a flick scrolls fast.
  const last = Math.min(nameListRows.length, first + Math.ceil(box.clientHeight / LIST_ROW_PX) + 24);
  const out = [];
  for (let i = first; i < last; i++) {
    const row = document.createElement('div');
    row.className = 'nlRow' + (i === nameListAt ? ' selected' : '');
    row.id = 'nlRow' + i;
    row.dataset.i = i;
    row.style.top = i * LIST_ROW_PX + 'px';
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(i === nameListAt));
    row.setAttribute('aria-posinset', i + 1);
    row.setAttribute('aria-setsize', nameListRows.length);
    const star = Object.assign(document.createElement('button'), { type: 'button', className: 'star', tabIndex: -1 }), name = document.createElement('span');
    setStar(star, nameListRows[i].name, $('nlGirls').checked ? NAME_GIRLS : NAME_BOYS);
    name.append(star, nameListRows[i].name);
    row.append(name,
      ...listFigures(nameListRows[i]).map((t) => Object.assign(document.createElement('span'), { textContent: t })));
    out.push(row);
  }
  rows.replaceChildren(...out);
  if (nameListAt >= first && nameListAt < last) box.setAttribute('aria-activedescendant', 'nlRow' + nameListAt);
  else box.removeAttribute('aria-activedescendant');
}

/** Row i was tapped: show its name on the map. */
function chooseListedName(i) {
  if (!nameListRows.length) return;
  nameListAt = Math.max(0, Math.min(nameListRows.length - 1, i));
  drawNameList();
  document.activeElement?.blur();
  showListedName(nameListRows[nameListAt].name);
}

/** Go to: scroll to the first name in the list that starts with the letters typed, and mark it. */
function findListedName() {
  const t = $('nlFind').value.trim().toUpperCase();
  if (!t) { $('nlFind').classList.remove('none'); return -1; }
  const i = nameListRows.findIndex((r) => r.name.toUpperCase().startsWith(t));
  if (i >= 0) { nameListAt = i; $('nlList').scrollTop = i * LIST_ROW_PX; drawNameList(); }
  $('nlFind').classList.toggle('none', i < 0);
  return i;
}

/** Put the name in the First Name window (opened if need be) and show it.  The list makes room for the map. */
async function showListedName(name) {
  if (!toolWin || toolWin.button !== ui.firstName) {
    await openFirstName(true);                                   // At once: the names were read for the list.
    if (!toolWin || toolWin.button !== ui.firstName) return;
    if (nameListAt < 0 ? name !== partTitle() : nameListRows[nameListAt].name !== name) return;    // Another row was chosen meanwhile.
  }
  $('fnText').value = name;
  $($('nlGirls').checked ? 'fnGirls' : 'fnBoys').checked = true;
  parkNameList();
  await findName(true, $('nlPlace').selectedIndex > 0 ? $('nlPlace').selectedIndex - 1 : NAME_ALL_STATES);
}

ui.least.onclick = () => showNameList(false);
ui.most.onclick = () => showNameList(true);
$('nlRising').onchange = $('nlFalling').onchange = () => chooseMoves($('nlRising').checked);
$('nlPlace').onchange = updateNameList;
$('nlGirls').onchange = $('nlBoys').onchange = updateNameList;
ui.moves.onclick = () => { showNameList(true, true); };
ui.part.onclick = () => { showNameList(true, false, true); };
ui.news.onclick = () => { showNameList(true, false, false, true); };
$('nlStart').oninput = $('nlEnd').oninput = updateNameList;
$('nlGo').onclick = showListedPart;
$('nlPanel').addEventListener('keydown', (e) => {            // Enter is Show in Starts / Ends with (on a button or in an open list it is theirs).
  if (e.key === 'Enter' && nameListPart && !e.target.closest('button, select, #nlFind')) { e.preventDefault(); document.activeElement?.blur(); showListedPart(); }
});
$('nlByName').onclick = () => sortNameList(nameListSort === 1 ? -1 : 1);
$('nlByCount').onclick = () => sortNameList(nameListSort === 0 ? 2 : 0);
$('nlCancel').onclick = $('nlClose').onclick = closeNameList;
$('nlFind').oninput = findListedName;
$('nlFind').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const i = findListedName(); if (i >= 0) chooseListedName(i); } };
$('nlList').addEventListener('scroll', drawNameList);
$('nlRows').addEventListener('click', (e) => {
  const row = e.target.closest('.nlRow');
  if (row && e.target.closest('.star')) {                    // The star: in Favorites, or out of them.
    const name = nameListRows[Number(row.dataset.i)].name, sex = $('nlGirls').checked ? NAME_GIRLS : NAME_BOYS;
    setFavorite(name, sex, !isFavorite(name, sex));
  } else if (row) { chooseListedName(Number(row.dataset.i)); } });
new ResizeObserver(() => { if (nameListOpen()) drawNameList(); }).observe($('nlList'));

// ======================================================================================
// Compare names: two girls' or two boys' names in one chart (as MainForm.NamesCompare.vb).
//   Type two names (spellings joined with + are added together) and press Compare: the chart has a line for each, and
//   the key each name's babies in the years chosen.  The state is the one at the center of the map at first (All where there
//   is none).  Girls or Boys and the state change the chart at once; so do the years, which are the same as in the First
//   Name window and in the lists.  The map does not change.  The same button again, Cancel or Esc closes the window.
let compareAsked = null;            // The names Compare was pressed for: [text, text].
let compareSeq = 0;                 // Raised with each search and on closing, so an older answer is dropped.
const compareView = {
  canvas: $('cpCanvas'), emptyText: 'Type two names and press Compare.', hover: -1, series: [], show: NAME_COUNT,
  get open() { return compareOpen(); }, get y0() { return currentNameYears()[0]; }, get y1() { return currentNameYears()[1]; },
};

function compareOpen() { return !$('cpPanel').hidden; }

async function toggleCompare(quiet = false) {
  if (!data || nameLayer < 0) return;
  if (compareOpen()) { closeCompare(); return; }             // The same button again closes it.
  closeBirth();
  parkNameList();
  if (toolWin && toolWin.button === ui.firstName) { if (namesOn) $('fnPanel').hidden = true; else closeToolWin(); }
  const panel = $('cpPanel'), place = $('cpPlace'), seq = ++compareSeq;
  $(nameSex === NAME_GIRLS ? 'cpGirls' : 'cpBoys').checked = true;
  if (!$('cpA').value && namesOn) $('cpA').value = nameTitle;       // The name on the map now.
  place.replaceChildren();
  place.disabled = $('cpFrom').disabled = $('cpTo').disabled = $('cpGo').disabled = true;
  $('cpFrom').value = nameLastFrom;
  $('cpTo').value = nameLastTo;
  $('cpInfo').textContent = 'Reading the names file...';
  panel.hidden = false;
  ui.compare.setAttribute('aria-pressed', 'true');
  if (!quiet) $($('cpA').value && !$('cpB').value ? 'cpB' : 'cpA').focus();      // quiet: from Favorites, so no keyboard opens.
  if (!(await readNames())) { if (seq === compareSeq) closeCompare(); return; }
  if (seq !== compareSeq) return;                            // Closed meanwhile.
  const f = await stateFeatureAt(centerLon, centerLat);
  if (seq !== compareSeq) return;
  place.append(...['All', ...nameIdx.states].map((t) => new Option(t, t)));
  place.selectedIndex = f >= 0 ? nameStateOf[f] + 1 : 0;
  place.disabled = $('cpGo').disabled = false;
  setNameYearRange('cp');
  $('cpInfo').textContent = 'Join spellings with + to add them together.  Mar* is every name that starts with Mar, *lyn every one that ends with lyn.';
  drawNameChart(compareView);
}

function closeCompare() {
  compareSeq++;
  compareAsked = null;
  compareView.series = [];
  compareView.hover = -1;
  if (!compareOpen()) return;
  $('cpPanel').hidden = true;
  ui.compare.setAttribute('aria-pressed', 'false');
  if (nameListParked() && !namesOn) unparkNameList();        // The list it was opened over.
  canvas.focus();
}

/** Put the two names in the chart.  asked: the Compare button; otherwise a setting changed, which only matters once names are compared. */
async function compareNames(asked) {
  if (!compareOpen() || !nameIdx || $('cpPlace').disabled) return;
  if (asked) document.activeElement?.blur();                 // The keyboard goes, so the chart shows.
  if (asked) compareAsked = [$('cpA').value, $('cpB').value];
  if (!compareAsked) return;
  if (asked) { compareView.series = []; compareView.hover = -1; $('cpInfo').textContent = ''; drawNameChart(compareView); }     // Nothing of the names before stays.
  const seq = ++compareSeq, state = $('cpPlace').selectedIndex > 0 ? $('cpPlace').selectedIndex - 1 : NAME_ALL_STATES;
  const sex = $('cpGirls').checked ? NAME_GIRLS : NAME_BOYS;
  const looks = await Promise.all(compareAsked.map((t) => namesRequest('lookup', { names: t.split(/[+,]/).map((s) => s.trim()).filter(Boolean) })));
  if (seq !== compareSeq) return;
  const unknown = looks.flatMap((l) => l.unknown), same = (a, b) => a.length === b.length && a.every((i) => b.includes(i));
  const problem = unknown.length ? `Not in the names file: ${unknown.join(', ')}.  It has only names given to 5 or more babies in a state in one year.`
    : looks.some((l) => !l.ids.length) ? 'Type two names.' : same(looks[0].ids, looks[1].ids) ? 'Type two different names.' : '';
  if (problem) {
    compareAsked = null;
    compareView.series = [];
    $('cpInfo').textContent = problem;
    drawNameChart(compareView);
    return;
  }
  const years = await Promise.all(looks.map((l) => namesRequest('years', { ids: l.ids, state, sex })));
  if (seq !== compareSeq) return;
  compareView.series = looks.map((l, k) => ({ state, sex, slot: k, title: l.spelled.join(' + '), years: years[k].years }));
  showCompared();
}

/** The text and the chart for the current years (nothing if no names are compared). */
function showCompared() {
  if (!compareOpen() || !nameIdx) return;
  if (compareView.series.length === 2) $('cpInfo').textContent = compareText();
  drawNameChart(compareView);
}

function compareText() {
  const [y0, y1] = currentNameYears(), every = y1 > y0 ? ' in every year.' : '.';
  const [a, b] = compareView.series.map((s) => ({ ...s, n: seriesCount(s, y0, y1) })).sort((p, q) => q.n - p.n);
  const t = `${a.sex === NAME_GIRLS ? 'Girls' : 'Boys'} in ${a.state === NAME_ALL_STATES ? 'all the states' : nameStateText(a.state)}: babies each year.  A gap: fewer than 5.\n` +
    `${y1 > y0 ? `${y0} to ${y1}` : y0}: `;
  if (a.n === 0) return `${t}fewer than 5 babies with either name${every}`;
  if (b.n === 0) return `${t}${a.title} only; ${b.title} has fewer than 5 babies${every}`;
  if (a.n === b.n) return `${t}the same number of babies with each name.`;
  const ratio = a.n / b.n;
  if (ratio < 1.1) return `${t}${a.title} has ${nameNum(a.n - b.n, 0)} more than ${b.title}.`;
  return `${t}${a.title} has ${nameNum(ratio, ratio < 10 ? 1 : 0)} times as many as ${b.title}.`;
}

ui.compare.onclick = () => { toggleCompare(); };
$('cpGo').onclick = () => compareNames(true);
$('cpGirls').onchange = $('cpBoys').onchange = $('cpPlace').onchange = () => compareNames(false);
$('cpCancel').onclick = $('cpClose').onclick = closeCompare;
for (const id of ['cpA', 'cpB']) $(id).onkeydown = (e) => { if (e.key === 'Enter' && !$('cpGo').disabled) { e.preventDefault(); compareNames(true); } };
for (const type of ['pointermove', 'pointerdown']) $('cpCanvas').addEventListener(type, (e) => nameChartPointer(compareView, e));
$('cpCanvas').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && compareView.hover >= 0) { compareView.hover = -1; drawNameChart(compareView); } });
new ResizeObserver(() => drawNameChart(compareView)).observe($('cpCanvas'));

// ======================================================================================
// Birth year: when the people with a name were born (as MainForm.NamesBirth.vb in DrawMapPC_Names).
//   Type a name (spellings joined with + are added together) and press Show: the chart has the babies of every year of the
//   names file, with the years in which the middle half of them were born in a pale band, and the text gives those years, the
//   middle one and the year with the most.  It starts with All, the states added together, as people move; Girls or Boys and the
//   state change it at once.  The years of the other windows do not matter here.  The file has births, so people who have
//   died count too.  The map does not change.  The same button again, Cancel or Esc closes the window.
let birthAsked = null;              // The name Show was pressed for.
let birthSeq = 0;                   // Raised with each search and on closing, so an older answer is dropped.
const birthView = {
  canvas: $('byCanvas'), emptyText: 'Type a name and press Show.', hover: -1, series: [], show: NAME_COUNT, y0: 0, y1: 0, keyAll: true,
  get open() { return birthOpen(); },
};

function birthOpen() { return !$('byPanel').hidden; }

async function toggleBirth() {
  if (!data || nameLayer < 0) return;
  if (birthOpen()) { closeBirth(); return; }                 // The same button again closes it.
  closeCompare();
  parkNameList();
  if (toolWin && toolWin.button === ui.firstName) { if (namesOn) $('fnPanel').hidden = true; else closeToolWin(); }
  const panel = $('byPanel'), place = $('byPlace'), seq = ++birthSeq;
  $(nameSex === NAME_GIRLS ? 'byGirls' : 'byBoys').checked = true;
  if (!$('byName').value && namesOn) $('byName').value = nameTitle;       // The name on the map now.
  place.replaceChildren();
  place.disabled = $('byGo').disabled = true;
  $('byInfo').textContent = 'Reading the names file...';
  panel.hidden = false;
  ui.birth.setAttribute('aria-pressed', 'true');
  $('byName').focus();
  $('byName').select();
  if (!(await readNames())) { if (seq === birthSeq) closeBirth(); return; }
  if (seq !== birthSeq) return;                              // Closed meanwhile.
  place.append(...['All', ...nameIdx.states].map((t) => new Option(t, t)));
  place.selectedIndex = 0;
  place.disabled = $('byGo').disabled = false;
  $('byInfo').textContent = 'Join spellings with + to add them together.  Mar* is every name that starts with Mar, *lyn every one that ends with lyn.';
  drawNameChart(birthView);
}

function closeBirth() {
  birthSeq++;
  birthAsked = null;
  birthView.series = [];
  birthView.hover = -1;
  if (!birthOpen()) return;
  $('byPanel').hidden = true;
  ui.birth.setAttribute('aria-pressed', 'false');
  if (nameListParked() && !namesOn) unparkNameList();        // The list it was opened over.
  canvas.focus();
}

/** When the babies of a line were born: {total, from, mid, to (the years by which a quarter, half and three quarters of them
 *  were born), peak (the first year with the most), most}; null when there are none. */
function birthFigures(years) {
  const total = years.reduce((n, y) => n + y.count, 0);
  if (!total) return null;
  const yearOf = (quarters) => {
    let sum = 0, i = 0;
    while ((sum += years[i].count) * 4 < total * quarters) i++;
    return nameIdx.firstYear + i;
  };
  const most = Math.max(...years.map((y) => y.count));
  return { total, from: yearOf(1), mid: yearOf(2), to: yearOf(3), peak: nameIdx.firstYear + years.findIndex((y) => y.count === most), most };
}

/** Put the name in the chart.  asked: the Show button; otherwise a setting changed, which only matters once a name is shown. */
async function showBirth(asked) {
  if (!birthOpen() || !nameIdx || $('byPlace').disabled) return;
  if (asked) document.activeElement?.blur();                 // The keyboard goes, so the chart shows.
  if (asked) birthAsked = $('byName').value;
  if (birthAsked === null) return;
  if (asked) { birthView.series = []; birthView.hover = -1; $('byInfo').textContent = ''; drawNameChart(birthView); }     // Nothing of the name before stays.
  const seq = ++birthSeq, state = $('byPlace').selectedIndex > 0 ? $('byPlace').selectedIndex - 1 : NAME_ALL_STATES;
  const sex = $('byGirls').checked ? NAME_GIRLS : NAME_BOYS;
  const look = await namesRequest('lookup', { names: birthAsked.split(/[+,]/).map((s) => s.trim()).filter(Boolean) });
  if (seq !== birthSeq) return;
  const problem = look.unknown.length ? `Not in the names file: ${look.unknown.join(', ')}.  It has only names given to 5 or more babies in a state in one year.`
    : !look.ids.length ? 'Type a first name.' : '';
  birthView.series = [];
  if (problem) {
    birthAsked = null;
    $('byInfo').textContent = problem;
    drawNameChart(birthView);
    return;
  }
  const { years } = await namesRequest('years', { ids: look.ids, state, sex });
  if (seq !== birthSeq) return;
  const title = look.spelled.join(' + '), f = birthFigures(years);
  if (asked) passNameOn(title);
  $('byInfo').textContent = birthText(title, state, sex, f);
  if (f) {
    birthView.series = [{ state, sex, slot: 0, title, years }];
    birthView.y0 = f.from;
    birthView.y1 = f.to;
  }
  drawNameChart(birthView);
}

function birthText(title, state, sex, f) {
  const who = `${title}, ${sex === NAME_GIRLS ? 'girls' : 'boys'} born in ${state === NAME_ALL_STATES ? 'all the states' : nameStateText(state)}`;
  if (!f) return `${who}: fewer than 5 babies in every year.`;
  const now = new Date().getFullYear(), age = (y) => Math.max(0, now - y);
  const half = f.from === f.to ? `At least half were born in ${f.from}: age ${age(f.from)} in ${now}.`
    : `The middle half were born from ${f.from} to ${f.to}: age ${age(f.to)} to ${age(f.from)} in ${now}.`;
  return `${who}: ${nameNum(f.total, 0)} babies, ${nameIdx.firstYear} to ${nameIdx.lastYear}.\n${half}\n` +
    `Middle year: ${f.mid} (age ${age(f.mid)}).  Most in one year: ${f.peak} (${nameNum(f.most, 0)}).  People who have died count too.`;
}

ui.birth.onclick = () => { toggleBirth(); };
$('byGo').onclick = () => showBirth(true);
$('byGirls').onchange = $('byBoys').onchange = $('byPlace').onchange = () => showBirth(false);
$('byCancel').onclick = $('byClose').onclick = closeBirth;
$('byPanel').addEventListener('keydown', (e) => {            // Enter anywhere in the window is Show (on a button or in an open list it is theirs).
  if (e.key === 'Enter' && !e.target.closest('button, select') && !$('byGo').disabled) { e.preventDefault(); showBirth(true); }
});
for (const type of ['pointermove', 'pointerdown']) $('byCanvas').addEventListener(type, (e) => nameChartPointer(birthView, e));
$('byCanvas').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && birthView.hover >= 0) { birthView.hover = -1; drawNameChart(birthView); } });
new ResizeObserver(() => drawNameChart(birthView)).observe($('byCanvas'));

// ======================================================================================
// Top name by state (as MainForm.NamesTop.vb in DrawMapPC_Names): the map shows each state's most popular girls' or boys'
// name in one year.
//   The slider picks the year, so names can be seen spreading over the country.  The names that are first in the most
//   states have a color each (up to eight), which a name keeps from year to year; the others are gray.  The name is written
//   on every state it fits in, so zooming in shows more of them.  The box of a state has its first five names with their
//   babies.  The names of a tie are in A-Z order, and the map shows the first.  First Name, or another tool, ends it (and
//   the other way round), as they all color the map.
const TOP_BOX_NAMES = 5;

function topPlace(state) { return (topYear - nameIdx.firstYear) * nameIdx.states.length + state; }
/** The list of the years with their top names, newest first, for the state and the sex chosen; the year shown stays.  Choosing a line shows that year. */
let topListSeq = 0;
async function fillTopList() {
  const seq = ++topListSeq, list = $('tnList');
  const { names } = await namesRequest('yearTops', { state: $('tnPlace').selectedIndex - 1, sex: $('tnGirls').checked ? NAME_GIRLS : NAME_BOYS });
  if (seq !== topListSeq) return;
  list.replaceChildren(...names.map((n, i) => new Option(`${nameIdx.firstYear + i}  ${n || '(no names)'}`, nameIdx.firstYear + i)).reverse());
  list.value = $('tnYear').value;
  list.disabled = false;
}

function topSexWord() { return topSex === NAME_GIRLS ? "girls'" : "boys'"; }

/** The names of the file were read, or the sex or the year changed: color the map. */
async function showTopNames() {
  const seq = ++topSeq, sex = $('tnGirls').checked ? NAME_GIRLS : NAME_BOYS, year = Number($('tnYear').value);
  if (!topTables[sex]) {
    const t = await namesRequest('tops', { sex });
    if (seq !== topSeq) return;
    topTables[sex] = t;
  }
  if (!topSpots) {
    const spots = await findTopSpots();
    if (seq !== topSeq) return;
    topSpots = spots;
  }
  topSex = sex;
  topYear = year;
  const t = topTables[sex], first = topPlace(0);
  nameFill = nameStateOf.map((s) => (s < 0 || t.color[first + s] < 0 ? null : TOP_FILLS[t.color[first + s]]));
  const wins = new Map();                                    // Name -> {color, states}, of all the states in the file.
  for (let s = 0; s < nameIdx.states.length; s++) {
    const n = t.top[first + s];
    if (n < 0) continue;
    if (!wins.has(n)) wins.set(n, { name: t.names[n], color: t.color[first + s], states: 0 });
    wins.get(n).states++;
  }
  const rows = [...wins.values()].sort((a, b) => b.states - a.states || (a.name.toUpperCase() < b.name.toUpperCase() ? -1 : 1));
  const others = rows.filter((r) => r.color === TOP_FILLS.length - 1);
  nameLegend = [{ label: `Top ${topSexWord()} name, ${year}`, fill: null }, { label: 'Number of states', fill: null },
    ...rows.filter((r) => !others.includes(r)).map((r) => ({ label: `${r.name} (${r.states})`, fill: TOP_FILLS[r.color] }))];
  if (others.length) nameLegend.push({ label: `Other names (${others.reduce((n, r) => n + r.states, 0)})`, fill: TOP_FILLS[TOP_FILLS.length - 1] });
  $('tnYearPick').value = year;
  $('tnList').value = year;
  $('tnInfo').textContent = !rows.length ? `No names in ${year}.`
    : `${rows[0].name} is first in ${rows[0].states} of ${rows.reduce((n, r) => n + r.states, 0)} states.  ${rows.length === 1 ? 'No other name is first.' : `${rows.length} names are first somewhere.`}`;
  $('tnKey').replaceChildren(...nameLegend.filter((l) => l.fill).map((l) => {      // The key of the colors.
    const s = document.createElement('span'), box = document.createElement('i');
    box.style.background = l.fill;
    s.append(box, l.label);
    return s;
  }));
  nameVersion++;
  topOn = true;
  hideMapTip();
  invalidate();
}

/** The window closed: the map gets its own colors back. */
function clearTopNames() {
  topSeq++;
  if (!topOn) return;
  topOn = false;
  nameFill = null;
  nameLegend = [];
  topLabels = [];
  nameVersion++;
  hideMapTip();
  showPrompt('');
  invalidate();
}

/** The best place for a name on each state of the map: in its largest part, where it is wide and not too low. */
async function findTopSpots() {
  const states = [...new Set(nameStateOf.filter((s) => s >= 0))], spots = [];
  await Promise.all(states.map(async (state) => {
    const features = nameStateOf.map((s, i) => (s === state ? i : -1)).filter((i) => i >= 0);
    const { parts } = await request('featureParts', { k: nameLayer, features });
    let big = null, bigArea = 0;
    for (const p of parts) {
      let a = 0;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += (p[j] - p[i]) * (p[j + 1] + p[i + 1]) / 2;
      if (Math.abs(a) > bigArea) { big = p; bigArea = Math.abs(a); }
    }
    if (big) spots[state] = { ...labelSpot(big), area: bigArea };
  }));
  return spots;
}

function labelSpot(part) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < part.length; i += 2) { lo = Math.min(lo, part[i]); hi = Math.max(hi, part[i]); }
  // Where a line at v crosses the outline: along = 0 a line of latitude (gives longitudes), 1 a line of longitude.
  const crossings = (v, along) => {
    const out = [];
    for (let i = 0, j = part.length - 2; i < part.length; j = i, i += 2) {
      const a = part[j + 1 - along], b = part[i + 1 - along];
      if ((a > v) !== (b > v)) out.push(part[j + along] + (v - a) / (b - a) * (part[i + along] - part[j + along]));
    }
    return out.sort((a, b) => a - b);
  };
  const LINES = 24, k = Math.cos((lo + hi) / 2 * Math.PI / 180);
  let best = null, bestScore = -1;
  for (let n = 0; n < LINES; n++) {
    const lat = lo + (n + 0.5) * (hi - lo) / LINES, xs = crossings(lat, 0);
    let lon = 0, wide = 0;
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > wide) { wide = xs[i + 1] - xs[i]; lon = (xs[i] + xs[i + 1]) / 2; }
    if (!(wide > 0)) continue;
    const ys = crossings(lon, 1);
    let room = 0;
    for (let i = 0; i + 1 < ys.length; i += 2) if (ys[i] <= lat && lat <= ys[i + 1]) room = Math.min(lat - ys[i], ys[i + 1] - lat);
    const score = Math.min(wide * k / 2, 3 * room);          // A name is a few times as wide as it is high.
    if (score > bestScore) { bestScore = score; best = { lon, lat, wide }; }
  }
  return best || { lon: part[0], lat: part[1], wide: 0 };
}

/** The names on the states: the big states first, and no name over another.  A name that is much wider than its state is left out. */
function drawTopLabels() {
  topLabels = [];
  if (!topOn || !topSpots || !isLayerInScale(nameLayer)) return;
  const t = topTables[topSex], first = topPlace(0), taken = [];
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const states = topSpots.map((_, s) => s).filter((s) => topSpots[s] && t.top[first + s] >= 0).sort((a, b) => topSpots[b].area - topSpots[a].area);
  for (const s of states) {
    const spot = topSpots[s], name = t.names[t.top[first + s]];
    const at = toScreen(spot.lon, spot.lat), room = Math.abs(toScreen(spot.lon + spot.wide, spot.lat).x - at.x);
    const p = fromFrame({ x: at.x + dragOffset.x, y: at.y + dragOffset.y });
    if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) continue;
    let w = 0, h = 0;
    for (const [scale, over] of [[1, 1.05], [0.8, 1.5]]) {
      ctx.font = uiFont(scale, true);
      w = ctx.measureText(name).width;
      h = 15 * dpr * scale;
      if (w <= room * over) break;
      w = 0;
    }
    if (!w) continue;
    const box = { l: p.x - w / 2, r: p.x + w / 2, t: p.y - h / 2, b: p.y + h / 2 };
    if (taken.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t)) continue;
    taken.push(box);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3 * dpr;
    ctx.strokeText(name, p.x, p.y);
    ctx.fillStyle = NAME_INK;
    ctx.fillText(name, p.x, p.y);
    topLabels.push({ state: nameIdx.states[s], name });
  }
  ctx.restore();
}

/** The box of a state: its first names in that year. */
async function topTipText(state) {
  if (state < 0 || topTables[topSex].top[topPlace(state)] < 0) return 'No name data here';
  const key = `${topSex},${topYear},${state}`, title = `${nameIdx.states[state]}: top ${topSexWord()} names, ${topYear}`;
  if (topTip.key !== key) {
    const list = (await namesRequest('leaders', { state, sex: topSex, year: topYear, most: TOP_BOX_NAMES })).leaders;
    topTip = { key, text: [title, ...list.map((r) => `${r.rank}. ${r.name} (${nameNum(r.count, 0)})`)].join('\n') };
  }
  return topTip.text;
}

/** The names were read: give the slider the file's years, and start with the last year of the other windows. */
async function startTopNames() {
  const n = $('tnYear'), place = $('tnPlace'), f = await stateFeatureAt(centerLon, centerLat);
  if ($('tnPanel').hidden) return;                           // Closed meanwhile.
  place.replaceChildren(...['All', ...nameIdx.states].map((t) => new Option(t, t)));
  place.selectedIndex = f >= 0 ? nameStateOf[f] + 1 : 0;     // The state at the center of the map, as in the other lists.
  place.disabled = false;
  n.min = nameIdx.firstYear;
  n.max = nameIdx.lastYear;
  n.value = topYear || currentNameYears()[1];
  n.disabled = false;
  $('tnYearPick').replaceChildren(...Array.from({ length: nameIdx.lastYear - nameIdx.firstYear + 1 }, (_, i) => new Option(nameIdx.lastYear - i, nameIdx.lastYear - i)));      // The newest first.
  $('tnYearPick').disabled = false;
  await Promise.all([showTopNames(), fillTopList()]);
}

async function toggleTopNames() {
  if (!data || nameLayer < 0) return;
  if (toolWin && toolWin.button === ui.top) { closeToolWin(); return; }      // The same button again closes it.
  endOtherTools(ui.top);
  if (smallScreen()) { closeCompare(); closeBirth(); closeNameList(); }    // They cover the map.
  const panel = $('tnPanel');
  $(nameSex === NAME_GIRLS ? 'tnGirls' : 'tnBoys').checked = true;
  $('tnYear').disabled = $('tnYearPick').disabled = $('tnPlace').disabled = $('tnList').disabled = true;
  $('tnInfo').textContent = 'Reading the names file...';
  $('tnKey').replaceChildren();
  panel.hidden = false;
  openToolWin(panel, ui.top, () => {
    panel.hidden = true;
    clearTopNames();
    canvas.focus();
  });
  if (!(await readNames())) { if (toolWin && toolWin.el === panel) closeToolWin(); return; }
  if (!toolWin || toolWin.el !== panel) return;              // Closed meanwhile.
  await startTopNames();
}

ui.top.onclick = () => { toggleTopNames(); };
$('tnYear').oninput = showTopNames;
$('tnYearPick').onchange = () => { $('tnYear').value = $('tnYearPick').value; showTopNames(); };
$('tnPlace').onchange = fillTopList;
$('tnList').onchange = () => { $('tnYear').value = $('tnList').value; showTopNames(); };
$('tnGirls').onchange = $('tnBoys').onchange = () => { if (!$('tnYear').disabled) { showTopNames(); fillTopList(); } };
$('tnCancel').onclick = closeToolWin;

// ======================================================================================
// Boys & Girls: which sex a name is given to more, state by state and year by year (a name such as Riley or Jordan).
//   Type a name (spellings joined with + are added together) and press Show: each state is colored by the girls' part of the
//   babies with the name in the years chosen, and under the map are the key, the country's figures and a chart of the girls and
//   the boys of each year.  The chart is for All, the states added together, until a state is tapped or chosen; a tap on the
//   same state goes back to All.  A sex with fewer than 5 such babies in a state and year is not in the file, and counts as none.
//   The checked box brings the window back for another name; Cancel, Esc or another tool ends it (and gives the map its own colors back).
const BOTH_CLASSES = [      // The girls' part of the babies: at least from (the first that fits).
  { from: 0.9, fill: '#D9541E', label: '90% or more girls' },
  { from: 0.6, fill: '#F9B48F', label: '60-90% girls' },
  { from: 0.4, fill: '#FFF9DC', label: 'About even' },
  { from: 0.1, fill: '#84B9F3', label: '60-90% boys' },
  { from: 0, fill: '#1B64BE', label: '90% or more boys' },
];
let bothOn = false;                 // The map is colored by it.
let bothSeq = 0;                    // Raised with each search and on closing, so an older answer is dropped.
let bothIds = [], bothTitle = '';
let bothStats = [[], []];           // Per sex: per state of nameIdx: {count, total, rank}.
let bothState = NAME_ALL_STATES, bothParts = [];      // The state in the chart, and its outline for the map.
const bothView = {
  canvas: $('bgCanvas'), emptyText: '', hover: -1, series: [], show: NAME_COUNT,
  get open() { return !$('bgDock').hidden; }, get y0() { return currentNameYears()[0]; }, get y1() { return currentNameYears()[1]; },
  yearNote(i) { const [g, b] = this.series.map((s) => s.years[i].count); return g + b > 0 ? percentText(g / (g + b)) + ' girls' : ''; },
};

/** A part of 1 as a percentage; 0% and 100% only when it is exactly that. */
function percentText(part) {
  const v = part * 100;
  if (v > 0 && v < 0.1) return 'under 0.1%';
  if (v < 100 && v > 99.9) return 'over 99.9%';
  return nameNum(v, v > 0 && v < 1 || v > 99 && v < 100 ? 1 : 0) + '%';
}

/** The figures of a state: {girls, boys, part (of girls; -1: no babies), any (the file has names there)}. */
function bothFigures(state) {
  const g = bothStats[NAME_GIRLS][state], b = bothStats[NAME_BOYS][state], n = g.count + b.count;
  return { girls: g.count, boys: b.count, part: n > 0 ? g.count / n : -1, any: g.total + b.total > 0 };
}
/** The class of a part.  Compared in whole babies, so 60% boys and 60% girls are treated alike. */
function bothClass(f) {
  const n = f.girls + f.boys;
  return f.girls * 10 >= n * 9 ? 0 : f.girls * 10 >= n * 6 ? 1 : f.boys * 10 >= n * 9 ? 4 : f.boys * 10 >= n * 6 ? 3 : 2;
}

async function toggleBoth() {
  if (!data || nameLayer < 0) return;
  const panel = $('bgPanel'), input = $('bgName');
  if (toolWin && toolWin.button === ui.both) {
    if (!bothOn || !panel.hidden) { closeToolWin(); return; }      // The same button again closes it ...
    clearBoth();                                                   // ... or asks for another name.
    $('bgInfo').textContent = namesFileText();
    panel.hidden = false;
    input.focus();
    input.select();
    return;
  }
  endOtherTools(ui.both);
  if (smallScreen()) { closeCompare(); closeBirth(); closeNameList(); }    // They cover the map.
  if (!input.value) input.value = nameLastText;
  for (const id of ['bgFrom', 'bgTo', 'bgGo']) $(id).disabled = true;
  $('bgFrom').value = nameLastFrom;
  $('bgTo').value = nameLastTo;
  $('bgInfo').textContent = 'Reading the names file...';
  panel.hidden = false;
  openToolWin(panel, ui.both, () => {
    panel.hidden = true;
    clearBoth();
    canvas.focus();
  });
  input.focus();
  input.select();
  if (!(await readNames())) { if (toolWin && toolWin.el === panel) closeToolWin(); return; }
  if (!toolWin || toolWin.el !== panel) return;              // Closed meanwhile.
  setNameYearRange('bg');
  $('bgPlace').replaceChildren(...['All', ...nameIdx.states].map((t) => new Option(t, t)));
  $('bgInfo').textContent = namesFileText();
  $('bgGo').disabled = false;
}

/** The map gets its own colors back, and the figures and the chart under it go. */
function clearBoth() {
  bothSeq++;
  $('bgDock').hidden = true;
  bothView.series = [];
  bothView.hover = -1;
  bothState = NAME_ALL_STATES;
  bothParts = [];
  if (!bothOn) return;
  bothOn = false;
  nameFill = null;
  nameVersion++;
  hideMapTip();
  clearTimeout(nameTapTimer);
  invalidate();
}

/** Put the name on the map.  asked: the Show button; otherwise the years changed, which only matters once a name is shown. */
async function showBoth(asked) {
  if (!nameIdx || !toolWin || toolWin.button !== ui.both || (!asked && !bothOn)) return;
  if (asked) clearBoth();                                    // Nothing of the name before stays.
  const seq = ++bothSeq, [y0, y1] = currentNameYears();
  if (asked) {
    const names = $('bgName').value.split(/[+,]/).map((s) => s.trim()).filter(Boolean);
    const look = await namesRequest('lookup', { names });
    if (seq !== bothSeq) return;
    const problem = !names.length ? 'Type a first name.'
      : look.unknown.length ? `Not in the names file: ${look.unknown.join(', ')}.  It has only names given to 5 or more babies in a state in one year.` : '';
    if (problem) { $('bgInfo').textContent = problem; return; }
    bothIds = look.ids;
    bothTitle = look.spelled.join(' + ');
  }
  const [boys, girls] = await Promise.all([NAME_BOYS, NAME_GIRLS].map((sex) => namesRequest('stats', { ids: bothIds, sex, y0, y1 })));
  if (seq !== bothSeq) return;
  bothStats[NAME_BOYS] = boys.stats;
  bothStats[NAME_GIRLS] = girls.stats;
  nameFill = nameStateOf.map((s) => {
    if (s < 0) return null;
    const f = bothFigures(s);
    return !f.any ? null : f.part < 0 ? NAME_TOO_FEW : BOTH_CLASSES[bothClass(f)].fill;
  });
  nameVersion++;
  bothOn = true;
  hideMapTip();
  $('bgText').textContent = bothText();
  const few = nameStateOf.some((s) => s >= 0 && bothFigures(s).any && bothFigures(s).part < 0);
  $('bgKey').replaceChildren(...[...BOTH_CLASSES, ...(few ? [{ fill: NAME_TOO_FEW, label: 'Fewer than 5' }] : [])].map((l) => {
    const s = document.createElement('span'), box = document.createElement('i');
    box.style.background = l.fill;
    s.append(box, l.label);
    return s;
  }));
  $('bgDock').hidden = false;
  if (asked) {                                               // The map and the chart get the room, and the keyboard goes.
    document.activeElement?.blur();
    $('bgPanel').hidden = true;
    passNameOn(bothTitle);
    await chartBoth(NAME_ALL_STATES);
  } else drawNameChart(bothView);
  invalidate();
}

/** The chart for a state, or NAME_ALL_STATES, which is then outlined on the map. */
async function chartBoth(state) {
  const seq = bothSeq, features = nameStateOf.map((s, i) => (s === state ? i : -1)).filter((i) => i >= 0);
  bothState = state;
  $('bgPlace').selectedIndex = state < 0 ? 0 : state + 1;
  const [girls, boys, parts] = await Promise.all([
    ...[NAME_GIRLS, NAME_BOYS].map((sex) => namesRequest('years', { ids: bothIds, sex, state }).then((r) => r.years)),
    features.length ? request('featureParts', { k: nameLayer, features }).then((r) => r.parts) : [],
  ]);
  if (seq !== bothSeq || state !== bothState || !bothOn) return;      // Another name or state meanwhile.
  bothView.series = [{ state, slot: 1, title: 'Girls', years: girls }, { state, slot: 0, title: 'Boys', years: boys }];
  bothParts = parts;
  drawNameChart(bothView);
  invalidate();
}

/** A tap on the map: the chart is for the state there, or for All again when it was already. */
async function bothClick(p) {
  const seq = bothSeq, f = await nameFeatureAt(p);
  if (f < 0 || nameStateOf[f] < 0 || seq !== bothSeq || !bothOn) return;
  chartBoth(nameStateOf[f] === bothState ? NAME_ALL_STATES : nameStateOf[f]);
}

function bothYearsText() { const [y0, y1] = currentNameYears(); return y1 > y0 ? `${y0}-${y1}` : String(y0); }

/** The text under the map: the country, and how many states are on each side. */
function bothText() {
  const all = nameIdx.states.map((_, s) => bothFigures(s)).filter((f) => f.part >= 0);
  const girls = all.reduce((n, f) => n + f.girls, 0), boys = all.reduce((n, f) => n + f.boys, 0), who = `${bothTitle}, ${bothYearsText()}: `;
  if (!all.length) return `${who}no state has 5 or more babies of one sex with the name in any of the years.  Try other years.`;
  if (!girls || !boys) return `${who}${nameNum(girls + boys, 0)} ${girls ? 'girls' : 'boys'}, and fewer than 5 ${girls ? 'boys' : 'girls'} in every state and year.`;
  const more = all.filter((f) => f.girls > f.boys).length, less = all.filter((f) => f.girls < f.boys).length, same = all.length - more - less;
  return `${who}${percentText(girls / (girls + boys))} girls (${nameNum(girls, 0)} girls, ${nameNum(boys, 0)} boys).  ` +
    `More girls in ${more || 'no'} ${more === 1 ? 'state' : 'states'}, more boys in ${less || 'none'}${same ? `, the same number in ${same}` : ''}.`;
}

/** The box of a state. */
function bothTipText(state) {
  const f = state < 0 ? null : bothFigures(state), [y0, y1] = currentNameYears(), every = y1 > y0 ? ' in every year' : '';
  if (!f || !f.any) return 'No name data here';
  const st = nameIdx.states[state], what = `\n${bothTitle}, ${bothYearsText()}`;
  if (f.part < 0) return `${st}: fewer than 5 girls and boys${every}${what}`;
  if (!f.girls || !f.boys) return `${st}: ${nameNum(f.girls + f.boys, 0)} ${f.girls ? 'girls' : 'boys'}\n${f.girls ? 'Boys' : 'Girls'}: fewer than 5${every}${what}`;
  return `${st}: ${f.girls >= f.boys ? percentText(f.part) + ' girls' : percentText(1 - f.part) + ' boys'}\n${nameNum(f.girls, 0)} girls, ${nameNum(f.boys, 0)} boys${what}`;
}

ui.both.onclick = () => { toggleBoth(); };
$('bgGo').onclick = () => showBoth(true);
$('bgPanel').addEventListener('keydown', (e) => {            // Enter anywhere in the window is Show (on a button it presses that button).
  if (e.key !== 'Enter' || e.target.closest('button') || $('bgGo').disabled) return;
  e.preventDefault();
  if (e.target.type === 'number') nameYearChanged('bg', e.target.id === 'bgFrom');      // A year just typed counts.
  showBoth(true);
});
$('bgPlace').onchange = () => { if (bothOn) chartBoth($('bgPlace').selectedIndex > 0 ? $('bgPlace').selectedIndex - 1 : NAME_ALL_STATES); };
$('bgCancel').onclick = $('bgClose').onclick = $('bgEnd').onclick = closeToolWin;
for (const type of ['pointermove', 'pointerdown']) $('bgCanvas').addEventListener(type, (e) => nameChartPointer(bothView, e));
$('bgCanvas').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && bothView.hover >= 0) { bothView.hover = -1; drawNameChart(bothView); } });
new ResizeObserver(() => drawNameChart(bothView)).observe($('bgCanvas'));

// ======================================================================================
// Favorites (Tools, under ID): the names someone likes, each for girls or for boys, kept in this browser on this phone.
//   The star beside a name in a list, or beside the name under the map, puts it in or takes it out; so do Add and the X in the
//   window.  A tap on a name there shows it on the map as the Name tool does; two checked names of the same sex go to Compare names.
const FAVORITES_KEY = 'drawmap.phoneNames.favorites';
let favorites = [];                 // [{name, sex}]: girls first, then boys, each A-Z.
let favoritesPicked = [];           // The keys of the names checked for Compare, the first one checked first.

function favoriteKey(f) { return `${f.sex}|${f.name.toUpperCase()}`; }
function isFavorite(name, sex) { const k = favoriteKey({ name, sex }); return favorites.some((f) => favoriteKey(f) === k); }

function readFavorites() {
  let list = null;
  try { list = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]'); } catch { /* Not readable: none. */ }
  favorites = [];
  for (const f of Array.isArray(list) ? list : []) {
    if (f && typeof f.name === 'string' && f.name.trim() && (f.sex === 'F' || f.sex === 'M')) {
      const g = { name: f.name, sex: f.sex === 'F' ? NAME_GIRLS : NAME_BOYS };
      if (!isFavorite(g.name, g.sex)) favorites.push(g);
    }
  }
  sortFavorites();
}
function sortFavorites() { favorites.sort((a, b) => (a.sex !== b.sex ? (a.sex === NAME_GIRLS ? -1 : 1) : a.name.localeCompare(b.name))); }

/** Put a name in the favorites, or take it out, and keep them. */
function setFavorite(name, sex, on) {
  if (on === isFavorite(name, sex)) return;
  const k = favoriteKey({ name, sex });
  if (on) { favorites.push({ name, sex }); sortFavorites(); } else favorites = favorites.filter((f) => favoriteKey(f) !== k);
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites.map((f) => ({ name: f.name, sex: f.sex === NAME_GIRLS ? 'F' : 'M' }))));
  } catch {
    showMessage('Favorites', 'This browser does not let the page keep the names, so they are gone when the page is closed.');
  }
  showFavorites();
}

/** The favorites changed: the window, and the stars in the open list and beside the name on the map. */
function showFavorites() {
  favoritesPicked = favoritesPicked.filter((k) => favorites.some((f) => favoriteKey(f) === k));
  if (favoritesOpen()) drawFavorites();
  if (nameListOpen()) drawNameList();
  showNameStar();
}

/** The star beside the name under the map. */
function showNameStar() { if (namesOn) setStar($('nbStar'), nameTitle, nameSex); }
function setStar(b, name, sex) {
  const on = isFavorite(name, sex);
  b.textContent = on ? '★' : '☆';
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', `${name}: ${on ? 'a favorite' : 'not a favorite'}`);
  b.title = on ? 'Take the name out of Favorites' : 'Put the name in Favorites';
}

function favoritesOpen() { return !$('fvPanel').hidden; }

function openFavorites() {
  closeToolsMenu();
  if (!data || nameLayer < 0) return;
  if (favoritesOpen()) { closeFavorites(); return; }         // Choosing it again closes it.
  const fresh = namesOn && !isFavorite(nameTitle, nameSex);
  $('fvName').value = fresh ? nameTitle : '';                // The name on the map now, ready for Add.
  $(nameSex === NAME_GIRLS ? 'fvGirls' : 'fvBoys').checked = true;
  favoritesPicked = [];
  $('fvInfo').textContent = '';
  $('fvPanel').hidden = false;
  drawFavorites();
}

function closeFavorites() {
  if (!favoritesOpen()) return;
  $('fvPanel').hidden = true;
  canvas.focus();
}

function drawFavorites() {
  const box = $('fvList'), top = box.scrollTop, rows = [];
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  for (const sex of [NAME_GIRLS, NAME_BOYS]) {
    const list = favorites.filter((f) => f.sex === sex);
    if (list.length) rows.push(el('div', 'fvHead', sex === NAME_GIRLS ? 'Girls' : 'Boys'));
    for (const f of list) {
      const row = el('div', 'fvRow', ''), pick = el('label', 'fvPick', ''), check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = favoritesPicked.includes(favoriteKey(f));
      check.setAttribute('aria-label', `Compare ${f.name}`);
      check.onchange = () => pickFavorite(f, check.checked);
      pick.append(check);
      const name = el('button', 'fvShow', f.name), out = el('button', 'fvOut', '✕');
      name.type = out.type = 'button';
      name.onclick = () => showFavorite(f);
      out.setAttribute('aria-label', `Remove ${f.name}`);
      out.onclick = () => {                                   // It goes to the box above, so a slip of the finger is easy to undo.
        $('fvName').value = f.name;
        $(f.sex === NAME_GIRLS ? 'fvGirls' : 'fvBoys').checked = true;
        $('fvInfo').textContent = `${f.name} was removed.  Add puts it back.`;
        setFavorite(f.name, f.sex, false);
      };
      row.append(pick, name, out);
      rows.push(row);
    }
  }
  if (!rows.length) rows.push(el('p', 'fvNone', 'No favorites yet.  Tap the star ☆ beside a name in a list, or beside the name under the map, or type a name above and tap Add.'));
  box.replaceChildren(...rows);
  box.scrollTop = top;
  const [a, b] = favoritesPicked;
  $('fvCompare').disabled = !(a && b && a[0] === b[0]);
  $('fvNote').textContent = a && b && a[0] !== b[0] ? "Check two girls' or two boys' names." : favorites.length ? 'Tap a name for its map, or check two to compare.' : '';
}

/** A name was checked for Compare, or unchecked.  At most two: a third takes the place of the first. */
function pickFavorite(f, on) {
  const k = favoriteKey(f);
  favoritesPicked = favoritesPicked.filter((p) => p !== k);
  if (on) favoritesPicked = [...favoritesPicked.slice(-1), k];
  drawFavorites();
}

/** Add: the name typed, if the names file has it for that sex, spelled as it is there. */
async function addFavorite() {
  const names = $('fvName').value.split(/[+,]/).map((s) => s.trim()).filter(Boolean), sex = $('fvGirls').checked ? NAME_GIRLS : NAME_BOYS;
  const say = (t) => { $('fvInfo').textContent = t; };
  if (!names.length) { say('Type a first name.'); return; }
  document.activeElement?.blur();
  $('fvAdd').disabled = true;
  try {
    if (!nameIdx) say('Reading the names file...');
    if (!(await readNames())) { say(''); return; }
    const look = await namesRequest('lookup', { names });
    if (look.unknown.length) { say(`Not in the names file: ${look.unknown.join(', ')}.`); return; }
    const title = look.spelled.join(' + '), word = sex === NAME_GIRLS ? 'girls' : 'boys';
    const { stats } = await namesRequest('stats', { ids: look.ids, sex, y0: nameIdx.firstYear, y1: nameIdx.lastYear });
    if (!stats.some((s) => s.count > 0)) { say(`The names file has no ${word} named ${title}.`); return; }
    if (isFavorite(title, sex)) { say(`${title} (${word}) is already there.`); return; }
    $('fvName').value = '';
    say(`${title} (${word}) was added.`);
    setFavorite(title, sex, true);
  } finally {
    $('fvAdd').disabled = false;
  }
}

/** A favorite was tapped: on the map, as after Show in the Name window. */
async function showFavorite(f) {
  endNamesTools();
  namesChosen = ui.firstName;
  await openFirstName(true);
  if (!nameIdx || !toolWin || toolWin.button !== ui.firstName) return;      // Not read, or another tool meanwhile.
  $('fnText').value = f.name;
  $(f.sex === NAME_GIRLS ? 'fnGirls' : 'fnBoys').checked = true;
  await findName(true);
  if (!namesOn && toolWin && toolWin.button === ui.firstName) {      // Not in this names file.
    const why = $('fnInfo').textContent;
    closeToolWin();
    showMessage('Favorites', why);
  }
}

/** The two names checked, in Compare names. */
async function compareFavorites() {
  const two = favoritesPicked.map((k) => favorites.find((f) => favoriteKey(f) === k));
  if (two.length !== 2 || two.includes(undefined) || two[0].sex !== two[1].sex) return;
  endNamesTools();
  if (idMode) setIdMode(false);
  namesChosen = ui.compare;
  await toggleCompare(true);
  if (!compareOpen() || !nameIdx) return;
  $('cpA').value = two[0].name;
  $('cpB').value = two[1].name;
  $(two[0].sex === NAME_GIRLS ? 'cpGirls' : 'cpBoys').checked = true;
  compareNames(true);
}

readFavorites();
addEventListener('storage', (e) => { if (e.key === FAVORITES_KEY || e.key === null) { readFavorites(); showFavorites(); } });      // Changed in another tab.
ui.favorites.onclick = openFavorites;
$('nbStar').onclick = () => { if (namesOn) setFavorite(nameTitle, nameSex, !isFavorite(nameTitle, nameSex)); };
$('fvAdd').onclick = addFavorite;
$('fvName').onkeydown = (e) => { if (e.key === 'Enter' && !$('fvAdd').disabled) { e.preventDefault(); addFavorite(); } };
$('fvCompare').onclick = compareFavorites;
$('fvCancel').onclick = $('fvClose').onclick = closeFavorites;

// ---- For the test page (testhooks.js) ----
function getState() {
  return { cfg, data, zoomFactor, centerLon, centerLat, W, H, dpr, mapImageView, renderBusy, symbols: cfg ? symbolsForWorker() : null,
    toScreen: (lon, lat) => toScreen(lon, lat),
    names: { on: namesOn, both: { on: bothOn, title: bothTitle, state: nameIdx && bothOn ? nameStateText(bothState) : '', view: bothView, figures: bothFigures, text: bothText, tip: bothTipText, stateOf: nameStateOf, fill: nameFill }, favorites, birth: birthView, birthFigures, birthText, partBabies, title: nameTitle, sex: nameSex, years: [nameYear0, nameYear1], chart: nameChart.map((s) => nameStateText(s.state)), keyCounts: nameChart.map((s) => nameKeyCount(s)), compare: compareView.series.map((s) => ({ title: s.title, state: nameStateText(s.state), key: nameKeyCount(s, compareView) })), parked: nameListParked(), follows: nameChartFollows, list: nameListRows, idx: nameIdx, top: { on: topOn, year: topYear, sex: topSex, legend: nameLegend, labels: topLabels, spots: topSpots, fill: nameFill, tip: mapTip && mapTip.text } } };
}
function setView(z, lon, lat) {
  if (lon !== undefined) { centerLon = lon; centerLat = lat; }
  setZoom(z);
}

start();

// ---- New version notice ----
// The page asks the site for index.html now and then (on load, every 30 minutes and when the
// page is shown again).  If it loads a newer app.js?v=N than this one, a bar at the top says so,
// with a Reload button.  Nothing is shown when this copy's version is unknown (no ?v=).
const VERSION_CHECK_MS = 30 * 60 * 1000;
let versionNoticeShown = false;

async function checkForNewVersion() {
  const mine = Number(APP_VERSION);
  if (versionNoticeShown || !Number.isFinite(mine) || !navigator.onLine) return;
  try {
    const r = await fetch(new URL('index.html', location.href), { cache: 'no-store' });
    if (!r.ok) return;
    const page = await r.text();
    const m = /js\/app\.js\?v=(\d+)/.exec(page);
    const date = /name="published" content="([^"]+)"/.exec(page);   // Its publish date, for the bar.
    if (m && Number(m[1]) > mine) showVersionNotice(date ? date[1] : '');
  } catch { /* Offline or blocked: try again later. */ }
}

function showVersionNotice(date) {
  versionNoticeShown = true;
  const bar = document.createElement('div');
  bar.id = 'versionNotice';
  bar.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = `A new version of DrawMap Phone Names${date ? ` (${date})` : ''} is ready.`;
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Reload';
  reload.title = 'Load the new version now (the map view is kept)';
  reload.onclick = () => { saveLastView(); location.reload(); };
  const later = document.createElement('button');
  later.type = 'button';
  later.textContent = 'Later';
  later.title = 'Hide this; the new version loads the next time DrawMap Phone Names is opened';
  later.onclick = () => bar.remove();
  bar.append(text, reload, later);
  document.body.append(bar);
}

setTimeout(checkForNewVersion, 5000);
setInterval(checkForNewVersion, VERSION_CHECK_MS);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForNewVersion(); });

// The data files this browser kept under the address the page had before 2026-12-27 are of no use now.
if (window.caches) caches.delete('drawmap-phone-names2-data').catch(() => {});
