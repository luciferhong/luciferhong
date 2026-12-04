// 홍부 3D 시험판(hongbu3d.html) 전용: 네이버 GL 지도 위에 건물 입체·음영·높이 색 띠를 얹는다(3D 에서는 땅도 솟는다)
(function () {
  "use strict";
  var DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
  var OFM = "https://tiles.openfreemap.org/planet";
  var BANDS = [[0, "#e4efd8"], [20, "#cfe5ae"], [35, "#f1e89c"], [50, "#f6d07a"], [65, "#eeb062"], [80, "#dd8d52"], [100, "#c26d49"], [130, "#9c5443"]];
  // 자연색 바탕의 땅 색: 낮은 곳은 회베이지, 높은 곳으로 갈수록 은은하게 짙어진다
  var NATURAL = [[0, "#e6e3da"], [30, "#dedacd"], [70, "#cfcab6"], [120, "#bbb59d"], [200, "#a39e86"]];
  var MAXTILT = 75; // 지도 기본 한도(60°)보다 눕혀 지상에 가까운 시점에서 경사가 보이게 한다
  var HOME = 56; // 처음 3D 로 들어갈 때와 기울기 초기화 때의 기울기
  // 설정: 아래는 처음 값. 사용자가 바꾼 항목만 저장해 다음 방문에 되살린다(회전은 늘 0 에서 시작)
  var opt = { tilt: HOME, hill: true, exag: 1.4, lite: true, theme: false, bld: true, color: true, shade: false, band: false, alpha: 0.8 };
  var OPTKEY = "hongbu3d.opt", saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(OPTKEY)) || {};
    if (saved.color === undefined && localStorage.getItem("hongbu3d.color") === "0") saved.color = false;
  } catch (e) { saved = {}; }
  Object.keys(opt).forEach(function (k) { if (typeof saved[k] === typeof opt[k]) opt[k] = saved[k]; });
  function keep(k, v) {
    opt[k] = saved[k] = v;
    try { localStorage.setItem(OPTKEY, JSON.stringify(saved)); } catch (e) { }
  }
  var lastGl = null, relief = null, reliefBusy = false, reliefAgain = false, reliefTimer = 0;
  var moving = false, endTimer = 0, frame = 0, hiddenPane = null;
  var touch = null; // 두 손가락 조작 상태

  var css = document.createElement("style");
  css.textContent =
    "#h3bar{position:fixed;right:10px;bottom:40px;z-index:10055;display:flex;gap:6px;align-items:flex-end}" +
    "#h3col{display:flex;flex-direction:column;align-items:center;gap:6px}#h3bar #h3home{display:none;white-space:nowrap}" +
    "#h3bar button{height:36px;padding:0 12px;border:0;border-radius:18px;background:#fff;color:#2f4b6e;font-weight:700;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.35);cursor:pointer}" +
    "#h3bar #h3btn{display:flex;gap:2px;align-items:center;padding:3px}" +
    "#h3btn span{display:block;min-width:34px;line-height:30px;border-radius:15px;text-align:center}#h3btn span.on{background:#2f4b6e;color:#fff}" +
    "#h3pan{position:fixed;right:10px;bottom:84px;z-index:10061;width:236px;max-height:calc(100vh - 200px);overflow:auto;padding:10px 12px;border-radius:10px;background:#fff;color:#222;font-size:12px;line-height:1.5;box-shadow:0 4px 18px rgba(0,0,0,.35);display:none;text-align:left}" +
    "#h3pan label{display:block;margin:3px 0;font-weight:400}#h3pan input[type=range]{width:100%;margin:0}" +
    "#h3pan button{margin:2px 4px 2px 0;padding:5px 10px;border:1px solid #bbb;border-radius:6px;background:#f6f6f6;cursor:pointer;font-size:12px}" +
    "#h3leg{display:none;flex-wrap:wrap;gap:2px 8px}#h3leg i{display:inline-block;width:11px;height:11px;margin-right:3px;vertical-align:-1px}" +
    "#h3msg{margin-top:6px;color:#b0382c;white-space:pre-wrap;word-break:break-all}";
  document.head.appendChild(css);

  var bar = document.createElement("div");
  bar.id = "h3bar";
  bar.innerHTML = '<div id="h3col"><button type="button" id="h3home" title="회전과 기울기를 처음 상태로">기울기 초기화</button>' +
    '<button type="button" id="h3btn" title="2D / 3D 전환"><span data-v="2" class="on">2D</span><span data-v="3">3D</span></button></div>' +
    '<button type="button" id="h3set" title="3D 설정">⚙</button>';
  var pan = document.createElement("div");
  pan.id = "h3pan";
  pan.innerHTML =
    '<label>기울기 <span id="h3tv">0</span>°<input type="range" data-h3="h3tilt" min="0" max="' + MAXTILT + '" step="1" value="0"></label>' +
    '<label>회전 <span id="h3rv">0</span>°<input type="range" data-h3="h3rot" min="-180" max="180" step="1" value="0"></label>' +
    '<button type="button" data-h3="h3rreset">회전 초기화</button>' +
    '<label><input type="checkbox" data-h3="h3hill" checked> 언덕 경사 표현</label>' +
    '<div data-h3="h3exagbox" style="margin:3px 0">언덕 높이 <span id="h3xv">1.4</span>배' +
    '<button type="button" data-h3="h3xq" title="언덕 높이 설명" style="margin-left:4px;padding:0 3px;border:0;background:none;vertical-align:middle">❓</button>' +
    '<input type="range" data-h3="h3exag" min="1" max="3" step="0.1" value="1.4" aria-label="언덕 높이">' +
    '<div data-h3="h3xhelp" style="display:none;margin-top:4px;padding:7px 9px;border-radius:6px;background:#f2f5f9;color:#333">' +
    '땅의 높낮이를 몇 배로 부풀려 보일지 정합니다. 건물 높이는 그대로입니다.<br>' +
    '예) 높이 차 50m, 경사 10%(약 6°)인 언덕<br>' +
    '· <b>1배</b>: 50m, 약 6° (실제 비율)<br>' +
    '· <b>1.4배</b>: 70m, 약 8° (처음 값)<br>' +
    '· <b>2배</b>: 100m, 약 11°<br>' +
    '· <b>3배</b>: 150m, 약 17°<br>' +
    '배수가 클수록 언덕이 잘 드러나지만 실제보다 가팔라 보입니다.</div></div>' +
    '<label><input type="checkbox" data-h3="h3lite" checked> 움직이는 동안 가볍게(마커 잠시 숨김)</label>' +
    '<label><input type="checkbox" data-h3="h3theme" checked> 자연색 바탕(옥수동 시험 페이지 색감)</label>' +
    '<label><input type="checkbox" data-h3="h3bld" checked> 건물 입체</label>' +
    '<label><input type="checkbox" data-h3="h3color"> 단지별 색 구분</label>' +
    '<label><input type="checkbox" data-h3="h3shade" checked> 언덕 음영</label>' +
    '<label><input type="checkbox" data-h3="h3band"> 높이별 색 띠(분석용)</label>' +
    '<label data-h3="h3alphabox">색 띠 진하기<input type="range" data-h3="h3alpha" min="0.15" max="1" step="0.05" value="0.8"></label>' +
    '<div id="h3leg">' + BANDS.map(function (b) { return "<span><i style=\"background:" + b[1] + "\"></i>" + b[0] + "m~</span>"; }).join("") + "</div>" +
    '<div style="margin-top:6px;color:#666">지도에서 <b>우클릭한 채 끌기</b>: 좌우 = 회전, 위아래 = 기울기</div>' +
    '<div style="margin-top:4px;color:#666">터치: <b>한 손가락을 길게 터치</b>하고 다른 손가락을 <b>위아래로</b> = 기울기, <b>좌우로</b> = 회전</div>' +
    '<div style="margin-top:6px;color:#666">지형·건물·음영은 3D 에서만 보입니다.<br>언덕에서는 홍부 마커가 건물과 어긋나 보일 수 있습니다.<br>건물: OpenStreetMap · OpenFreeMap / 높이: AWS Terrain Tiles</div>' +
    '<div id="h3msg"></div>';
  document.body.appendChild(bar);
  document.body.appendChild(pan);
  // 홍부는 id 가 있는 입력값을 저장·복원한다 → 이 패널의 입력은 id 없이 data-h3 로 찾는다
  function $(id) { return document.getElementById(id) || pan.querySelector('[data-h3="' + id + '"]'); }
  var seen = {};
  function msg(t) {
    if (seen[t]) return;
    seen[t] = 1;
    if (Object.keys(seen).length > 8) return;
    $("h3msg").textContent += t + "\n";
    console.warn("[3d]", t);
  }
  function attempt(name, fn) {
    try { fn(); } catch (e) { msg(name + " 실패: " + (e && e.message || e)); }
  }

  function firstSymbol(gl) {
    var ls = (gl.getStyle() && gl.getStyle().layers) || [];
    for (var i = 0; i < ls.length; i++) if (ls[i].type === "symbol") return ls[i].id;
    return undefined;
  }

  // 지형: 3D 에서만 올린다(기본 1.4배, 설정에서 1배 = 실제 비율). 같은 값을 다시 넣으면 지형을 새로 만들기 때문에 바뀔 때만 부른다
  var terOn = 0; // 지금 올라가 있는 배율(0 = 평평)
  function showTerrain(gl, three) {
    var x = three && opt.hill ? opt.exag : 0;
    if (!gl.setTerrain || !gl.getSource("h3-dem") || x === terOn) return;
    gl.setTerrain(x ? { source: "h3-dem", exaggeration: x } : null);
    terOn = x;
  }

  function unlockTilt(gl) {
    attempt("기울기 한도", function () { if (gl.transform && gl.transform._maxPitch < MAXTILT) gl.transform._maxPitch = MAXTILT; });
  }
  // 많이 눕히면 지평선 위가 비므로 지도 뒤에 하늘색을 깐다
  function sky(gl, three) {
    var el = gl.getContainer && gl.getContainer();
    if (el) el.style.background = three ? "linear-gradient(#8fbce8,#e4f0f9 22%,#e6e3da 45%)" : "";
  }

  function ensure(gl) {
    attempt("지형 자료", function () {
      if (!gl.getSource("h3-dem")) gl.addSource("h3-dem", { type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: "terrarium" });
    });
    attempt("건물", function () {
      if (!gl.getSource("h3-ofm")) gl.addSource("h3-ofm", { type: "vector", url: OFM });
      addTheme(gl);
      if (!gl.getLayer("h3-bld")) gl.addLayer({ id: "h3-bld", type: "fill-extrusion", source: "h3-ofm", "source-layer": "building", minzoom: 13,
        paint: { "fill-extrusion-color": "#ddd7cb", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 1 } });
    });
    apply();
  }

  // 자연색 바탕: 네이버 바탕(글자 층 아래)을 옥수동 시험 페이지 색의 층으로 덮는다. 네이버 글자·표시는 그대로 위에 남는다
  var ROADS = [["minor", ["minor", "busway"], "#f7f6f2", "#bdb9ae", 1.4, 6], ["tertiary", ["tertiary"], "#fbf6e2", "#b5ab8a", 3, 11],
    ["main", ["primary", "secondary"], "#f3da8e", "#a8894a", 5, 18], ["highway", ["motorway", "trunk"], "#e9bd8c", "#9f764b", 5.5, 18]];
  var themeIds = [], baseLight, lightOn = false;
  function width(a, b, extra) { return ["interpolate", ["exponential", 1.5], ["zoom"], 12, a * 0.45 + extra, 14, a + extra, 17, b + extra * 1.5]; }
  function addTheme(gl) {
    if (gl.getLayer("h3-water")) return;
    var before = firstSymbol(gl);
    themeIds = [];
    function add(l) {
      if (l.type !== "background") l.source = "h3-ofm";
      if (l.id !== "h3-water") themeIds.push(l.id);
      gl.addLayer(l, before);
    }
    function cls(list) { return ["match", ["get", "class"], list, true, false]; }
    // 아래부터: 바탕 → (땅 색 그림) → 숲·공원·학교 → (음영 그림) → 물 → 길
    add({ id: "h3-bg", type: "background", paint: { "background-color": "#e6e3da" } });
    add({ id: "h3-wood", type: "fill", "source-layer": "landcover", filter: cls(["wood", "grass"]), paint: { "fill-color": "#7d9a68", "fill-opacity": 0.75 } });
    add({ id: "h3-park", type: "fill", "source-layer": "park", paint: { "fill-color": "#7d9a68", "fill-opacity": 0.45 } });
    add({ id: "h3-school", type: "fill", "source-layer": "landuse", filter: cls(["school", "kindergarten", "college", "university"]), paint: { "fill-color": "#cdbf9f", "fill-opacity": 0.7 } });
    attempt("음영", function () {
      if (!gl.getSource("h3-shade-dem")) gl.addSource("h3-shade-dem", { type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: "terrarium" });
      gl.addLayer({ id: "h3-shade", type: "hillshade", source: "h3-shade-dem", paint: { "hillshade-exaggeration": 0.75, "hillshade-illumination-direction": 315, "hillshade-illumination-anchor": "map",
        "hillshade-shadow-color": "#38342c", "hillshade-highlight-color": "#fbf8ee", "hillshade-accent-color": "#5c5644" } }, before);
    });
    add({ id: "h3-water", type: "fill", "source-layer": "water", paint: { "fill-color": "#8fadbd", "fill-opacity": 1 } });
    add({ id: "h3-path", type: "line", "source-layer": "transportation", minzoom: 14, filter: cls(["path", "track"]), paint: { "line-color": "#8d7b5c", "line-width": 0.8, "line-opacity": 0.45, "line-dasharray": [2, 2] } });
    add({ id: "h3-service", type: "line", "source-layer": "transportation", minzoom: 13, filter: cls(["service"]), paint: { "line-color": "#ffffff", "line-width": 1.2, "line-opacity": 0.7 } });
    ["case", "fill"].forEach(function (kind) {
      ROADS.forEach(function (r) {
        add({ id: "h3-road-" + r[0] + "-" + kind, type: "line", "source-layer": "transportation",
          filter: ["all", cls(r[1]), ["!=", ["get", "brunnel"], "tunnel"]], layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": kind === "case" ? r[3] : r[2], "line-width": width(r[4], r[5], kind === "case" ? 2.4 : 0) } });
      });
    });
    add({ id: "h3-rail", type: "line", "source-layer": "transportation", filter: cls(["rail", "transit"]), paint: { "line-color": "#6f747c", "line-width": 1.5, "line-dasharray": [3, 2] } });
  }
  function showTheme(gl, three) {
    var on = three && opt.theme;
    themeIds.forEach(function (id) { if (gl.getLayer(id)) gl.setLayoutProperty(id, "visibility", on ? "visible" : "none"); });
    if (gl.getLayer("h3-water")) {
      gl.setLayoutProperty("h3-water", "visibility", three && (opt.theme || opt.band || opt.shade) ? "visible" : "none");
    }
    if (gl.getLayer("h3-bld")) gl.setPaintProperty("h3-bld", "fill-extrusion-color",
      opt.theme ? ["step", ["coalesce", ["get", "render_height"], 8], "#c9c4ba", 24, "#ede8de"] : "#ddd7cb");
    if (gl.setLight && on !== lightOn) {
      if (on) { baseLight = gl.getStyle().light; gl.setLight({ anchor: "map", position: [1.4, 220, 40], intensity: 0.4, color: "#fff6e8" }); }
      else gl.setLight(baseLight || { anchor: "viewport", position: [1.15, 210, 30], intensity: 0.5, color: "#ffffff" });
      lightOn = on;
    }
  }

  // 딸린 슬라이더는 해당 항목을 켰을 때만 보인다
  function subRows() {
    $("h3exagbox").style.display = opt.hill ? "block" : "none";
    $("h3alphabox").style.display = opt.band ? "block" : "none";
  }

  function apply() {
    var gl = lastGl;
    if (!gl) return;
    var three = gl.getPitch() > 0.5; // 평면(기울기 0)에서는 얹은 것을 모두 숨겨 원래 지도처럼 보인다
    unlockTilt(gl);
    attempt("하늘", function () { sky(gl, three); });
    attempt("건물 표시", function () { if (gl.getLayer("h3-bld")) gl.setLayoutProperty("h3-bld", "visibility", three && opt.bld ? "visible" : "none"); });
    attempt("지형 표시", function () { showTerrain(gl, three); });
    attempt("바탕 표시", function () { showTheme(gl, three); });
    attempt("색 띠·음영 표시", function () { showRelief(gl, three); });
    attempt("단지색 표시", function () { if (gl.getLayer("h3-cx")) gl.setLayoutProperty("h3-cx", "visibility", three && opt.bld ? "visible" : "none"); });
    syncBar(three);
    if (three) colorSoon();
    $("h3leg").style.display = three && opt.band ? "flex" : "none";
    if (three && (opt.theme || opt.band || opt.shade)) reliefSoon();
  }

  // 땅 색: 화면 가운데 둘레의 지형 타일 5×5장으로 높이에 따른 색 그림을 만들어 깐다.
  // (언덕 음영은 지도 엔진의 hillshade 층. 둘 다 물 층 아래라 강에는 보이지 않는다)
  var tiles = {};
  function tile(z, x, y) {
    var k = z + "/" + x + "/" + y;
    if (!tiles[k]) tiles[k] = new Promise(function (ok) {
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () { ok(im); };
      im.onerror = function () { delete tiles[k]; ok(null); };
      im.src = DEM.replace("{z}", z).replace("{x}", x).replace("{y}", y);
    });
    return tiles[k];
  }
  function toRgb(b) { var n = parseInt(b[1].slice(1), 16); return [b[0], n >> 16, (n >> 8) & 255, n & 255]; }
  var RGB = BANDS.map(toRgb), NRGB = NATURAL.map(toRgb);
  // 높이 → 색: 색 띠는 계단식, 자연색은 부드럽게 이어지게
  function landColor(h) {
    if (opt.band) {
      var b = RGB[0];
      for (var q = 1; q < RGB.length && h >= RGB[q][0]; q++) b = RGB[q];
      return b;
    }
    var i = 1;
    while (i < NRGB.length - 1 && h > NRGB[i][0]) i++;
    var a = NRGB[i - 1], c = NRGB[i], t = Math.max(0, Math.min(1, (h - a[0]) / (c[0] - a[0])));
    return [0, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t, a[3] + (c[3] - a[3]) * t];
  }
  var N = 5, SRC = 256 * N;
  function showRelief(gl, three) {
    if (gl.getLayer("h3-band")) {
      gl.setLayoutProperty("h3-band", "visibility", three && (opt.theme || opt.band) ? "visible" : "none");
      gl.setPaintProperty("h3-band", "raster-opacity", opt.band ? opt.alpha : 1);
    }
    if (gl.getLayer("h3-shade")) gl.setLayoutProperty("h3-shade", "visibility", three && opt.shade ? "visible" : "none");
  }
  function reliefSoon() {
    clearTimeout(reliefTimer);
    reliefTimer = setTimeout(drawRelief, 300);
  }
  function paint(ims) {
    var cv = document.createElement("canvas");
    cv.width = cv.height = SRC;
    var g = cv.getContext("2d", { willReadFrequently: true });
    ims.forEach(function (im, k) { if (im) g.drawImage(im, (k % N) * 256, Math.floor(k / N) * 256); });
    var img = g.getImageData(0, 0, SRC, SRC), d = img.data;
    for (var p = 0; p < d.length; p += 4) {
      if (!d[p + 3]) continue;
      var h = d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768;
      if (h <= 0.5) { d[p + 3] = 0; continue; }
      var b = landColor(h);
      d[p] = b[1]; d[p + 1] = b[2]; d[p + 2] = b[3]; d[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return cv.toDataURL("image/png"); // blob: 주소는 이 지도 엔진에서 그려지지 않았다
  }
  function drawRelief() {
    var gl = lastGl;
    if (!gl || !(opt.theme || opt.band) || moving || gl.getPitch() <= 0.5 || !gl.getLayer("h3-water")) return;
    if (reliefBusy) { reliefAgain = true; return; }
    var c = gl.getCenter(), z = Math.max(7, Math.min(14, Math.floor(gl.getZoom()))), n = Math.pow(2, z), r = c.lat * Math.PI / 180;
    var x0 = Math.floor((c.lng + 180) / 360 * n) - 2, y0 = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n) - 2;
    var key = z + "/" + x0 + "/" + y0 + (opt.band ? "/b" : "/n");
    if (relief && relief.gl === gl && relief.key === key && gl.getLayer("h3-band")) return;
    var jobs = [];
    for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) jobs.push(tile(z, x0 + i, y0 + j));
    reliefBusy = true;
    Promise.all(jobs).then(function (ims) {
      if (gl !== lastGl) return;
      function lng(x) { return x / n * 360 - 180; }
      function lat(y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI; }
      var co = [[lng(x0), lat(y0)], [lng(x0 + N), lat(y0)], [lng(x0 + N), lat(y0 + N)], [lng(x0), lat(y0 + N)]];
      var url = paint(ims), src = gl.getSource("h3-band");
      if (src) src.updateImage({ url: url, coordinates: co });
      else gl.addSource("h3-band", { type: "image", url: url, coordinates: co });
      if (!gl.getLayer("h3-band")) gl.addLayer({ id: "h3-band", type: "raster", source: "h3-band", paint: { "raster-fade-duration": 0 } }, "h3-wood");
      relief = { gl: gl, key: key };
      showRelief(gl, gl.getPitch() > 0.5);
    }).catch(function (e) { msg("땅 색 실패: " + (e && e.message || e)); }).then(function () {
      reliefBusy = false;
      if (reliefAgain) { reliefAgain = false; reliefSoon(); }
    });
  }

  // 단지별 색: 건물 타일에는 단지 번호가 없다 → 화면 안 단지의 부지 경계 안에 중심이 있는 건물을 골라
  // 살짝(벽 0.6m, 지붕 3m) 키운 색 입체를 덧씌운다. 이웃 단지끼리는 다른 색
  var PAL = ["#c9917c", "#8aa9c6", "#9dbd8f", "#d9bd7a", "#b19cc4", "#7fb5ad", "#d49aa6", "#adaf76", "#959cca", "#c4a582"];
  var cxColor = {}, cxTimer = 0, cxBusy = false, cxAgain = false, cxSig = "";
  function colorSoon() {
    clearTimeout(cxTimer);
    cxTimer = setTimeout(drawColor, 450);
  }
  function rings(poly) {
    var out = [];
    (poly || []).forEach(function (g) { (g || []).forEach(function (pg) { if (pg && pg[0] && pg[0].length >= 3) out.push(pg[0]); }); });
    return out;
  }
  function inside(x, y, ring) {
    var hit = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  }
  // 외곽선을 모든 벽에서 똑같이 d(m)만큼 바깥으로 민다(안뜰 구멍은 줄인다). 비율로 키우면 얇은 동의 긴 벽은
  // 몇 cm 밖에 안 벌어져 밑의 회색 건물이 톱니 모양으로 비친다
  function grow(ring, d, hole) {
    var ky = 111320, kx = ky * Math.cos(ring[0][1] * Math.PI / 180), p = [];
    ring.forEach(function (c) {
      var q = [(c[0] - ring[0][0]) * kx, (c[1] - ring[0][1]) * ky], l = p[p.length - 1];
      if (!l || Math.abs(q[0] - l[0]) + Math.abs(q[1] - l[1]) > 0.01) p.push(q);
    });
    if (p.length > 1 && Math.abs(p[0][0] - p[p.length - 1][0]) + Math.abs(p[0][1] - p[p.length - 1][1]) <= 0.01) p.pop();
    var n = p.length;
    if (n < 3) return ring;
    var area = 0;
    for (var i = 0; i < n; i++) area += p[i][0] * p[(i + 1) % n][1] - p[(i + 1) % n][0] * p[i][1];
    var side = (area > 0 ? 1 : -1) * (hole ? -1 : 1);
    function normal(a, b) { var x = b[0] - a[0], y = b[1] - a[1], len = Math.sqrt(x * x + y * y); return [side * y / len, -side * x / len]; }
    var out = p.map(function (v, i) {
      var a = normal(p[(i + n - 1) % n], v), b = normal(v, p[(i + 1) % n]);
      var k = d / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]); // 뾰족한 모서리는 길게 뻗지 않게 제한
      return [ring[0][0] + (v[0] + (a[0] + b[0]) * k) / kx, ring[0][1] + (v[1] + (a[1] + b[1]) * k) / ky];
    });
    out.push(out[0]);
    return out;
  }
  function pickColor(a, list) {
    if (cxColor[a.id] != null) return cxColor[a.id];
    var used = PAL.map(function () { return 0; });
    list.forEach(function (o) {
      if (o === a || cxColor[o.id] == null) return;
      var dx = (o.lng - a.lng) * 88000, dy = (o.lat - a.lat) * 111000, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 450) used[cxColor[o.id]] += 450 - d;
    });
    var start = (Number(a.id) || 0) % PAL.length, best = start;
    for (var k = 1; k < PAL.length; k++) { var i = (start + k) % PAL.length; if (used[i] < used[best]) best = i; }
    return (cxColor[a.id] = best);
  }
  // 지도 자료에 높이가 없는 건물(타일 기본값 5m)은 단지 최고층 기준으로 세운다
  var floors = null;
  fetch("hongbu3d_floors.json").then(function (r) {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }).then(function (j) { floors = j; colorSoon(); }).catch(function (e) { msg("최고층 파일 읽기 실패: " + (e && e.message || e)); });
  function areaM2(ring) {
    var ky = 111320, kx = ky * Math.cos(ring[0][1] * Math.PI / 180), s = 0;
    for (var i = 0; i < ring.length - 1; i++) s += (ring[i][0] - ring[0][0]) * kx * (ring[i + 1][1] - ring[0][1]) * ky - (ring[i + 1][0] - ring[0][0]) * kx * (ring[i][1] - ring[0][1]) * ky;
    return Math.abs(s) / 2;
  }
  // 건물 타일에 아직 없는 아파트 동: 네이버 지도가 화면용으로 받아 둔 건물 도형(층수 포함)을 읽어 세운다.
  // 따로 요청하거나 저장하지 않는다
  function inLL(x, y, ring) {
    var hit = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }
  function boxOf(ring) {
    var b = [999, 999, -999, -999];
    ring.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); });
    return b;
  }
  function tileBox(t) {
    var n = Math.pow(2, t.z);
    function lat(y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI; }
    return [t.x / n * 360 - 180, lat(t.y + 1), (t.x + 1) / n * 360 - 180, lat(t.y)];
  }
  // 타일 가장자리 여유분이 겹치지 않게 도형을 자기 타일 범위로 자른다
  function clipRing(ring, box) {
    var out = ring.slice(0, -1);
    [[0, box[0], 1], [1, box[1], 1], [0, box[2], -1], [1, box[3], -1]].forEach(function (e) {
      var k = e[0], v = e[1], sign = e[2], next = [];
      out.forEach(function (p, i) {
        var q = out[(i + 1) % out.length], a = (p[k] - v) * sign >= 0, b = (q[k] - v) * sign >= 0;
        if (a) next.push(p);
        if (a !== b) { var t = (v - p[k]) / (q[k] - p[k]); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      });
      out = next;
    });
    if (out.length < 3) return null;
    out.push(out[0]);
    return out;
  }
  function addCells(grid, item, box, size) {
    for (var i = Math.floor(box[0] / size); i <= Math.floor(box[2] / size); i++)
      for (var j = Math.floor(box[1] / size); j <= Math.floor(box[3] / size); j++) (grid[i + "," + j] || (grid[i + "," + j] = [])).push(item);
  }
  function findAt(grid, x, y, size) {
    var c = grid[Math.floor(x / size) + "," + Math.floor(y / size)] || [];
    for (var i = 0; i < c.length; i++) if (inLL(x, y, c[i].ring)) return c[i];
    return null;
  }
  function naverApts(gl) {
    var out = [], seen = {};
    if (!gl.getSource("sample")) return out;
    gl.querySourceFeatures("sample", { sourceLayer: "buld_polygon" }).forEach(function (f) {
      var pr = f.properties || {}, g = f.geometry;
      if (!/아파트|주상복합/.test(pr.cate2 || "")) return;
      var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      var tb = f.tile ? tileBox(f.tile) : null;
      polys.forEach(function (poly) {
        var cut = tb ? poly.map(function (r) { return clipRing(r, tb); }) : poly;
        if (!cut[0] || cut[0].length < 4) return;
        cut = cut.filter(Boolean);
        var ring = cut[0], box = boxOf(ring), key = box.map(function (v) { return v.toFixed(6); }).join() + "," + pr.etc;
        if (seen[key]) return;
        seen[key] = 1;
        var x = 0, y = 0, n = ring.length - 1;
        for (var i = 0; i < n; i++) { x += ring[i][0]; y += ring[i][1]; }
        out.push({ poly: cut, ring: ring, box: box, x: x / n, y: y / n, floor: +pr.etc || 0 });
      });
    });
    return out;
  }
  // 도형 안에 고르게 찍은 점의 20% 넘게가 건물 타일의 건물 위면 이미 그려진 동으로 본다
  function covered(a, grid, size) {
    var total = 0, hit = 0, b = a.box;
    for (var i = 0; i < 7; i++) for (var j = 0; j < 7; j++) {
      var x = b[0] + (b[2] - b[0]) * (i + 0.5) / 7, y = b[1] + (b[3] - b[1]) * (j + 0.5) / 7;
      if (!inLL(x, y, a.ring)) continue;
      total++;
      if (findAt(grid, x, y, size)) hit++;
    }
    return total ? hit > total * 0.2 : !!findAt(grid, a.x, a.y, size);
  }
  function drawColor() {
    var gl = lastGl;
    if (!gl || !opt.bld || moving || gl.getPitch() <= 0.5 || gl.getZoom() < 13) return;
    if (cxBusy) { cxAgain = true; return; }
    if (typeof __aptInBounds !== "function" || typeof __bndGet !== "function") { msg("단지 경계를 읽을 수 없어 단지색을 쓸 수 없습니다."); return; }
    var b = gl.getBounds(), c = gl.getCenter(), pad = 0.004;
    function pt(lat, lng) { return { lat: function () { return lat; }, lng: function () { return lng; } }; }
    var list = __aptInBounds({
      getSW: function () { return pt(b.getSouth() - pad, b.getWest() - pad); },
      getNE: function () { return pt(b.getNorth() + pad, b.getEast() + pad); }
    });
    function far(a) { var dx = (a.lng - c.lng) * 0.8, dy = a.lat - c.lat; return dx * dx + dy * dy; }
    list = list.slice().sort(function (p, q) { return far(p) - far(q); }).slice(0, 300); // 화면 가운데에서 가까운 단지부터
    cxBusy = true;
    Promise.resolve(__bndGet(list.map(function (a) { return a.id; }))).then(function (recs) {
      if (moving || gl !== lastGl) return;
      var CELL = 0.003, grid = {};
      var apts = naverApts(gl), aptGrid = {}, osmGrid = {};
      apts.forEach(function (a) { addCells(aptGrid, a, a.box, CELL); });
      list.forEach(function (a) {
        var rec = recs[String(a.id)];
        if (!rec) return;
        var color = PAL[pickColor(a, list)];
        rings(rec.poly).forEach(function (r) {
          var x0 = 999, y0 = 999, x1 = -999, y1 = -999;
          r.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
          var item = { r: r, c: color, f: floors && floors[String(a.id)] || 0 };
          for (var i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
            for (var j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) (grid[i + "," + j] || (grid[i + "," + j] = [])).push(item);
        });
      });
      var feats = [], seenB = {}, sum = 0;
      function complexAt(x, y) {
        var c = grid[Math.floor(x / CELL) + "," + Math.floor(y / CELL)] || [];
        for (var k = 0; k < c.length; k++) if (inside(x, y, c[k].r)) return c[k];
        return null;
      }
      apts.forEach(function (a) { var cx = complexAt(a.x, a.y); if (cx) cx.nv = true; });
      function plain(h) { return !opt.theme ? "#ddd7cb" : h < 24 ? "#c9c4ba" : "#ede8de"; }
      gl.querySourceFeatures("h3-ofm", { sourceLayer: "building" }).forEach(function (f) {
        var g = f.geometry, pr = f.properties || {};
        var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
        polys.forEach(function (poly) {
          var ring = poly[0];
          if (!ring || ring.length < 4) return;
          var x = 0, y = 0, n = ring.length - 1;
          for (var i = 0; i < n; i++) { x += ring[i][0]; y += ring[i][1]; }
          x /= n; y /= n;
          var h = pr.render_height != null ? +pr.render_height : 8;
          // 높이 없는 도형이 네이버 동과 어긋나 있으면(동 중심 밖) 그 동을 이미 그린 것으로 치지 않는다 → 네이버 동 도형이 층수대로 선다
          var own = h <= 5 && complexAt(x, y);
          if (areaM2(ring) >= 150 && !(own && own.nv && !findAt(aptGrid, x, y, CELL))) addCells(osmGrid, { ring: ring }, boxOf(ring), CELL);
          var cand = grid[Math.floor(x / CELL) + "," + Math.floor(y / CELL)];
          if (!cand) return;
          var key = x.toFixed(5) + "," + y.toFixed(5) + "," + h;
          if (seenB[key]) return;
          for (var k = 0; k < cand.length; k++) {
            if (!inside(x, y, cand[k].r)) continue;
            seenB[key] = 1;
            // 경비실 같은 작은 건물(120㎡ 미만)은 올리지 않는다
            // 네이버 동 도형이 겹치면 그 동의 층수를 쓰고, 동 도형이 있는 단지의 나머지 낮은 건물은 올리지 않는다
            var fix = h <= 5 && areaM2(ring) >= 120, fl = 0;
            if (fix) { var nv = findAt(aptGrid, x, y, CELL); fl = nv && nv.floor > 2 ? nv.floor : cand[k].nv ? 0 : cand[k].f; }
            fix = fix && fl > 2;
            if (!fix && !opt.color) break;
            if (fix) h = fl * 3;
            sum += x + y + h;
            var color = opt.color ? cand[k].c : plain(h);
            // 지붕 여유 3m: 언덕에서는 덧씌운 입체와 밑의 회색 건물이 바닥 높이를 따로 잡아(특히 타일 경계에 걸친 동) 밑의 지붕이 뚫고 나온다
            feats.push({ type: "Feature", properties: { c: color, h: h + 3, b: +pr.render_min_height || 0 },
              geometry: { type: "Polygon", coordinates: poly.map(function (rr, ri) { return grow(rr, 0.6, ri > 0); }) } });
            break;
          }
        });
      });
      apts.forEach(function (a) {
        if (covered(a, osmGrid, CELL)) return;
        var cx = complexAt(a.x, a.y), fl = a.floor || (cx && cx.f) || 0;
        if (fl < 1) return;
        var h = fl * 3;
        sum += a.x + a.y + h;
        feats.push({ type: "Feature", properties: { c: opt.color && cx ? cx.c : plain(h), h: h, b: 0 }, geometry: { type: "Polygon", coordinates: a.poly } });
      });
      var sig = feats.length + ":" + sum.toFixed(4) + (opt.color ? "c" : opt.theme ? "t" : "p");
      if (sig === cxSig && gl.getLayer("h3-cx")) return;
      var data = { type: "FeatureCollection", features: feats };
      attempt("단지색", function () {
        var src = gl.getSource("h3-cx");
        if (src) src.setData(data);
        // buffer 0 · maxzoom 14: 타일 가장자리 여유분이 있으면 지형 위에서 벽 없는 지붕만 떠 보인다. 건물 타일과 같은 z14 로 나눈다
        else gl.addSource("h3-cx", { type: "geojson", data: data, buffer: 0, maxzoom: 14 });
        if (!gl.getLayer("h3-cx")) gl.addLayer({ id: "h3-cx", type: "fill-extrusion", source: "h3-cx", minzoom: 13,
          paint: { "fill-extrusion-color": ["get", "c"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": ["get", "b"], "fill-extrusion-opacity": 0.96 } }, firstSymbol(gl));
        gl.setLayoutProperty("h3-cx", "visibility", opt.bld && gl.getPitch() > 0.5 ? "visible" : "none");
        cxSig = sig;
      });
    }).catch(function (e) { msg("단지색 실패: " + (e && e.message || e)); }).then(function () {
      cxBusy = false;
      if (cxAgain) { cxAgain = false; colorSoon(); }
    });
  }

  // 많이 눕히면 화면이 지평선까지 담겨 먼 곳의 마커가 위쪽에 몰린다. 마커를 고르는 '보이는 범위'를 중심 가까이로 좁힌다.
  var NEARPITCH = 45; // 이 기울기를 넘으면 좁힌다
  var NEAR = { side: 0.6, back: 0.9, front: 1.1 }; // 중심에서 좌우(화면 폭의 배수)·뒤·앞(화면 높이의 배수), 평면일 때의 거리 기준
  function nearBounds(gl) {
    var box = gl.getContainer(), w = box.clientWidth, h = box.clientHeight, c = gl.getCenter();
    var rad = Math.PI / 180, mpp = 78271.517 * Math.cos(c.lat * rad) / Math.pow(2, gl.getZoom());
    var b = gl.getBearing() * rad, s = Math.sin(b), k = Math.cos(b), lat = [], lng = [];
    [[-NEAR.side, -NEAR.back], [NEAR.side, -NEAR.back], [-NEAR.side, NEAR.front], [NEAR.side, NEAR.front]].forEach(function (q) {
      var x = q[0] * w * mpp, y = q[1] * h * mpp; // x: 화면 오른쪽, y: 화면 위쪽(m)
      lat.push(c.lat + (y * k - x * s) / 111320);
      lng.push(c.lng + (y * s + x * k) / (111320 * Math.cos(c.lat * rad)));
    });
    return new naver.maps.LatLngBounds(
      new naver.maps.LatLng(Math.min.apply(null, lat), Math.min.apply(null, lng)),
      new naver.maps.LatLng(Math.max.apply(null, lat), Math.max.apply(null, lng)));
  }
  function nearOnly(m) {
    if (m.__h3Near) return;
    var full = m.getBounds;
    m.__h3Near = true;
    m.getBounds = function () {
      var gl = this._mapbox;
      if (gl && gl.getPitch() > NEARPITCH) {
        try { return nearBounds(gl); } catch (e) { }
      }
      return full.apply(this, arguments);
    };
  }

  // 지도가 새로 만들어지거나(백지도 전환) 스타일이 바뀌면 다시 얹는다
  var tries = 0;
  setInterval(function () {
    var m = window.map, gl = m && m._mapbox;
    if (!gl) {
      if (++tries === 20) msg("3D 지도 엔진이 준비되지 않았습니다(기기에서 WebGL 사용 불가일 수 있음).");
      return;
    }
    if (!gl.style || !gl.style._loaded) return;
    attempt("마커 범위", function () { nearOnly(m); });
    if (gl !== lastGl) {
      lastGl = gl;
      cxSig = "";
      lightOn = false;
      terOn = 0;
      gl.on("sourcedata", function (e) { if ((e.sourceId === "h3-ofm" || e.sourceId === "sample") && e.isSourceLoaded && !moving && gl.getPitch() > 0.5) { colorSoon(); reliefSoon(); } });
      gl.on("moveend", function () { if (!moving && gl.getPitch() > 0.5) colorSoon(); });
      gl.on("rotatestart", startMove);
      gl.on("pitchstart", startMove);
      gl.on("rotateend", function () { endSoon(350); });
      gl.on("pitchend", function () { endSoon(350); });
      gl.on("error", function (e) { var t = String(e && e.error && e.error.message || ""); if (/h3-|openfreemap|elevation-tiles/i.test(t)) msg(t.slice(0, 160)); });
      gl.on("moveend", function () { if (!moving) reliefSoon(); });
      ensure(gl);
    } else if (!gl.getLayer("h3-bld")) {
      relief = null;
      terOn = 0;
      cxSig = "";
      ensure(gl);
    }
  }, 700);

  // 기울기·회전 중에는 홍부의 지도 갱신(idle)과 무거운 층을 쉬게 하고, 멈춘 뒤 한 번만 다시 그린다
  function showMarkers(on) {
    attempt("마커 표시", function () {
      if (!on && !hiddenPane) {
        var p = window.map.getPanes();
        hiddenPane = p && p.overlayImage;
        if (hiddenPane) hiddenPane.style.display = "none";
      } else if (on && hiddenPane) {
        hiddenPane.style.display = "";
        hiddenPane = null;
      }
    });
  }
  function startMove() {
    clearTimeout(endTimer);
    if (moving) return;
    moving = true;
    window.__h3Moving = true;
    if (opt.lite) showMarkers(false);
    apply();
  }
  function endSoon(ms) {
    clearTimeout(endTimer);
    endTimer = setTimeout(function () {
      if (!moving || (drag && drag.on) || (touch && (touch.mode === "tilt" || touch.mode === "spin"))) return; // 끄는 중에는 손을 뗄 때까지 기다린다
      moving = false;
      window.__h3Moving = false;
      showMarkers(true);
      // 슬라이더·단추 말고 다른 방법으로 평면이 된 경우에도 회전을 되돌린다
      if (lastGl && lastGl.getPitch() <= 0.5 && Math.abs(lastGl.getBearing()) > 0.1) {
        lastGl.jumpTo({ bearing: 0 });
        $("h3rot").value = 0; $("h3rv").textContent = 0;
      }
      apply();
      // 마지막으로 눕혀 둔 기울기를 기억한다(거의 평면인 값은 제외)
      if (lastGl && lastGl.getPitch() >= 10) keep("tilt", backTilt = Math.round(lastGl.getPitch()));
      attempt("지도 갱신", function () { naver.maps.Event.trigger(window.map, "idle"); });
    }, ms);
  }
  function camera(tilt, rot) {
    if (tilt <= 0) rot = 0; // 평면(2D)으로 넘어가면 회전도 처음으로
    $("h3tilt").value = tilt; $("h3tv").textContent = tilt;
    $("h3rot").value = rot; $("h3rv").textContent = rot;
    startMove();
    // 슬라이더 이벤트가 아무리 잦아도 화면 한 장에 한 번만 반영한다
    if (!frame) frame = requestAnimationFrame(function () {
      frame = 0;
      attempt("기울기", function () {
        if (lastGl) unlockTilt(lastGl);
        var t = +$("h3tilt").value, r = +$("h3rot").value;
        if (lastGl) lastGl.jumpTo({ pitch: t, bearing: r });
        else { window.map.setTilt(t); window.map.setRotation(r); }
      });
      apply();
      endSoon(350);
    });
  }
  // 우클릭한 채 끌면 회전(좌우)·기울기(위아래). 끌지 않은 우클릭은 홍부 원래 동작 그대로
  var drag = null;
  // 홍부의 우클릭 누름 처리(반경 원)는 손을 뗄 때까지 미룬다
  window.__h3Defer = function (fn) {
    if (!drag) return false;
    drag.tap = fn;
    return true;
  };
  function finishDrag() {
    var d = drag;
    if (!d) return;
    drag = null;
    if (d.on) {
      window.__h3SuppressRight = Date.now() + 400;
      endSoon(150);
    } else if (d.tap) attempt("우클릭", d.tap);
  }
  window.addEventListener("pointerdown", function (e) {
    drag = null;
    if (e.pointerType !== "mouse" || e.button !== 2 || !lastGl) return;
    var box = document.getElementById("map");
    if (!box || !box.contains(e.target)) return;
    window.__h3SuppressRight = 0;
    drag = { x: e.clientX, y: e.clientY, tilt: lastGl.getPitch(), rot: lastGl.getBearing(), on: false, tap: null };
  }, true);
  window.addEventListener("pointermove", function (e) {
    if (!drag || e.pointerType !== "mouse") return;
    if (!(e.buttons & 2)) { finishDrag(); return; }
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      drag.on = true;
    }
    window.__h3SuppressRight = Infinity;
    var tilt = Math.round(Math.max(0, Math.min(MAXTILT, drag.tilt - dy * 0.3)));
    // 위아래로 기울이다 손이 옆으로 조금 흐르는 것은 회전으로 치지 않는다(40px 여유)
    var side = dx > 40 ? dx - 40 : dx < -40 ? dx + 40 : 0;
    var rot = Math.round(((drag.rot + side * 0.35 + 540) % 360 + 360) % 360 - 180);
    if (tilt <= 0) { drag.x = e.clientX; drag.rot = 0; } // 끌다가 다시 눕히면 회전 0 에서 시작
    camera(tilt, rot);
  }, true);
  window.addEventListener("pointerup", function (e) { if (e.pointerType === "mouse" && e.button === 2) finishDrag(); }, true);
  window.addEventListener("pointercancel", finishDrag, true);
  window.addEventListener("blur", finishDrag);
  window.addEventListener("contextmenu", function (e) {
    if (Date.now() < (window.__h3SuppressRight || 0)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // 터치: 한 손가락을 대고 다른 손가락을 위아래로 = 기울기, 좌우로 = 회전, 그 밖에는 지도의 확대·이동
  function pair(list) {
    var a = list[0], b = list[1], dx = b.clientX - a.clientX, dy = b.clientY - a.clientY;
    return { x1: a.clientX, y1: a.clientY, x2: b.clientX, y2: b.clientY, id1: a.identifier, id2: b.identifier,
      dist: Math.sqrt(dx * dx + dy * dy), ang: Math.atan2(dy, dx) * 180 / Math.PI };
  }
  function turn(from, to) { return ((to - from + 540) % 360 + 360) % 360 - 180; }
  function naverGestures(on) {
    attempt("터치", function () { window.map.setOptions({ draggable: on, pinchZoom: on }); });
    if (!on) noTapZoom();
  }
  // 손가락 움직임을 지도에 넘기지 않으면 지도는 손을 뗄 때 "두 손가락 톡"으로 알고 확대한다 → 잠시 꺼 둔다
  var tapSaved = null, tapTimer = 0;
  function noTapZoom() {
    clearTimeout(tapTimer);
    if (tapSaved) return;
    attempt("톡 확대 끄기", function () {
      var m = window.map, was = function (k) { return !!(m.getOptions && m.getOptions(k)); };
      tapSaved = { disableTwoFingerTapZoom: was("disableTwoFingerTapZoom"), disableDoubleTapZoom: was("disableDoubleTapZoom") };
      m.setOptions({ disableTwoFingerTapZoom: true, disableDoubleTapZoom: true });
    });
  }
  function tapZoomLater() {
    if (!tapSaved) return;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(function () {
      var o = tapSaved;
      tapSaved = null;
      attempt("톡 확대 되돌리기", function () { window.map.setOptions(o); });
    }, 700);
  }
  function engaged() { return !!touch && (touch.mode === "tilt" || touch.mode === "spin"); }
  // 움직이는 손가락을 정하고 지금 위치를 기준점으로 삼는다
  function aim(p, mover) {
    touch.s = p;
    touch.mover = mover;
    touch.held = mover === 1 ? p.id2 : p.id1;
    // 지도가 손가락을 따라 돌게: 움직이는 손가락이 댄 손가락보다 아래에 있으면 방향이 반대
    touch.sign = (mover === 1 ? p.y1 - p.y2 : p.y2 - p.y1) > 40 ? 1 : -1;
    mark(p);
    // 곧바로 확대·축소로 판명되면 되돌릴 각도
    touch.back = { tilt: touch.tilt, rot: touch.rot, at: Date.now() };
  }
  function spot(p) { return touch.mover === 1 ? { x: p.x1, y: p.y1 } : { x: p.x2, y: p.y2 }; }
  function mark(p) { var q = spot(p); touch.ax = touch.lx = q.x; touch.ay = touch.ly = q.y; }
  // 확대·축소는 두 손가락이 거의 같이 닿는다. 기울기·회전은 한 손가락을 길게(가만히) 터치한 뒤 다른 손가락을 댄 것만 인정한다
  var HOLD = 250, STILL = 16, downAt = {}, downPos = {};
  function clock(e) { return e.timeStamp || Date.now(); }
  // held: 대고 있는 손가락, x·y: 둘째 손가락이 닿을 때의 그 위치, at: 그 시각
  function longTouch(held, x, y, at) {
    var d = downPos[held], dx = d ? x - d.x : 0, dy = d ? y - d.y : 0;
    return at - downAt[held] >= HOLD && Math.sqrt(dx * dx + dy * dy) <= STILL;
  }
  function touchBegin(e) {
    var list = e.changedTouches || e.touches;
    for (var i = 0; i < list.length; i++) {
      downAt[list[i].identifier] = clock(e);
      downPos[list[i].identifier] = { x: list[i].clientX, y: list[i].clientY };
    }
    if (engaged()) {
      // 댄 손가락은 둔 채 다른 손가락만 뗐다가 다시 댄 경우: 이어서 조작한다
      if (e.touches.length !== 2) return;
      var n = pair(e.touches);
      if (n.id1 !== touch.held && n.id2 !== touch.held) return;
      aim(n, n.id1 === touch.held ? 2 : 1);
      touch.fresh = true;
      return;
    }
    if (touch && touch.mode) return;
    touch = null;
    if (e.touches.length !== 2 || !lastGl) return;
    var box = document.getElementById("map");
    if (!box || !box.contains(e.touches[0].target) || !box.contains(e.touches[1].target)) return;
    touch = { s: pair(e.touches), at: clock(e), mode: "", tilt: lastGl.getPitch(), rot: lastGl.getBearing(), fresh: false };
  }
  function hold(e) { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); }
  function touchMove(e) {
    if (!touch) return;
    // 어떤 동작인지 정해지기 전과 기울기·회전 중에는 지도에 손가락 움직임을 넘기지 않는다
    if (touch.mode !== "pinch") hold(e);
    if (e.touches.length !== 2) return;
    var p = pair(e.touches), s = touch.s;
    if (p.id1 !== s.id1 || p.id2 !== s.id2) return;
    if (!touch.mode) {
      var dx1 = p.x1 - s.x1, dy1 = p.y1 - s.y1, dx2 = p.x2 - s.x2, dy2 = p.y2 - s.y2;
      var m1 = Math.sqrt(dx1 * dx1 + dy1 * dy1), m2 = Math.sqrt(dx2 * dx2 + dy2 * dy2);
      var far = Math.max(m1, m2), near = Math.min(m1, m2);
      if (far > 10) noTapZoom();
      if (near >= 14) { touch.mode = "pinch"; return; } // 두 손가락이 모두 움직이면 지도의 확대·이동
      if (far <= 32 || near > 0.3 * far) return;
      // 하나는 대고 있고 하나만 미는 중: 위아래 = 기울기, 좌우 = 회전
      var mover = m1 > m2 ? 1 : 2;
      if (!longTouch(mover === 1 ? s.id2 : s.id1, mover === 1 ? s.x2 : s.x1, mover === 1 ? s.y2 : s.y1, touch.at)) { touch.mode = "pinch"; return; }
      var mx = mover === 1 ? dx1 : dx2, my = mover === 1 ? dy1 : dy2;
      // 비스듬한 방향으로 두 손가락 사이를 좁히거나 벌리는 것은 확대·축소다
      var slant = Math.min(Math.abs(mx), Math.abs(my)) > 0.6 * Math.max(Math.abs(mx), Math.abs(my));
      var lx = s.x2 - s.x1, ly = s.y2 - s.y1;
      if (slant && Math.abs(mx * lx + my * ly) > 0.8 * far * Math.sqrt(lx * lx + ly * ly)) { touch.mode = "pinch"; return; }
      var up = Math.abs(my) >= Math.abs(mx);
      if (!up && lastGl.getPitch() <= 0.5) { touch.mode = "pinch"; return; }
      touch.mode = up ? "tilt" : "spin";
      touch.tilt = lastGl.getPitch();
      touch.rot = lastGl.getBearing();
      aim(s, mover);
      mark(p);
      naverGestures(false);
      return;
    }
    if (!engaged()) return;
    // 댄 손가락까지 움직이기 시작하면 확대·축소로 보고 조작을 지도에 돌려준다
    var hx = touch.mover === 1 ? p.x2 - s.x2 : p.x1 - s.x1, hy = touch.mover === 1 ? p.y2 - s.y2 : p.y1 - s.y1;
    if (Math.sqrt(hx * hx + hy * hy) > 22) {
      touch.mode = "pinch";
      if (Date.now() - touch.back.at < 800) camera(Math.round(touch.back.tilt), Math.round(touch.back.rot));
      naverGestures(true);
      endSoon(150);
      return;
    }
    var q = spot(p), gx = q.x - touch.ax, gy = q.y - touch.ay;
    if (touch.fresh) {
      if (Math.sqrt(gx * gx + gy * gy) <= 14) return;
      touch.fresh = false;
      touch.mode = Math.abs(gy) >= Math.abs(gx) ? "tilt" : "spin";
      mark(p);
      return;
    }
    // 손가락을 떼지 않고 방향을 바꾸면 기울기와 회전을 오간다: 짧은 구간마다 움직인 방향을 본다(비스듬히 밀어도 가까운 쪽)
    if (Math.sqrt(gx * gx + gy * gy) > 22) {
      var along = touch.mode === "tilt" ? gy : gx, across = touch.mode === "tilt" ? gx : gy;
      if (Math.abs(across) > Math.abs(along) * 1.15) {
        touch.mode = touch.mode === "tilt" ? "spin" : "tilt";
        mark(p);
        return;
      }
      touch.ax = q.x;
      touch.ay = q.y;
    }
    if (touch.mode === "tilt") {
      touch.tilt = Math.max(0, Math.min(MAXTILT, touch.tilt - (q.y - touch.ly) * 0.3));
      if (touch.tilt <= 0.5) touch.rot = 0;
    } else if (touch.tilt > 0.5) touch.rot = turn(0, touch.rot + touch.sign * (q.x - touch.lx) * 0.35);
    touch.lx = q.x;
    touch.ly = q.y;
    camera(Math.round(touch.tilt), Math.round(touch.rot));
  }
  function touchEnd(e) {
    if (e.touches.length > 0) return; // 손가락을 모두 뗀 뒤에 정리한다
    tapZoomLater();
    if (!touch) return;
    var d = touch;
    touch = null;
    if (d.mode === "tilt" || d.mode === "spin") { naverGestures(true); endSoon(150); }
  }
  window.addEventListener("touchstart", touchBegin, { capture: true, passive: true });
  window.addEventListener("touchmove", touchMove, { capture: true, passive: false });
  window.addEventListener("touchend", touchEnd, { capture: true, passive: true });
  window.addEventListener("touchcancel", touchEnd, { capture: true, passive: true });
  // 기울이거나 돌리는 동안에는 지도가 같은 손가락을 이동·확대로 받지 않게 한다
  window.addEventListener("pointermove", function (e) {
    if (e.pointerType === "touch" && touch && touch.mode !== "pinch") e.stopImmediatePropagation();
  }, true);

  var backTilt = Math.max(10, Math.min(MAXTILT, opt.tilt)); // 마지막 3D 기울기(회전은 되살리지 않는다)
  function syncBar(three) {
    $("h3home").style.display = three ? "block" : "none";
    pan.style.bottom = three ? "126px" : "84px";
    Array.prototype.forEach.call(bar.querySelectorAll("#h3btn span"), function (el) { el.className = (el.getAttribute("data-v") === "3") === three ? "on" : ""; });
  }
  $("h3btn").onclick = function () {
    if (lastGl && lastGl.getPitch() > 0.5) {
      if (lastGl.getPitch() >= 10) keep("tilt", backTilt = Math.round(lastGl.getPitch()));
      camera(0, 0);
    } else {
      attempt("확대", function () { if (window.map.getZoom() < 15) window.map.setZoom(15); });
      camera(backTilt, 0);
    }
  };
  $("h3home").onclick = function () { keep("tilt", backTilt = HOME); camera(HOME, 0); };
  ["hill", "lite", "theme", "bld", "color", "shade", "band"].forEach(function (k) {
    var box = $("h3" + k);
    box.checked = opt[k];
    box.onchange = function () {
      keep(k, this.checked);
      subRows();
      if (k !== "lite") apply();
    };
  });
  $("h3xq").onclick = function () { var h = $("h3xhelp"); h.style.display = h.style.display === "none" ? "block" : "none"; };
  $("h3exag").value = opt.exag;
  $("h3xv").textContent = opt.exag.toFixed(1);
  $("h3alpha").value = opt.alpha;
  subRows();
  $("h3rreset").onclick = function () { camera(lastGl ? Math.round(lastGl.getPitch()) : +$("h3tilt").value, 0); };
  $("h3set").onclick = function () { pan.style.display = pan.style.display === "block" ? "none" : "block"; };
  $("h3tilt").oninput = function () { camera(+this.value, +$("h3rot").value); };
  $("h3rot").oninput = function () { camera(+$("h3tilt").value, +this.value); };
  // 마우스로 만진 슬라이더에 초점이 남으면 나중에 누른 화살표 키가 지도를 돌린다
  $("h3tilt").onpointerup = $("h3rot").onpointerup = function () { this.blur(); };
  // 끄는 동안에는 숫자만 바꾸고, 손을 뗄 때 지형을 한 번만 다시 만든다
  $("h3exag").oninput = function () { $("h3xv").textContent = (+this.value).toFixed(1); };
  $("h3exag").onchange = function () { keep("exag", +this.value); apply(); };
  $("h3alpha").oninput = function () { keep("alpha", +this.value); apply(); };
})();
