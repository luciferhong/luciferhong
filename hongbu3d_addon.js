// 홍부 3D 모드: 네이버 GL 지도 위에 건물 입체·음영·높이 색 띠를 얹는다(3D 에서는 땅도 솟는다)
(function () {
  "use strict";
  var DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
  var OFM = "https://tiles.openfreemap.org/planet";
  // 지도 타일 서버. dem: 건물을 뺀 맨땅 높이(국토지리정보원 연속수치지형도, 서울은 서울시 등고선). 공개 높이 타일은 건물 지붕까지 높이로 잡아 도로가 휘었다.
  // bld: 서울 건물(국토교통부 GIS건물통합정보) 가운데 공개 벡터 타일에 없는 것만. 터널 위 주택가처럼 비어 있던 곳을 채운다.
  var MAPT = "https://sise-cloud.luciferhong.com/pub/mapt/", TILEVER = "10";
  // 건물 타일: 이 PC(localhost)에서 열면 올리기 전의 빌드 결과를 로컬 서버에서 읽는다
  var BLDT = (location.hostname === "localhost" ? "http://127.0.0.1:7123/pub/mapt/" : MAPT) + "bld/";
  var GOV = [124.5, 33.0, 132.0, 38.7]; // 건물 타일이 있는 범위(서, 남, 동, 북)
  var OWN = null; // 가진 높이 타일 목록: 줌 → [y, 시작 x, 끝 x]. 받는 동안은 null, 못 받으면 빈 목록(공개 타일)
  function ownList(v) { if (!OWN) { OWN = v || {}; arrived(); } }
  // 3D 용 목록과 층은 처음 눕힐 때부터 받고 얹는다(평면만 보는 방문에는 요청이 생기지 않는다)
  var used = false;
  function begin() {
    if (used) return;
    used = true;
    loadFloors();
    fetch(MAPT + "dem/index.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(ownList, function () { ownList(); });
    setTimeout(ownList, 5000);
    fetch(BLDT + "portal.json?v=" + TILEVER).then(function (r) { return r.ok ? r.json() : []; }).then(gotPortals, function () { gotPortals([]); });
  }
  function gotPortals(v) { portalData = v; arrived(); }
  function arrived() { if (lastGl && lastGl.style && lastGl.style._loaded) ensure(lastGl); } // 아직이면 아래 주기 점검이 얹는다
  function ownTile(z, x, y) {
    var has = ((OWN && OWN[z]) || []).some(function (r) { return r[0] === +y && x >= r[1] && x <= r[2]; });
    return has ? MAPT + "dem/" + z + "/" + x + "/" + y + ".png?v=" + TILEVER : "";
  }
  function demUrl(z, x, y) { return ownTile(z, x, y) || DEM.replace("{z}", z).replace("{x}", x).replace("{y}", y); }
  // 지도 엔진이 높이 타일을 받기 직전에 주소를 바꿔 끼운다(지형·음영 층 공통)
  function ownDem(gl) {
    var rm = gl._requestManager;
    if (!rm || !rm.transformRequest || rm.__h3Dem) return;
    var plain = rm.transformRequest;
    rm.__h3Dem = true;
    rm.transformRequest = function (url, type) {
      var m = /elevation-tiles-prod\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png/.exec(url), own = m && ownTile(m[1], +m[2], +m[3]);
      return own ? { url: own } : plain.apply(this, arguments);
    };
  }
  var BLD = ["h3-bld", "h3-gov"]; // 건물 입체 층
  var LOWC = "#dcdcd8"; // 자연색 바탕에서 낮은 건물 색(따뜻한 조명을 받으면 밝은 회베이지로 보인다)
  var LOWH = 21; // '낮은 건물 표시'를 끄면 이보다 낮은 건물(m, 대략 6층 이하)을 숨긴다
  var BANDS = [[0, "#e4efd8"], [20, "#cfe5ae"], [35, "#f1e89c"], [50, "#f6d07a"], [65, "#eeb062"], [80, "#dd8d52"], [100, "#c26d49"], [130, "#9c5443"]];
  // 자연색 바탕의 땅 색: 낮은 곳은 회베이지, 높은 곳으로 갈수록 은은하게 짙어진다
  var NATURAL = [[0, "#e6e3da"], [30, "#dedacd"], [70, "#cfcab6"], [120, "#bbb59d"], [200, "#a39e86"]];
  var MAXTILT = 80;//지도 기본 한도(60°)보다 눕혀 지상에 가까운 시점에서 경사가 보이게 한다
  var HOME = 53; //처음 3D 로 들어갈 때와 기울기 초기화 때의 기울기
  // 설정: 아래는 처음 값. 마지막으로 쓴 값(기울기·회전 포함)을 저장해 다음 방문에 되살린다
  var opt = { tilt: HOME, rot: 0, hill: true, exag: 1.4, theme: true, bld: true, low: false, color: true, line: false, shade: false, band: false, alpha: 0.8 };
  var OPTKEY = "hongbu3d.opt", saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(OPTKEY)) || {};
    if (saved.color === undefined && localStorage.getItem("hongbu3d.color") === "0") saved.color = false;
  } catch (e) { saved = {}; }
  Object.keys(opt).forEach(function (k) { if (typeof saved[k] === typeof opt[k]) opt[k] = saved[k]; });
  opt.low = false; // '낮은 건물 표시'만은 저장 값과 상관없이 늘 꺼진 채 시작한다
  function keep(k, v) {
    opt[k] = saved[k] = v;
    try { localStorage.setItem(OPTKEY, JSON.stringify(saved)); } catch (e) { }
  }
  var lastGl = null, relief = null, reliefBusy = false, reliefAgain = false, reliefTimer = 0;
  var moving = false, endTimer = 0, frame = 0, hiddenPane = null;
  var touch = null; // 두 손가락 조작 상태

  var css = document.createElement("style");
  css.textContent =
    "#h3pan{position:fixed;left:92px;top:8px;box-sizing:border-box;z-index:10061;width:236px;max-height:calc(100vh - 16px);overflow:auto;padding:10px 12px;border-radius:10px;background:#fff;color:#222;font-size:12px;line-height:1.5;box-shadow:0 4px 18px rgba(0,0,0,.35);display:none;text-align:left}" +
    "#h3pan label{display:block;margin:3px 0;font-weight:400}#h3pan input[type=range]{width:100%;margin:0}" +
    "#h3pan button{margin:2px 4px 2px 0;padding:5px 10px;border:1px solid #bbb;border-radius:6px;background:#f6f6f6;cursor:pointer;font-size:12px}" +
    "#h3leg{display:none;flex-wrap:wrap;gap:2px 8px}#h3leg i{display:inline-block;width:11px;height:11px;margin-right:3px;vertical-align:-1px}" +
    "#h3msg{margin-top:6px;color:#b0382c;white-space:pre-wrap;word-break:break-all}" +
    "#h3help{position:fixed;inset:0;z-index:2000000;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.45)}" +
    "#h3help .box{box-sizing:border-box;width:300px;max-width:100%;max-height:100%;overflow:auto;padding:14px 16px 16px;border-radius:12px;background:#fff;color:#222;font-size:13px;line-height:1.6;text-align:left;box-shadow:0 8px 30px rgba(0,0,0,.4)}" +
    "#h3help .head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:15px;font-weight:700}" +
    "#h3help button{padding:0 6px;border:0;background:none;color:#555;font-size:22px;line-height:1;cursor:pointer}" +
    "#h3help table{width:100%;margin:8px 0;border-collapse:collapse;text-align:center}#h3help th,#h3help td{padding:4px 2px;border:1px solid #dde3ea}#h3help th{background:#f2f5f9}";
  document.head.appendChild(css);

  // 3D 켜고 끄는 단추는 왼쪽 사이드메뉴(#msCard)의 [거리] 위에 넣는다(학군처럼 켜지면 노랑). 카드는 지도가 뜬 뒤에 만들어지므로 계속 살핀다
  var btn = document.createElement("button");
  btn.type = "button";
  btn.id = "h3btn";
  btn.title = "3D 지도 켜기/끄기";
  btn.setAttribute("aria-label", btn.title);
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg><span>3D</span>';
  // 켜져 있으면 단추 오른쪽에 작은 설정(⚙) 단추(상권과 같은 방식). 카드가 overflow:hidden 이라 body 직속 fixed
  var gear = document.createElement("button");
  gear.type = "button";
  gear.id = "h3set";
  gear.title = "3D 설정";
  gear.textContent = "⚙";
  gear.style.cssText = "position:fixed;z-index:10001;display:none;width:24px;height:24px;padding:0;margin:0;border:1px solid rgba(0,0,0,.18);border-radius:50%;background:#fff;color:#374151;font-size:14px;line-height:22px;text-align:center;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.25);transform:none";
  ["pointerdown", "mousedown", "touchstart", "dblclick", "contextmenu"].forEach(function (ev) { gear.addEventListener(ev, function (e) { e.stopPropagation(); }); });
  function placeBtn() {
    var card = document.getElementById("msCard");
    if (card && btn.parentNode !== card) card.insertBefore(btn, card.firstChild);
    btn.hidden = isBlank();
  }
  // 백지도는 GL 지도가 아니라 3D 를 쓸 수 없다 — 단추를 숨기고 엔진 안내도 내지 않는다
  function isBlank() {
    var box = document.getElementById("toggleBlankMap");
    return !!(box && box.checked);
  }
  placeBtn();
  var pan = document.createElement("div");
  pan.id = "h3pan";
  pan.innerHTML =
    '<label>기울기 <span id="h3tv">0</span>°<input type="range" data-h3="h3tilt" min="0" max="' + MAXTILT + '" step="1" value="0"></label>' +
    '<label>회전 <span id="h3rv">0</span>°<input type="range" data-h3="h3rot" min="-180" max="180" step="1" value="0"></label>' +
    '<button type="button" data-h3="h3rreset">회전 초기화</button>' +
    '<button type="button" data-h3="h3home" title="회전과 기울기를 처음 상태로">기울기 초기화</button>' +
    '<label><input type="checkbox" data-h3="h3hill" checked> 언덕 경사 표현</label>' +
    '<div data-h3="h3exagbox" style="margin:3px 0">언덕 높이 <span id="h3xv">1.4</span>배' +
    '<button type="button" data-h3="h3xq" title="언덕 높이 설명" style="margin-left:4px;padding:0 3px;border:0;background:none;vertical-align:middle">❓</button>' +
    '<input type="range" data-h3="h3exag" min="1" max="3" step="0.1" value="1.4" aria-label="언덕 높이"></div>' +
    '<label><input type="checkbox" data-h3="h3theme" checked> 자연색 바탕</label>' +
    '<label><input type="checkbox" data-h3="h3bld" checked> 건물 입체</label>' +
    '<label><input type="checkbox" data-h3="h3low"> 낮은 건물 표시</label>' +
    '<label><input type="checkbox" data-h3="h3color" checked> 단지별 색 구분</label>' +
    '<label><input type="checkbox" data-h3="h3line"> 등고선 (선이 촘촘할수록 가파름)</label>' +
    '<label><input type="checkbox" data-h3="h3shade"> 언덕 음영</label>' +
    '<label><input type="checkbox" data-h3="h3band"> 높이별 색 띠</label>' +
    '<label data-h3="h3alphabox">색 띠 진하기<input type="range" data-h3="h3alpha" min="0.15" max="1" step="0.05" value="0.8"></label>' +
    '<div id="h3leg">' + BANDS.map(function (b) { return "<span><i style=\"background:" + b[1] + "\"></i>" + b[0] + "m~</span>"; }).join("") + "</div>" +
    '<div style="margin-top:6px;color:#666">지도에서 <b>우클릭한 채 끌기</b>: 좌우 = 회전, 위아래 = 기울기</div>' +
    '<div style="margin-top:4px;color:#666">터치: <b>한 손가락을 길게 터치</b>하고 다른 손가락을 <b>위아래로</b> = 기울기, <b>좌우로</b> = 회전</div>' +
    '<div style="margin-top:6px;color:#666">지형·건물·음영은 3D 에서만 보입니다.<br>언덕에서는 홍부 마커가 건물과 어긋나 보일 수 있습니다.<br>건물: OpenStreetMap · OpenFreeMap · 국토교통부(브이월드) / 높이: 국토지리정보원 · 서울시 · AWS Terrain Tiles</div>' +
    '<div id="h3msg"></div>';
  document.body.appendChild(pan);
  document.body.appendChild(gear);
  // 설정 단추와 설정창을 3D 단추 옆에 붙인다. 3D 를 끄거나 사이드메뉴를 숨기면 함께 닫는다
  function placeGear() {
    placeBtn();
    if (!btn.classList.contains("on") || !btn.offsetParent) {
      gear.style.display = pan.style.display = "none";
      return;
    }
    var r = btn.getBoundingClientRect();
    gear.style.display = "block";
    gear.style.left = Math.round(r.right + 5) + "px";
    gear.style.top = Math.round(r.top + (r.height - 24) / 2) + "px";
    if (pan.style.display !== "block") return;
    pan.style.left = Math.max(8, Math.min(Math.round(r.right + 36), window.innerWidth - pan.offsetWidth - 8)) + "px";
    pan.style.top = Math.max(8, Math.min(Math.round(r.top), window.innerHeight - pan.offsetHeight - 8)) + "px";
  }
  setInterval(placeGear, 500);
  window.addEventListener("resize", placeGear);
  // 언덕 높이 설명 팝업: 닫기 단추·바깥 누르기·Esc 로 닫는다
  var help = document.createElement("div");
  help.id = "h3help";
  help.innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-label="언덕 높이 설명">' +
    '<div class="head">언덕 높이 배수<button type="button" title="닫기" aria-label="닫기">×</button></div>' +
    '땅의 높낮이를 몇 배로 부풀려 보일지 정합니다. 건물 높이는 그대로입니다.' +
    '<table><tr><th>배수</th><th>높이 차</th><th>경사</th></tr>' +
    '<tr><td><b>1배</b> (실제)</td><td>50m</td><td>약 6°</td></tr>' +
    '<tr><td><b>1.4배</b> (처음 값)</td><td>70m</td><td>약 8°</td></tr>' +
    '<tr><td><b>2배</b></td><td>100m</td><td>약 11°</td></tr>' +
    '<tr><td><b>3배</b></td><td>150m</td><td>약 17°</td></tr></table>' +
    '예) 실제 높이 차 50m, 경사 10%(약 6°)인 언덕 기준<br>배수가 클수록 언덕이 잘 드러나지만 실제보다 가팔라 보입니다.</div>';
  document.body.appendChild(help);
  function showHelp(on) { help.style.display = on ? "flex" : "none"; }
  help.onclick = function (e) { if (e.target === help || e.target.tagName === "BUTTON") showHelp(false); };
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && help.style.display === "flex") { e.stopImmediatePropagation(); showHelp(false); }
  }, true);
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
    if (!used) { apply(); return; } // 평면: 단추·기울기 한도만 맞춘다. 이미 눕혀져 있으면 apply 가 시작한다
    if (!OWN) return; // 높이 타일 목록을 받은 뒤에 얹는다(아래 주기 점검이 다시 부른다)
    attempt("맨땅 높이", function () { ownDem(gl); });
    attempt("지형 자료", function () {
      if (!gl.getSource("h3-dem")) gl.addSource("h3-dem", { type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: "terrarium" });
    });
    attempt("건물", function () {
      if (!gl.getSource("h3-ofm")) gl.addSource("h3-ofm", { type: "vector", url: OFM });
      addTheme(gl);
      // 글자·표시 층 아래에 넣는다. 맨 위에 올리면 건물(고가역 역사 등)이 지하철역 이름·출구 번호를 가린다
      if (!gl.getLayer("h3-bld")) gl.addLayer({ id: "h3-bld", type: "fill-extrusion", source: "h3-ofm", "source-layer": "building", minzoom: 13,
        paint: { "fill-extrusion-color": "#ddd7cb", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 1 } }, firstSymbol(gl));
    });
    attempt("터널 입구", function () { portals(gl); });
    attempt("직선 터널", function () { if (window.H3Tunnel && portalData && !window.__h3tun) { window.__h3tun = 1; H3Tunnel.install(gl, { portals: portalData || [] }); } });
    attempt("추가 건물", function () {
      if (!gl.getSource("h3-gov")) gl.addSource("h3-gov", { type: "vector", tiles: [BLDT + "{z}/{x}/{y}.pbf?v=" + TILEVER], minzoom: 13, maxzoom: 14, bounds: GOV });
      if (!gl.getLayer("h3-gov")) gl.addLayer({ id: "h3-gov", type: "fill-extrusion", source: "h3-gov", "source-layer": "building", minzoom: 13,
        paint: { "fill-extrusion-color": "#ddd7cb", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 1 } }, firstSymbol(gl));
    });
    apply();
  }

  // 산을 뚫은 도로 터널의 입구: 양쪽 기둥과 윗보(콘크리트) + 안쪽의 어두운 굴. 목록 한 줄 = [경도, 위도, 안쪽 방향(북에서 시계 방향, 도), 폭(m)]
  var portalData = null;
  function portalShapes(list) {
    var H = 6.5, T = 1.2, L = 2, feats = [];
    list.forEach(function (p) {
      var lng = p[0], lat = p[1], b = p[2] * Math.PI / 180, half = p[3] / 2;
      var mx = 1 / (111320 * Math.cos(lat * Math.PI / 180)), my = 1 / 110540;
      var dx = Math.sin(b), dy = Math.cos(b), sx = Math.cos(b), sy = -Math.sin(b); // d: 굴 안쪽, s: 오른쪽
      function rect(s0, s1, a0, a1) {
        var r = [[s0, a0], [s1, a0], [s1, a1], [s0, a1], [s0, a0]].map(function (q) {
          return [lng + (q[0] * sx + q[1] * dx) * mx, lat + (q[0] * sy + q[1] * dy) * my];
        });
        return { type: "Polygon", coordinates: [r] };
      }
      function add(g, c, base, top) { feats.push({ type: "Feature", properties: { c: c, b: base, h: top }, geometry: g }); }
      // 건물 덩어리로 보이지 않게 뒤쪽 상자는 두지 않고, 얇은 입구 테 + 안으로 들어가는 어두운 굴 + 길 양옆으로 낮아지는 옹벽만 그린다
      add(rect(-half, half, 0, 6), "#1f1d1b", 0, H); // 굴 속 어둠
      add(rect(-half - T, -half, 0, 1.2), "#c9c4b8", 0, H + L); // 왼쪽 기둥
      add(rect(half, half + T, 0, 1.2), "#c9c4b8", 0, H + L); // 오른쪽 기둥
      add(rect(-half - T, half + T, 0, 1.2), "#c9c4b8", H, H + L); // 윗보(정면)
      add(rect(-half - T, half + T, 1.2, 6), "#8f8a80", H, H + 0.6); // 굴 천장
      [[-4, 0, H + L - 1.5], [-9, -4, 4], [-15, -9, 2]].forEach(function (w) { // 옹벽: 입구에서 멀어질수록 낮게
        add(rect(-half - T, -half - T + 0.6, w[0], w[1]), "#b5b0a5", 0, w[2]);
        add(rect(half + T - 0.6, half + T, w[0], w[1]), "#b5b0a5", 0, w[2]);
      });
    });
    return { type: "FeatureCollection", features: feats };
  }
  // 입구는 정면이 보이는 쪽만 그린다: 보는 방향이 굴 안쪽과 반대면(산 너머를 향한 입구) 뺀다. 옆에서 볼 때는 둘 다 남는다
  var portalSeen = null;
  function facing(gl) {
    var b = gl.getBearing(), c = gl.getCenter();
    // 화면에서 보일 수 있는 거리(약 18km) 안의 것만 만든다. 전국을 다 만들면 도형이 2만 개가 넘는다
    return portalData.filter(function (p) { return Math.abs(p[0] - c.lng) < 0.2 && Math.abs(p[1] - c.lat) < 0.16 && Math.cos((b - p[2]) * Math.PI / 180) > -0.2; });
  }
  function turnPortals(gl) {
    var src = portalData && gl.getSource("h3-portal");
    if (!src) return;
    var list = facing(gl), key = list.map(function (p) { return p[0] + "," + p[1]; }).join(";");
    if (key !== portalSeen) { portalSeen = key; src.setData(portalShapes(list)); }
  }
  var portalBound = false;
  function portals(gl) {
    if (!portalData || gl.getLayer("h3-portal")) return;
    portalSeen = null;
    gl.addSource("h3-portal", { type: "geojson", data: portalShapes(facing(gl)) });
    if (!portalBound) { portalBound = true; gl.on("rotate", function () { turnPortals(gl); }); gl.on("moveend", function () { turnPortals(gl); }); }
    gl.addLayer({ id: "h3-portal", type: "fill-extrusion", source: "h3-portal", minzoom: 14,
      paint: { "fill-extrusion-color": ["get", "c"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": ["get", "b"], "fill-extrusion-opacity": 1 } }, firstSymbol(gl));
  }

  // 자연색 바탕: 네이버의 땅·물 그림(맨 아래 한 장)만 옥수동 시험 페이지 색의 층으로 덮는다.
  // 도로·터널·고가·철도·글자는 네이버 원본 층이 그 위에 그대로 남고, 도로는 모양을 두고 색감만 바꾼다
  var themeIds = [], baseLight, lightOn = false;
  var roadSaved = null; // 색을 바꾸기 전의 도로 색 [층 이름, 속성, 값]
  var TONE_FILL = { "#ffffff": "#f7f6f2", "#f9f9f9": "#f7f6f2", "#f9f7f4": "#f3f1ea", "#fdf0b5": "#f3da8e", "#f8d39a": "#e9bd8c" };
  var TONE_EDGE = { "#d1cdc5": "#bdb9ae", "#c3c3c3": "#bdb9ae", "#d3d3d3": "#c8c4b9", "#dbdbdb": "#cfcbc0", "#d7d5d0": "#c6c2b7", "#e3e3e3": "#cfcbc0", "#e0e0e0": "#cdc9be",
    "#e8e7e4": "#d5d1c6", "#d9d4ca": "#c6c1b5", "#ebe5db": "#d3cdc0", "#c2bcb0": "#b3ada0", "#eccd79": "#c9a85c", "#e7c275": "#c4a056", "#f3cc7a": "#cca65a", "#ecd792": "#c6ad68",
    "#d59a5e": "#b07f50", "#dd8e3f": "#b87638", "#e2ab75": "#bb8a5a", "#e4ac74": "#bb8a5a", "#d6995d": "#b07f50" };
  function tone(v, map) {
    if (typeof v === "string") return map[v.toLowerCase()] || v;
    if (Array.isArray(v)) return v.map(function (x) { return tone(x, map); });
    if (v && typeof v === "object") { var o = {}; Object.keys(v).forEach(function (k) { o[k] = tone(v[k], map); }); return o; }
    return v;
  }
  function toneRoads(gl, on) {
    if (on === !!roadSaved) return;
    if (!on) {
      roadSaved.forEach(function (r) { if (gl.getLayer(r[0])) gl.setPaintProperty(r[0], r[1], r[2]); });
      roadSaved = null;
      return;
    }
    roadSaved = [];
    ((gl.getStyle() && gl.getStyle().layers) || []).forEach(function (l) {
      var sl = l["source-layer"];
      if ((sl !== "road_polygon" && sl !== "road_line") || l.id.indexOf("터널") >= 0) return;
      var prop = l.type === "fill" ? "fill-color" : l.type === "line" ? "line-color" : "";
      var old = prop && gl.getPaintProperty(l.id, prop);
      if (!old) return;
      var next = tone(old, /_bg$/.test(l.id) ? TONE_EDGE : TONE_FILL);
      if (JSON.stringify(next) === JSON.stringify(old)) return;
      roadSaved.push([l.id, prop, old]);
      gl.setPaintProperty(l.id, prop, next);
    });
  }
  // 맨 아래 그림 바로 위(네이버 도로 층 아래) 자리
  function aboveBase(gl) {
    var ls = (gl.getStyle() && gl.getStyle().layers) || [];
    for (var i = 0; i < ls.length; i++) if (ls[i].type !== "raster" && ls[i].id.indexOf("h3-") !== 0) return ls[i].id;
    return undefined;
  }
  function addTheme(gl) {
    if (gl.getLayer("h3-water")) return;
    var before = aboveBase(gl);
    themeIds = [];
    roadSaved = null;
    function add(l) {
      if (l.type !== "background") l.source = "h3-ofm";
      if (l.id !== "h3-water") themeIds.push(l.id);
      gl.addLayer(l, before);
    }
    function cls(list) { return ["match", ["get", "class"], list, true, false]; }
    // 아래부터: 바탕 → (땅 색 그림) → 숲·공원·학교 → (음영 그림) → 물. 그 위는 네이버 원본 도로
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
  }
  function showTheme(gl, three) {
    var on = three && opt.theme;
    themeIds.forEach(function (id) { if (gl.getLayer(id)) gl.setLayoutProperty(id, "visibility", on ? "visible" : "none"); });
    attempt("도로 색감", function () { toneRoads(gl, !!on); });
    if (gl.getLayer("h3-water")) {
      gl.setLayoutProperty("h3-water", "visibility", three && (opt.theme || opt.band || opt.shade) ? "visible" : "none");
    }
    BLD.forEach(function (id) {
      if (gl.getLayer(id)) gl.setPaintProperty(id, "fill-extrusion-color",
        opt.theme ? ["step", ["coalesce", ["get", "render_height"], 8], LOWC, 24, "#ede8de"] : "#ddd7cb");
    });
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

  // ── 빈자리 판정: 타일의 건물 자리에 공개 지도 건물(또는 네이버 아파트 동)이 있으면 그리지 않는다 ──
  var taken = {}, freeIds = [], freeSig = "", judgeTimer = 0;
  function freeFilter() { return freeIds.length ? ["match", ["id"], freeIds, true, false] : ["boolean", false]; }
  function judgeSoon() {
    clearTimeout(judgeTimer);
    judgeTimer = setTimeout(function () { attempt("빈자리 판정", judge); }, 400);
  }
  function outers(g) {
    var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    return polys.map(function (p) { return p[0]; }).filter(function (r) { return r && r.length > 3; });
  }
  function middle(r) {
    var x = 0, y = 0, n = r.length - 1;
    for (var i = 0; i < n; i++) { x += r[i][0]; y += r[i][1]; }
    return [x / n, y / n];
  }
  function judge() {
    var gl = lastGl;
    if (!gl || !opt.bld || !opt.low || moving || gl.getPitch() <= 0.5 || !gl.getLayer("h3-gov")) return;
    if (!gl.isSourceLoaded("h3-ofm") || !gl.isSourceLoaded("h3-gov")) return judgeSoon();
    var t0 = performance.now(), CELL = 0.001, grid = {}, small = {};
    function occupy(r) {
      var item = { ring: r, c: middle(r) };
      addCells(grid, item, boxOf(r), CELL);
      addCells(small, item, [item.c[0], item.c[1], item.c[0], item.c[1]], CELL);
    }
    gl.querySourceFeatures("h3-ofm", { sourceLayer: "building" }).forEach(function (f) { outers(f.geometry).forEach(occupy); });
    naverApts(gl).forEach(function (a) { occupy(a.ring); });
    var seen = {}, free = [], total = 0;
    gl.querySourceFeatures("h3-gov", { sourceLayer: "building" }).forEach(function (f) {
      var id = f.id;
      if (id == null) return;
      if (!seen[id]) { seen[id] = 1; total++; }
      if (taken[id]) return;
      outers(f.geometry).forEach(function (r) {
        var c = middle(r), n = r.length - 1, step = Math.max(1, Math.floor(n / 8)), all = 0, hit = 0;
        function test(x, y) { all++; if (findAt(grid, x, y, CELL)) hit++; }
        test(c[0], c[1]);
        for (var i = 0; i < n; i += step) test((r[i][0] + c[0]) / 2, (r[i][1] + c[1]) / 2);
        if (hit > all * 0.25) { taken[id] = 1; return; }
        // 큰 도형 안에 작은 건물이 들어 있는 경우
        var b = boxOf(r);
        for (var i2 = Math.floor(b[0] / CELL); i2 <= Math.floor(b[2] / CELL); i2++)
          for (var j = Math.floor(b[1] / CELL); j <= Math.floor(b[3] / CELL); j++)
            if ((small[i2 + "," + j] || []).some(function (o) { return inLL(o.c[0], o.c[1], r); })) taken[id] = 1;
      });
    });
    Object.keys(seen).forEach(function (k) { if (!taken[k]) free.push(+k); });
    // 이미 그리던 것은 남겨 두어 화면을 옮길 때 깜박이지 않게 한다
    var have = {};
    freeIds.forEach(function (k) { have[k] = 1; });
    var next = free.filter(function (k) { return !have[k]; });
    var kept = freeIds.filter(function (k) { return !taken[k]; });
    if (kept.length + next.length > 60000) kept = free.filter(function (k) { return have[k]; });
    freeIds = kept.concat(next).sort(function (a, b) { return a - b; });
    var sig = freeIds.length + ":" + freeIds.reduce(function (s, k) { return s + k; }, 0);
    var t1 = performance.now();
    if (sig !== freeSig) { freeSig = sig; showLow(gl); }
    badge("빈자리 판정 " + total + "채 중 " + free.length + "채 그림 · 판정 " + Math.round(t1 - t0) + "ms · 적용 " + Math.round(performance.now() - t1) + "ms");
  }
  function badge(text) {
    if (location.hostname !== "localhost") return; // 걸린 시간 표시는 이 PC 에서만
    var el = document.getElementById("h3judge");
    if (!el) {
      el = document.createElement("div");
      el.id = "h3judge";
      el.style.cssText = "position:fixed;left:50%;bottom:6px;transform:translateX(-50%);z-index:10061;padding:3px 10px;border-radius:12px;background:rgba(0,0,0,.65);color:#fff;font-size:11px;pointer-events:none";
      document.body.appendChild(el);
    }
    el.textContent = text;
  }

  function showLow(gl) {
    var f = opt.low ? null : [">=", ["coalesce", ["get", "render_height"], 8], LOWH];
    BLD.forEach(function (id) {
      // 추가 건물은 빈자리로 확인된 번호만 그린다
      var g = id === "h3-gov" ? freeFilter() : f;
      if (gl.getLayer(id) && JSON.stringify(gl.getFilter(id) || null) !== JSON.stringify(g)) gl.setFilter(id, g);
    });
  }

  function apply() {
    var gl = lastGl;
    if (!gl) return;
    var three = gl.getPitch() > 0.5; // 평면(기울기 0)에서는 얹은 것을 모두 숨겨 원래 지도처럼 보인다
    unlockTilt(gl);
    if (three) begin();
    attempt("하늘", function () { sky(gl, three); });
    // '낮은 건물 표시'를 끄면 공개 지도 건물만 쓴다(추가 건물 층은 끈다)
    var extra = opt.low;
    attempt("건물 표시", function () { BLD.forEach(function (id) { if (gl.getLayer(id)) gl.setLayoutProperty(id, "visibility", three && opt.bld && (id !== "h3-gov" || extra) ? "visible" : "none"); }); });
    attempt("낮은 건물 표시", function () { showLow(gl); });
    attempt("빈자리 판정 표시", function () {
      var el = document.getElementById("h3judge");
      if (el) el.style.display = three && opt.bld && extra ? "" : "none";
      if (three && opt.bld && extra) judgeSoon();
    });
    attempt("지형 표시", function () { showTerrain(gl, three); });
    attempt("바탕 표시", function () { showTheme(gl, three); });
    attempt("색 띠·음영 표시", function () { showRelief(gl, three); });
    attempt("등고선 표시", function () { showContour(gl, three); });
    attempt("단지색 표시", function () { if (gl.getLayer("h3-cx")) gl.setLayoutProperty("h3-cx", "visibility", three && opt.bld ? "visible" : "none"); });
    attempt("터널 입구 표시", function () { if (gl.getLayer("h3-portal")) gl.setLayoutProperty("h3-portal", "visibility", three ? "visible" : "none"); });
    attempt("직선 터널 표시", function () { if (window.H3Tunnel) H3Tunnel.setVisible(three); });
    syncBar(three);
    if (three) colorSoon();
    $("h3leg").style.display = three && opt.band ? "flex" : "none";
    if (three && (opt.theme || opt.band || opt.shade || opt.line)) reliefSoon();
  }

  // 땅 색: 화면 가운데 둘레의 지형 타일 5×5장마다 높이에 따른 색 그림을 만들어 깐다.
  // 큰 그림 한 장으로 이어 깔면 언덕을 켠 지도에서 타일 선 한쪽의 색이 덜 입혀져 화면이 반으로 갈렸다 → 타일마다 따로 깐다
  // (언덕 음영은 지도 엔진의 hillshade 층. 둘 다 물 층 아래라 강에는 보이지 않는다)
  var tiles = {};
  function tile(z, x, y) {
    var k = z + "/" + x + "/" + y;
    if (!tiles[k]) tiles[k] = new Promise(function (ok) {
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () { ok(im); };
      im.onerror = function () { delete tiles[k]; ok(null); };
      im.src = demUrl(z, x, y);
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
  var N = 5, bandIds = []; // 지금 깔려 있는 땅 색 층
  function showRelief(gl, three) {
    bandIds.forEach(function (id) {
      if (!gl.getLayer(id)) return;
      gl.setLayoutProperty(id, "visibility", three && (opt.theme || opt.band) ? "visible" : "none");
      gl.setPaintProperty(id, "raster-opacity", opt.band ? opt.alpha : 1);
    });
    if (gl.getLayer("h3-shade")) gl.setLayoutProperty("h3-shade", "visibility", three && opt.shade ? "visible" : "none");
  }
  function reliefSoon() {
    clearTimeout(reliefTimer);
    reliefTimer = setTimeout(function () { drawRelief(); drawContour(); }, 300);
  }
  function paint(im) {
    var cv = document.createElement("canvas");
    cv.width = cv.height = 256;
    var g = cv.getContext("2d", { willReadFrequently: true });
    g.drawImage(im, 0, 0);
    var img = g.getImageData(0, 0, 256, 256), d = img.data;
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
    if (relief && relief.gl === gl && relief.key === key && bandIds.length && gl.getLayer(bandIds[0])) return;
    var jobs = [];
    for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) jobs.push(tile(z, x0 + i, y0 + j));
    reliefBusy = true;
    Promise.all(jobs).then(function (ims) {
      if (gl !== lastGl) return;
      function lng(x) { return x / n * 360 - 180; }
      function lat(y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI; }
      var next = [];
      ims.forEach(function (im, k) {
        if (!im) return;
        var x = x0 + k % N, y = y0 + Math.floor(k / N), id = "h3-band-" + z + "-" + x + "-" + y + (opt.band ? "b" : "n");
        next.push(id);
        if (gl.getLayer(id)) return;
        if (!gl.getSource(id)) gl.addSource(id, { type: "image", url: paint(im), coordinates: [[lng(x), lat(y)], [lng(x + 1), lat(y)], [lng(x + 1), lat(y + 1)], [lng(x), lat(y + 1)]] });
        gl.addLayer({ id: id, type: "raster", source: id, paint: { "raster-fade-duration": 0 } }, "h3-wood");
      });
      var old = bandIds.filter(function (id) { return next.indexOf(id) < 0; });
      bandIds = next;
      // 새 그림이 그려진 다음에 지난 그림을 걷어 빈 땅이 깜빡이지 않게 한다
      setTimeout(function () {
        old.forEach(function (id) {
          if (gl !== lastGl || bandIds.indexOf(id) >= 0) return;
          attempt("지난 땅 색 정리", function () {
            if (gl.getLayer(id)) gl.removeLayer(id);
            if (gl.getSource(id)) gl.removeSource(id);
          });
        });
      }, 600);
      relief = { gl: gl, key: key };
      showRelief(gl, gl.getPitch() > 0.5);
    }).catch(function (e) { msg("땅 색 실패: " + (e && e.message || e)); }).then(function () {
      reliefBusy = false;
      if (reliefAgain) { reliefAgain = false; reliefSoon(); }
    });
  }

  // 등고선: 색 띠 없이도 경사가 읽히도록 지형 타일에서 같은 높이를 잇는 선을 뽑아 땅에 입힌다.
  // 5m 간격(멀리 보면 10·20m), 다섯 줄마다 굵게. 물 층 아래라 강에는 보이지 않는다
  var heights = {}, contourKey = "", contourBusy = false, contourAgain = false;
  function tileHeights(z, x, y) { // 타일 한 장을 128×128 높이 격자로(2×2 평균)
    var k = z + "/" + x + "/" + y;
    if (heights[k]) return Promise.resolve(heights[k]);
    return tile(z, x, y).then(function (im) {
      if (!im) return null;
      var cv = document.createElement("canvas");
      cv.width = cv.height = 256;
      var g = cv.getContext("2d", { willReadFrequently: true });
      g.drawImage(im, 0, 0);
      var d = g.getImageData(0, 0, 256, 256).data, out = new Float32Array(128 * 128);
      for (var py = 0; py < 256; py++) for (var px = 0; px < 256; px++) {
        var p = (py * 256 + px) * 4;
        out[(py >> 1) * 128 + (px >> 1)] += (d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768) / 4;
      }
      return (heights[k] = out);
    });
  }
  function smooth(v, W, H) { // 3×3 평균: 자료의 잔무늬를 눌러 선이 자글거리지 않게 한다
    var out = new Float32Array(v.length);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var sum = 0, n = 0;
      for (var j = Math.max(0, y - 1); j <= Math.min(H - 1, y + 1); j++)
        for (var i = Math.max(0, x - 1); i <= Math.min(W - 1, x + 1); i++) { sum += v[j * W + i]; n++; }
      out[y * W + x] = sum / n;
    }
    return out;
  }
  // 격자에서 높이 k*step 선들을 뽑는다 → [{ k, pts: [[x, y], …] }] (좌표는 격자 칸 단위)
  function contourLines(v, W, H, step) {
    var levels = {};
    for (var y = 0; y < H - 1; y++) for (var x = 0; x < W - 1; x++) {
      var o = y * W + x, a = v[o], b = v[o + 1], c = v[o + W + 1], d = v[o + W];
      var lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      for (var k = Math.max(1, Math.ceil(lo / step)); k * step <= hi; k++) {
        var L = k * step, A = a >= L, B = b >= L, C = c >= L, D = d >= L, e = [];
        var top = 2 * o, bottom = 2 * (o + W), left = 2 * o + 1, right = 2 * (o + 1) + 1;
        if (A !== B) e.push(top);
        if (B !== C) e.push(right);
        if (D !== C) e.push(bottom);
        if (A !== D) e.push(left);
        if (!e.length) continue;
        var lv = levels[k] || (levels[k] = { segs: [], at: new Map() });
        var pairs = e.length === 2 ? [e] : (A === ((a + b + c + d) / 4 >= L) ? [[top, right], [bottom, left]] : [[top, left], [right, bottom]]);
        pairs.forEach(function (s) {
          var n = lv.segs.push({ a: s[0], b: s[1], used: false }) - 1;
          s.forEach(function (id) { var l = lv.at.get(id); if (l) l.push(n); else lv.at.set(id, [n]); });
        });
      }
    }
    var lines = [];
    Object.keys(levels).forEach(function (key) {
      var lv = levels[key], L = key * step;
      function point(id) {
        var o = id >> 1, x = o % W, y = (o - x) / W, q = id & 1 ? o + W : o + 1, t = (L - v[o]) / (v[q] - v[o]);
        return id & 1 ? [x, y + t] : [x + t, y];
      }
      function follow(ids) { // 끝점에 이어지는 조각을 차례로 붙인다
        for (;;) {
          var end = ids[ids.length - 1], next = (lv.at.get(end) || []).find(function (n) { return !lv.segs[n].used; });
          if (next === undefined) return;
          var s = lv.segs[next];
          s.used = true;
          ids.push(s.a === end ? s.b : s.a);
        }
      }
      lv.segs.forEach(function (s) {
        if (s.used) return;
        s.used = true;
        var ids = [s.a, s.b];
        follow(ids);
        ids.reverse();
        follow(ids);
        if (ids.length > 4) lines.push({ k: +key, pts: ids.map(point) });
      });
    });
    return lines;
  }
  function showContour(gl, three) {
    ["h3-line", "h3-line-major"].forEach(function (id) { if (gl.getLayer(id)) gl.setLayoutProperty(id, "visibility", three && opt.line ? "visible" : "none"); });
  }
  function drawContour() {
    var gl = lastGl;
    if (!gl || !opt.line || moving || gl.getPitch() <= 0.5 || !gl.getLayer("h3-water") || gl.getZoom() < 11) return;
    if (contourBusy) { contourAgain = true; return; }
    var c = gl.getCenter(), z = Math.max(11, Math.min(14, Math.floor(gl.getZoom()))), n = Math.pow(2, z), r = c.lat * Math.PI / 180;
    var step = z >= 14 ? 5 : z === 13 ? 10 : 20;
    var x0 = Math.floor((c.lng + 180) / 360 * n) - 2, y0 = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n) - 2;
    var key = z + "/" + x0 + "/" + y0;
    if (contourKey === key && gl.getSource("h3-lines")) return;
    var jobs = [];
    for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) jobs.push(tileHeights(z, x0 + i, y0 + j));
    contourBusy = true;
    Promise.all(jobs).then(function (hs) {
      if (gl !== lastGl) return;
      var W = 128 * N, v = new Float32Array(W * W);
      hs.forEach(function (h, k) {
        if (!h) return;
        for (var y = 0; y < 128; y++) v.set(h.subarray(y * 128, y * 128 + 128), (Math.floor(k / N) * 128 + y) * W + (k % N) * 128);
      });
      var lines = contourLines(smooth(smooth(v, W, W), W, W), W, W, step);
      function coord(p) {
        var x = x0 + (p[0] + 0.5) / 128, y = y0 + (p[1] + 0.5) / 128;
        return [x / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI];
      }
      var data = { type: "FeatureCollection", features: lines.map(function (l) { return { type: "Feature", properties: { m: l.k % 5 ? 0 : 1 }, geometry: { type: "LineString", coordinates: l.pts.map(coord) } }; }) };
      if (gl.getSource("h3-lines")) gl.getSource("h3-lines").setData(data);
      else gl.addSource("h3-lines", { type: "geojson", data: data });
      [["h3-line", 0, 0.8, 0.45], ["h3-line-major", 1, 1.7, 0.7]].forEach(function (s) {
        if (!gl.getLayer(s[0])) gl.addLayer({ id: s[0], type: "line", source: "h3-lines", filter: ["==", ["get", "m"], s[1]],
          layout: { "line-join": "round" }, paint: { "line-color": "#6e5330", "line-width": s[2], "line-opacity": s[3] } }, "h3-water");
      });
      contourKey = key;
      showContour(gl, gl.getPitch() > 0.5);
    }).catch(function (e) { msg("등고선 실패: " + (e && e.message || e)); }).then(function () {
      contourBusy = false;
      if (contourAgain) { contourAgain = false; reliefSoon(); }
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
  function loadFloors() {
    fetch("hongbu3d_floors.json").then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (j) { floors = j; colorSoon(); }).catch(function (e) { msg("최고층 파일 읽기 실패: " + (e && e.message || e)); });
  }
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
    if (!gl || !opt.bld || moving || gl.getPitch() <= 0.5 || gl.getZoom() < 13 || !gl.getLayer("h3-bld")) return;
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
        var dongs = { max: 0 }; // 이 단지의 네이버 동 층수 가운데 가장 큰 값
        rings(rec.poly).forEach(function (r) {
          var x0 = 999, y0 = 999, x1 = -999, y1 = -999;
          r.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
          var item = { r: r, c: color, f: floors && floors[String(a.id)] || 0, d: dongs };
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
      apts.forEach(function (a) { var cx = complexAt(a.x, a.y); if (cx) { cx.nv = true; cx.d.max = Math.max(cx.d.max, a.floor); } });
      // 단지의 동이 모두 4층 이하인데 거래·매물에 10층 이상이 있으면 네이버 층수가 틀린 것(새 단지에 2로 오는 경우) → 단지 최고층을 쓴다
      apts.forEach(function (a) { var cx = complexAt(a.x, a.y); if (cx && cx.f >= 10 && cx.d.max <= 4) a.floor = cx.f; });
      function plain(h) { return !opt.theme ? "#ddd7cb" : h < 24 ? LOWC : "#ede8de"; }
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

  // 네이버의 idle 은 타일을 다 받은 뒤에야 온다. 3D 는 받을 타일이 많아 마커가 늦으므로 지도가 멈추면 바로 한 번 알린다
  var markTimer = 0;
  function markersSoon() {
    clearTimeout(markTimer);
    markTimer = setTimeout(function () {
      if (moving || !lastGl || lastGl.getPitch() <= 0.5 || (lastGl.isMoving && lastGl.isMoving())) return;
      attempt("마커 갱신", function () { naver.maps.Event.trigger(window.map, "idle"); });
    }, 80);
  }

  // 지도가 새로 만들어지거나(백지도 전환) 스타일이 바뀌면 다시 얹는다
  var tries = 0;
  setInterval(function () {
    var m = window.map, gl = m && m._mapbox;
    if (!gl) {
      if (isBlank()) return;
      if (gone()) drop();
      if (++tries === 20) msg("3D 지도 엔진이 준비되지 않았습니다(기기에서 WebGL 사용 불가일 수 있음).");
      return;
    }
    if (!gl.style || !gl.style._loaded) return;
    attempt("마커 범위", function () { nearOnly(m); });
    if (gl !== lastGl) {
      lastGl = gl;
      had3d = true;
      cxSig = "";
      lightOn = false;
      terOn = 0;
      gl.on("sourcedata", function (e) { if ((e.sourceId === "h3-ofm" || e.sourceId === "h3-gov" || e.sourceId === "sample") && e.isSourceLoaded && !moving && gl.getPitch() > 0.5) { colorSoon(); reliefSoon(); judgeSoon(); } });
      gl.on("moveend", function () { if (!moving && gl.getPitch() > 0.5) { colorSoon(); judgeSoon(); } });
      gl.on("rotatestart", startMove);
      gl.on("pitchstart", startMove);
      gl.on("rotateend", function () { endSoon(350); });
      gl.on("pitchend", function () { endSoon(350); });
      gl.on("error", function (e) { var t = String(e && e.error && e.error.message || ""); if (/h3-|openfreemap|elevation-tiles/i.test(t)) msg(t.slice(0, 160)); });
      gl.on("moveend", function () { if (!moving) reliefSoon(); });
      gl.on("moveend", markersSoon);
      attempt("확대 단계", function () { bindSteps(gl); });
      ensure(gl);
    } else if (used && !gl.getLayer("h3-bld")) {
      relief = null;
      terOn = 0;
      cxSig = "";
      ensure(gl);
    } else if (portalData && !gl.getLayer("h3-portal")) {
      ensure(gl); // 입구 목록이 늦게 도착한 경우
    }
  }, 700);

  // 휴대폰이 그래픽 연결을 거두면(앱 전환 뒤 등) 네이버가 스스로 평면 지도로 바꾸고 3D 지도를 없앤다(2026-12-05).
  // 없어진 지도를 계속 만지면 단추만 켜지고 화면은 평면이라, 손에서 놓고 새로고침을 권한다
  var had3d = false;
  function gone() { return had3d && !isBlank() && !(window.map && window.map._mapbox); }
  function drop() {
    if (!lastGl) return;
    lastGl = null;
    clearTimeout(endTimer);
    moving = false;
    window.__h3Moving = false;
    showMarkers(true);
    $("h3leg").style.display = "none";
    syncBar(false);
  }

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
    showMarkers(false); // 움직이는 동안에는 마커를 잠시 숨겨 가볍게 한다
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
      keepView();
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
  // 확대·축소: '미세조정'을 켰으면 지도에 맡겨 연속으로, 아니면 직접 받아 벌리는 도중에 1단계씩 바로 바꾼다
  function pinched(p) {
    if (fineOn()) { touch.mode = "pinch"; naverGestures(true); return; }
    touch.mode = "step";
    naverGestures(false);
    var from = engagedAt(p);
    touch.step = { dist: from.dist, x: (from.x1 + from.x2) / 2, y: (from.y1 + from.y2) / 2, zoom: window.map.getZoom(), n: 0 };
    stepPinch(p);
  }
  // 처음 두 손가락을 댄 위치가 기준. 기울기·회전을 하다가 바뀐 경우는 지금 위치가 기준
  function engagedAt(p) { return touch.back ? p : touch.s; }
  // 벌린 정도(2배 = 1)를 단계 수로: 0.22 에서 첫 단계, 그 뒤 0.7 마다 한 단계
  function stepsOf(l) {
    var a = Math.abs(l);
    return a < 0.22 ? 0 : (l < 0 ? -1 : 1) * (1 + Math.floor((a - 0.22) / 0.7));
  }
  var ANIM = 300, settleTimer = 0;
  // 부드럽게 넘어가던 중에 끊겨 중간 값에 멈췄으면 목표 단계로 마저 간다
  function settle(st) {
    clearTimeout(settleTimer);
    if (!st || st.to === undefined) return;
    settleTimer = setTimeout(function () {
      if (fingers) return;
      attempt("단계 마무리", function () { if (Math.abs(window.map.getZoom() - st.to) > 0.01) window.map.setZoom(st.to, true); });
    }, ANIM + 150);
  }
  function stepPinch(p) {
    var st = touch.step, x = (p.x1 + p.x2) / 2, y = (p.y1 + p.y2) / 2, dx = x - st.x, dy = y - st.y;
    if (st.dist < 1 || p.dist < 1) return;
    var busy = st.at !== undefined && Date.now() - st.at < ANIM; // 넘어가는 중에 지도를 밀면 움직임이 끊긴다
    if (!busy && Math.abs(dx) + Math.abs(dy) >= 1) { // 두 손가락으로 함께 밀면 지도도 따라간다
      st.x = x;
      st.y = y;
      attempt("두 손가락 이동", function () { window.map.panBy(new naver.maps.Point(-dx, -dy)); });
    }
    var l = Math.log(p.dist / st.dist) / Math.LN2, n = stepsOf(l);
    // 경계에서 손이 떨려 왔다 갔다 하지 않게, 되돌아갈 때는 0.1 더 와야 바꾼다
    if (st.n && Math.abs(n) < Math.abs(st.n) && Math.abs(stepsOf(l + (st.n > 0 ? 0.1 : -0.1))) >= Math.abs(st.n)) n = st.n;
    if (n === st.n) return;
    st.n = n;
    attempt("두 손가락 한 단계", function () {
      var z = window.map.getZoom(), to = clampZoom(n ? Math.round(st.zoom) + n : st.zoom);
      st.to = to;
      if (Math.abs(to - z) > 0.001) { st.at = Date.now(); zoomAt(to - z, x, y, true); }
    });
  }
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
      if (near >= 14) { pinched(p); return; } // 두 손가락이 모두 움직이면 확대·이동
      if (far <= 32 || near > 0.3 * far) return;
      // 하나는 대고 있고 하나만 미는 중: 위아래 = 기울기, 좌우 = 회전
      var mover = m1 > m2 ? 1 : 2;
      if (!longTouch(mover === 1 ? s.id2 : s.id1, mover === 1 ? s.x2 : s.x1, mover === 1 ? s.y2 : s.y1, touch.at)) { pinched(p); return; }
      var mx = mover === 1 ? dx1 : dx2, my = mover === 1 ? dy1 : dy2;
      // 비스듬한 방향으로 두 손가락 사이를 좁히거나 벌리는 것은 확대·축소다
      var slant = Math.min(Math.abs(mx), Math.abs(my)) > 0.6 * Math.max(Math.abs(mx), Math.abs(my));
      var lx = s.x2 - s.x1, ly = s.y2 - s.y1;
      if (slant && Math.abs(mx * lx + my * ly) > 0.8 * far * Math.sqrt(lx * lx + ly * ly)) { pinched(p); return; }
      var up = Math.abs(my) >= Math.abs(mx);
      if (!up && lastGl.getPitch() <= 0.5) { pinched(p); return; }
      touch.mode = up ? "tilt" : "spin";
      touch.tilt = lastGl.getPitch();
      touch.rot = lastGl.getBearing();
      aim(s, mover);
      mark(p);
      naverGestures(false);
      return;
    }
    if (touch.mode === "step") { stepPinch(p); return; }
    if (!engaged()) return;
    // 댄 손가락까지 움직이기 시작하면 확대·축소로 보고 조작을 지도에 돌려준다
    var hx = touch.mover === 1 ? p.x2 - s.x2 : p.x1 - s.x1, hy = touch.mover === 1 ? p.y2 - s.y2 : p.y1 - s.y1;
    if (Math.sqrt(hx * hx + hy * hy) > 22) {
      if (Date.now() - touch.back.at < 800) camera(Math.round(touch.back.tilt), Math.round(touch.back.rot));
      pinched(p);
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
    else if (d.mode === "step") { naverGestures(true); settle(d.step); }
  }
  window.addEventListener("touchstart", touchBegin, { capture: true, passive: true });
  window.addEventListener("touchmove", touchMove, { capture: true, passive: false });
  window.addEventListener("touchend", touchEnd, { capture: true, passive: true });
  window.addEventListener("touchcancel", touchEnd, { capture: true, passive: true });
  // 기울이거나 돌리는 동안에는 지도가 같은 손가락을 이동·확대로 받지 않게 한다
  window.addEventListener("pointermove", function (e) {
    if (e.pointerType === "touch" && touch && touch.mode !== "pinch") e.stopImmediatePropagation();
  }, true);

  // 확대·축소는 평면(2D)·3D 모두 1단계씩 한다('확대/축소 미세조정'을 켜면 조금씩)
  var goal = null, stepAt = 0, fineZoom = null;
  var fingers = 0, pinchFrom = null, snapTimer = 0, stepBound = null;
  function flat() { return !!lastGl && lastGl.getPitch() <= 0.5 && !moving; }
  function clampZoom(z) {
    var m = window.map, lo = m.getMinZoom ? m.getMinZoom() : 6, hi = m.getMaxZoom ? m.getMaxZoom() : 21;
    return Math.max(lo, Math.min(hi, z));
  }
  function above(z) { return Math.floor(z + 0.01) + 1; } // 지금보다 한 단계 위의 정수
  function below(z) { return Math.ceil(z - 0.01) - 1; }
  function scrolls(el, stop) { // 지도 위의 스크롤 되는 글상자 위에서는 휠을 가로채지 않는다
    for (; el && el !== stop; el = el.parentElement)
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    return false;
  }
  var FINEKEY = "hongbuFineZoom";
  function fineOn() {
    var el = document.getElementById("toggleFineZoom");
    return !!(el && el.checked);
  }
  function fineSaved() { // 화면 설정이 되살아나기 전(처음 열 때)에도 중간 값을 되돌리지 않도록 따로 적어 둔다
    try { return window.localStorage.getItem(FINEKEY) === "1"; } catch (e) { return false; }
  }
  window.addEventListener("change", function (e) {
    if (!e.target || e.target.id !== "toggleFineZoom") return;
    try { window.localStorage.setItem(FINEKEY, e.target.checked ? "1" : "0"); } catch (err) {}
    if (!e.target.checked) { fineZoom = null; pinchFrom = null; snapSoon(0); } // 끄면 바로 정수 단계로
  }, true);
  function zoomAt(delta, x, y, smooth) { // 가리키는 곳을 중심으로. smooth 가 아니면 중간 과정 없이 한 번에
    var r = lastGl.getContainer().getBoundingClientRect(), c = lastGl.unproject([x - r.left, y - r.top]);
    window.map.zoomBy(delta, new naver.maps.LatLng(c.lat, c.lng), !!smooth);
  }
  // 휠 한 단계는 짧게 이어서 넘어간다. 지도의 zoomBy 는 넘어가는 시간(0.5초)을 바꿀 수 없어 엔진에 바로 시킨다
  var GLIDE = 150;
  function glideAt(delta, x, y) {
    var r = lastGl.getContainer().getBoundingClientRect();
    lastGl.easeTo({ zoom: lastGl.getZoom() + delta, around: lastGl.unproject([x - r.left, y - r.top]), duration: GLIDE });
  }
  // 미세조정 때는 조금씩(휠 한 칸에 0.1단계, 터치패드의 작은 값은 그만큼 더 잘게)
  function fineWheel(d, x, y) {
    attempt("미세 확대", function () {
      var z = window.map.getZoom(), next = clampZoom(z - Math.max(-0.1, Math.min(0.1, d * 0.01)));
      goal = null;
      if (Math.abs(next - z) < 0.001) return;
      zoomAt(next - z, x, y);
      fineZoom = window.map.getZoom(); // 일부러 맞춘 중간 값은 정수로 되돌리지 않는다
    });
  }
  // 휠: 값이 작아도 바로 1단계, 잇따라 쏟아지는 값(터치패드·관성)은 0.16초에 한 번만
  function stepWheel(e) {
    var box = document.getElementById("map"); // 마커 위에서 굴려도 받도록 창에서 받아 지도 안인지 본다
    if (!box || !box.contains(e.target) || !lastGl || scrolls(e.target, box)) return;
    e.preventDefault();
    e.stopPropagation();
    var now = Date.now(), x = e.clientX, y = e.clientY, d = e.deltaY;
    if (e.ctrlKey !== fineOn()) { if (d) fineWheel(e.deltaMode ? d * 40 : d, x, y); return; } // Ctrl 을 누르고 굴리면 잠시 설정과 반대로
    if (Math.abs(d) < (e.deltaMode ? 0.1 : 4) || now - stepAt < 160) return;
    var base = goal !== null && now - stepAt < 400 ? goal : null;
    stepAt = now;
    attempt("한 단계 확대", function () {
      var m = window.map, z = m.getZoom(), from = base === null ? z : base;
      // 중간 값에서도 한 번 굴리면 눈에 띄게 바뀌도록 0.25 넘게 떨어진 정수로 간다
      var next = clampZoom(d < 0 ? Math.floor(from + 0.25) + 1 : Math.ceil(from - 0.25) - 1);
      goal = next;
      if (Math.abs(next - z) < 0.01) return;
      glideAt(next - z, x, y);
    });
  }
  // 두 손가락 확대는 손을 뗀 뒤 정수 단계로 맞춘다. 평면에서는 3D 에서 돌아옴·저장된 위치의 중간 값도 맞춘다
  // (3D 에서 끌기만 한 뒤에는 건드리지 않는다)
  function snapSoon(ms) {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(snapZoom, ms);
  }
  function snapZoom() {
    if (fingers || !lastGl) return;
    if (moving || (lastGl.isMoving && lastGl.isMoving())) { snapSoon(250); return; }
    if (fineOn() || (pinchFrom === null && fineSaved())) { pinchFrom = null; return; }
    attempt("단계 맞춤", function () {
      var z = window.map.getZoom(), from = pinchFrom, to;
      pinchFrom = null;
      if (from !== null && z - from > 0.15) to = Math.max(Math.round(z), above(from));
      else if (from !== null && from - z > 0.15) to = Math.min(Math.round(z), below(from));
      else if (!flat() || (from === null && fineZoom !== null && Math.abs(z - fineZoom) < 0.02)) return;
      else to = from === null ? Math.floor(z + 0.3) : Math.round(from);
      to = clampZoom(to);
      if (Math.abs(to - z) > 0.01) window.map.setZoom(to, true);
    });
  }
  function bindSteps(gl) {
    if (stepBound === gl) return;
    stepBound = gl;
    attempt("휠 방식", function () { window.map.setOptions({ scrollWheel: false }); }); // 지도 자체의 연속 휠 확대는 끈다
    gl.on("moveend", function () { snapSoon(300); });
    snapSoon(300);
  }
  window.addEventListener("wheel", stepWheel, { capture: true, passive: false });
  window.addEventListener("touchstart", function (e) {
    fingers = e.touches.length;
    clearTimeout(snapTimer);
    if (fingers === 2 && pinchFrom === null && lastGl) pinchFrom = window.map.getZoom();
  }, { capture: true, passive: true });
  function lifted(e) {
    fingers = e.touches.length;
    if (!fingers) snapSoon(250);
  }
  window.addEventListener("touchend", lifted, { capture: true, passive: true });
  window.addEventListener("touchcancel", lifted, { capture: true, passive: true });

  var backTilt = Math.max(10, Math.min(MAXTILT, opt.tilt)), backRot = opt.rot; // 마지막 3D 기울기·회전
  // 지금 눕혀 둔 기울기와 회전을 기억한다(거의 평면인 상태는 제외)
  function keepView() {
    if (!lastGl || lastGl.getPitch() < 10) return;
    keep("tilt", backTilt = Math.round(lastGl.getPitch()));
    keep("rot", backRot = Math.round(lastGl.getBearing()));
  }
  function syncBar(three) {
    btn.classList.toggle("on", three);
    placeGear();
  }
  btn.onclick = function () {
    if (gone()) {
      drop();
      if (confirm("3D 지도 연결이 끊겼습니다. 새로고침하면 다시 쓸 수 있습니다.\n지금 새로고침할까요?")) location.reload();
      return;
    }
    if (lastGl && lastGl.getPitch() > 0.5) {
      keepView();
      camera(0, 0);
    } else {
      attempt("확대", function () { if (window.map.getZoom() < 15) window.map.setZoom(15); });
      camera(backTilt, backRot);
    }
  };
  $("h3home").onclick = function () { keep("tilt", backTilt = HOME); keep("rot", backRot = 0); camera(HOME, 0); };
  ["hill", "theme", "bld", "low", "color", "line", "shade", "band"].forEach(function (k) {
    var box = $("h3" + k);
    box.checked = opt[k];
    box.onchange = function () {
      keep(k, this.checked);
      subRows();
      apply();
    };
  });
  $("h3xq").onclick =function () { this.blur(); showHelp(true); };
  $("h3exag").value = opt.exag;
  $("h3xv").textContent = opt.exag.toFixed(1);
  $("h3alpha").value = opt.alpha;
  subRows();
  $("h3rreset").onclick = function () { camera(lastGl ? Math.round(lastGl.getPitch()) : +$("h3tilt").value, 0); };
  gear.onclick = function (e) { e.stopPropagation(); pan.style.display = pan.style.display === "block" ? "none" : "block"; placeGear(); };
  $("h3tilt").oninput = function () { camera(+this.value, +$("h3rot").value); };
  $("h3rot").oninput = function () { camera(+$("h3tilt").value, +this.value); };
  // 마우스로 만진 슬라이더에 초점이 남으면 나중에 누른 화살표 키가 지도를 돌린다
  $("h3tilt").onpointerup = $("h3rot").onpointerup = function () { this.blur(); };
  // 끄는 동안에는 숫자만 바꾸고, 손을 뗄 때 지형을 한 번만 다시 만든다
  $("h3exag").oninput = function () { $("h3xv").textContent = (+this.value).toFixed(1); };
  $("h3exag").onchange = function () { keep("exag", +this.value); apply(); };
  $("h3alpha").oninput = function () { keep("alpha", +this.value); apply(); };
})();
