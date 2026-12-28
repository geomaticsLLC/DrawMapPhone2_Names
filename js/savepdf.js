// savepdf.js - Tools > Save screen as PDF: the whole screen as it is now (the map and every box open on it) as a one-page
// PDF file.  A web page cannot take a picture of the screen, so the page's parts are drawn on a canvas here: the map from
// its own canvas, and each box (background, border, text) at the place the browser gave it.  Nothing leaves the phone.

const visible = (color) => color && color !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(color);
const px = (v) => parseFloat(v) || 0;

/** The screen (the browser window without the browser's own bars) as a canvas, at the screen's own sharpness. */
export async function screenCanvas() {
  const wide = window.innerWidth, tall = window.innerHeight;
  // At least 2 pixels for each CSS pixel, so the text is sharp; no more than an iPhone allows a canvas to have.
  const scale = Math.min(Math.max(2, window.devicePixelRatio || 1), Math.sqrt(16e6 / (wide * tall)));
  const icons = await svgPictures();                    // Drawings (<svg>) become pictures first: that takes a moment.
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(wide * scale);
  canvas.height = Math.round(tall * scale);
  const c = canvas.getContext('2d', { alpha: false });
  c.scale(scale, scale);
  c.fillStyle = visible(getComputedStyle(document.body).backgroundColor) ? getComputedStyle(document.body).backgroundColor : '#fff';
  c.fillRect(0, 0, wide, tall);
  const items = [];
  collect(document.body, { key: [], own: [], clip: { left: 0, top: 0, right: wide, bottom: tall }, opacity: 1 }, items);
  items.map((item, i) => ({ ...item, i })).sort((a, b) => compareKeys(a.own, b.own) || a.i - b.i).forEach((item) => drawItem(c, item, icons));
  return canvas;
}

/** What lies on top is drawn last.  key: the z-index of each stacking context around an element; own: the element's place in it. */
function compareKeys(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -0.5) - (b[i] ?? -0.5);
    if (d) return d;
  }
  return 0;
}

function collect(el, around, items) {
  const s = getComputedStyle(el);
  if (s.display === 'none' || /^(SCRIPT|STYLE|TEMPLATE|IFRAME)$/.test(el.tagName)) return;
  const placed = s.position !== 'static', z = parseInt(s.zIndex, 10);
  let { key, own, clip } = around;
  if (!Number.isNaN(z) && el !== document.body) own = key = [...key, z];
  else if (placed) own = [...key, 0];
  if (s.position === 'fixed') clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const opacity = around.opacity * px(s.opacity);
  const r = el.getBoundingClientRect();
  if (s.visibility === 'visible' && opacity > 0) items.push({ el, s, r, own, clip, opacity });
  if (el instanceof SVGElement || /^(CANVAS|INPUT|TEXTAREA|SELECT|PROGRESS)$/.test(el.tagName)) return;
  if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
    clip = { left: Math.max(clip.left, r.left + px(s.borderLeftWidth)), top: Math.max(clip.top, r.top + px(s.borderTopWidth)),
      right: Math.min(clip.right, r.right - px(s.borderRightWidth)), bottom: Math.min(clip.bottom, r.bottom - px(s.borderBottomWidth)) };
  }
  for (const child of el.children) collect(child, { key, own, clip, opacity }, items);
}

function drawItem(c, { el, s, r, clip, opacity }, icons) {
  if (clip.right <= clip.left || clip.bottom <= clip.top || r.right <= clip.left || r.left >= clip.right || r.bottom <= clip.top || r.top >= clip.bottom) return;
  c.save();
  c.beginPath();
  c.rect(clip.left, clip.top, clip.right - clip.left, clip.bottom - clip.top);
  c.clip();
  c.globalAlpha = opacity;
  if (el instanceof SVGElement) {
    if (icons.has(el)) c.drawImage(icons.get(el), r.left, r.top, r.width, r.height);
  } else if (el !== document.body) {
    drawBox(c, s, r);
    drawMark(c, el, s, r);
    if (el.tagName === 'CANVAS') { if (el.width && el.height) c.drawImage(el, r.left, r.top, r.width, r.height); }
    else if (el.tagName === 'PROGRESS') { c.fillStyle = '#1e78ff'; c.fillRect(r.left, r.top, r.width * Math.max(0, el.position), r.height); }
    else if (/^(checkbox|radio)$/.test(el.type)) drawCheck(c, el, r);
    else if (el.type === 'range') drawSlider(c, el, r);
    else if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) drawTyped(c, el, s, r);
    else drawTexts(c, el, s);
  }
  c.restore();
}

/** The background and border of a box. */
function drawBox(c, s, r) {
  const radius = Math.min(s.borderTopLeftRadius.endsWith('%') ? r.width * px(s.borderTopLeftRadius) / 100 : px(s.borderTopLeftRadius), r.width / 2, r.height / 2);
  const outline = (inset) => {
    c.beginPath();
    const w = Math.max(0, r.width - 2 * inset), h = Math.max(0, r.height - 2 * inset);
    if (radius > inset) c.roundRect(r.left + inset, r.top + inset, w, h, radius - inset); else c.rect(r.left + inset, r.top + inset, w, h);
  };
  if (visible(s.backgroundColor)) { c.fillStyle = s.backgroundColor; outline(0); c.fill(); }
  // outset, inset: the browser's own button or box, which it draws with a thin gray line.
  const own = /outset|inset/.test(s.borderTopStyle), shared = s.borderCollapse === 'collapse' && s.display === 'table-cell';
  const sides = ['Top', 'Right', 'Bottom', 'Left'].map((n) => ({ w: own ? 1 : px(s[`border${n}Width`]), color: own ? '#767676' : s[`border${n}Color`] }));
  const [t, right, b, l] = sides;
  if (t.w > 0 && sides.every((x) => x.w === t.w && x.color === t.color)) {
    if (visible(t.color)) { c.strokeStyle = t.color; c.lineWidth = t.w; outline(shared ? 0 : t.w / 2); c.stroke(); }      // shared: one line between two cells of a table.
    return;
  }
  const bar = (side, x, y, w, h) => { if (side.w > 0 && visible(side.color)) { c.fillStyle = side.color; c.fillRect(x, y, w, h); } };
  bar(t, r.left, r.top, r.width, t.w);
  bar(b, r.left, r.bottom - b.w, r.width, b.w);
  bar(l, r.left, r.top, l.w, r.height);
  bar(right, r.right - right.w, r.top, right.w, r.height);
}

/** The check box of a line in the Names list: its ::before, at the left end of the line and halfway down. */
function drawMark(c, el, s, r) {
  const m = getComputedStyle(el, '::before');
  const w = px(m.width), h = px(m.height);
  if (/^(none|normal)$/.test(m.content) || !w || !h) return;
  const left = r.left + px(s.borderLeftWidth) + px(s.paddingLeft), top = r.top + (r.height - h) / 2;
  drawBox(c, m, { left, top, right: left + w, bottom: top + h, width: w, height: h });
  const text = m.content.replace(/^"|"$/g, '');
  if (!text) return;
  c.font = `${m.fontWeight} ${m.fontSize} ${m.fontFamily}`;
  c.fillStyle = m.color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, left + w / 2, top + h / 2 + 0.5);
}

function drawCheck(c, el, r) {
  c.strokeStyle = '#555';
  c.lineWidth = 1;
  c.fillStyle = '#fff';
  c.beginPath();
  if (el.type === 'radio') c.arc(r.left + r.width / 2, r.top + r.height / 2, r.width / 2 - 0.5, 0, 2 * Math.PI); else c.rect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
  c.fill();
  c.stroke();
  if (!el.checked) return;
  c.beginPath();
  if (el.type === 'radio') { c.fillStyle = '#1e78ff'; c.arc(r.left + r.width / 2, r.top + r.height / 2, r.width / 4, 0, 2 * Math.PI); c.fill(); return; }
  c.strokeStyle = '#1e78ff';
  c.lineWidth = 2;
  c.moveTo(r.left + r.width * 0.2, r.top + r.height * 0.5);
  c.lineTo(r.left + r.width * 0.42, r.top + r.height * 0.75);
  c.lineTo(r.left + r.width * 0.8, r.top + r.height * 0.25);
  c.stroke();
}

function drawSlider(c, el, r) {
  const y = r.top + r.height / 2, knob = 8, min = px(el.min), max = px(el.max);
  const x = r.left + knob + (r.width - 2 * knob) * (max > min ? (px(el.value) - min) / (max - min) : 0);
  c.fillStyle = '#d0d0d0';
  c.fillRect(r.left, y - 3, r.width, 6);
  c.fillStyle = el.disabled ? '#a0a0a0' : '#1e78ff';
  c.fillRect(r.left, y - 3, x - r.left, 6);
  c.beginPath();
  c.arc(x, y, knob, 0, 2 * Math.PI);
  c.fill();
}

/** The texts directly in el, each line where the browser put it. */
function drawTexts(c, el, s) {
  c.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  c.fillStyle = s.color;
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  const halo = s.textShadow !== 'none' && /rgba?\([^)]*\)/.exec(s.textShadow)?.[0];     // The words of the Names list stand on the map with a white edge.
  if (halo) { c.strokeStyle = halo; c.lineWidth = 4; c.lineJoin = 'round'; }
  const range = document.createRange();
  for (const node of el.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.data) continue;
    let line = null, at = 0;
    const flush = () => {
      if (line && line.text.trim()) {
        const m = c.measureText('x'), y = line.top + (line.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
        if (halo) c.strokeText(line.text, line.left, y);
        c.fillText(line.text, line.left, y);
      }
      line = null;
    };
    for (const ch of node.data) {                       // By character: a line may break anywhere.
      range.setStart(node, at);
      range.setEnd(node, at += ch.length);
      const r = range.getClientRects()[0];
      if (!r || !r.width || /[\n\r\t]/.test(ch) && !/^(normal|nowrap)$/.test(s.whiteSpace)) { if (ch === '\t' || ch === '\n') flush(); continue; }
      if (line && (Math.abs(r.top - line.top) > 2 || r.left < line.right - 2)) flush();
      line ??= { text: '', left: r.left, top: r.top, height: r.height };
      line.text += /\s/.test(ch) ? ' ' : ch;
      line.right = r.right;
    }
    flush();
  }
}

/** The text typed in a box: laid out by the browser in a stand-in of the same size, for a moment. */
function drawTyped(c, el, s, r) {
  const list = el.tagName === 'SELECT', hint = !list && !el.value;
  const text = list ? el.selectedOptions[0]?.text ?? '' : el.value || el.placeholder;
  if (list && el.size < 2) {                            // The arrow of a list.
    const x = r.right - px(s.borderRightWidth) - 11, y = r.top + r.height / 2;
    c.fillStyle = s.color;
    c.beginPath();
    c.moveTo(x - 4, y - 2);
    c.lineTo(x + 4, y - 2);
    c.lineTo(x, y + 3);
    c.fill();
  }
  if (!text) return;
  const many = el.tagName === 'TEXTAREA', twin = document.createElement('div');
  twin.style.cssText = `position:fixed;box-sizing:border-box;margin:0;overflow:hidden;border-style:solid;border-color:transparent;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:-1`;
  for (const p of ['font', 'color', 'textAlign', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']) twin.style[p] = s[p];
  if (hint) twin.style.color = '#757575';
  twin.style.whiteSpace = many ? s.whiteSpace : 'pre';
  twin.style.overflowWrap = s.overflowWrap;
  if (!many) twin.style.lineHeight = `${Math.max(1, r.height - px(s.borderTopWidth) - px(s.borderBottomWidth) - px(s.paddingTop) - px(s.paddingBottom))}px`;
  twin.textContent = text;
  document.body.append(twin);
  twin.scrollTop = el.scrollTop;
  c.beginPath();
  c.rect(r.left, r.top, r.width, r.height);
  c.clip();
  drawTexts(c, twin, getComputedStyle(twin));
  twin.remove();
}

/** Every <svg> on the screen as a picture: Map(svg => image). */
async function svgPictures() {
  const pictures = new Map();
  await Promise.all([...document.body.querySelectorAll('svg')].map(async (svg) => {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const copy = svg.cloneNode(true);
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('width', r.width * 3);
    copy.setAttribute('height', r.height * 3);
    copy.style.color = getComputedStyle(svg).color;
    const image = new Image();
    image.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
    try { await image.decode(); pictures.set(svg, image); } catch { /* The page is saved without this drawing. */ }
  }));
  return pictures;
}

export function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The browser could not make the picture.'))), type, quality);
  });
}

/** A one-page PDF file (Blob) with the picture of the page, size inches {w, h}.  No loss: 24-bit color, Flate (a
 *  browser without CompressionStream: JPEG). */
export async function pagePdf(canvas, size) {
  const w = canvas.width, h = canvas.height;
  let packed, filter;
  if (typeof CompressionStream === 'function') {
    const rgba = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
    packed = new Uint8Array(await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    filter = '/FlateDecode';
  } else {
    packed = new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', 0.95)).arrayBuffer());
    filter = '/DCTDecode';
  }
  const pts = (inches) => String(Math.round(inches * 7200) / 100);
  const pw = pts(size.w), ph = pts(size.h);
  const draw = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
  const parts = [], starts = [];
  let at = 0;
  const put = (x) => { parts.push(x); at += x.length; };          // Text is ASCII: one byte a character.
  const begin = (s) => { starts.push(at); put(`${starts.length} 0 obj\n${s}`); };
  put('%PDF-1.4\n');
  begin('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  begin(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n`);
  begin(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
  begin(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter ${filter} /Length ${packed.length} >>\nstream\n`);
  put(packed);
  put('\nendstream\nendobj\n');
  const xref = at;
  put('xref\n0 6\n0000000000 65535 f \n' + starts.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join(''));
  put(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
