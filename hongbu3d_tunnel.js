// 3D 언덕을 높여도 터널이 땅 모양을 따라 휘지 않게: 터널 입구 두 곳을 짝지어 두 입구 높이를 곧게 잇는 반투명 도로로 그린다.
// 사용: H3Tunnel.install(gl, { url: ".../bld/portal.json" 또는 portals: [[경도, 위도, 안쪽 방향(도), 폭(m)], ...] })
//       H3Tunnel.setVisible(true/false)   (gl = window.map._mapbox)
// 되살린 방식: 이전 상도터널 시험의 custom 3d 층(queryTerrainElevation 값은 행렬과 같은 기준이라 그대로 높이로 씀)
(function () {
  var ID = "h3-tunnel", COVER = "h3-tunnel-cover";
  var EDGE = 0.8, DASH = 40; // 테두리 폭(m), 길이 방향 점선 조각 수
  var gl0 = null, opts = {}, tunnels = [], visible = true, hidden = null, timer = null;

  function merc(lng, lat, alt) {
    var r = lat * Math.PI / 180;
    return [(lng + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI) / 2, alt / (2 * Math.PI * 6371008.8 * Math.cos(r))];
  }
  function meters(a, b) { // a → b 의 동·북 방향 거리(m)
    var kx = 111320 * Math.cos(a[1] * Math.PI / 180);
    return [(b[0] - a[0]) * kx, (b[1] - a[1]) * 110950];
  }

  // 입구 짝짓기: A 의 안쪽 방향 앞에 있고, B 의 안쪽 방향이 A 를 향하는 가장 가까운 입구(서로 그렇게 고른 경우만)
  function pair(list) {
    // 전국 입구 수천 곳을 모두 서로 비교하면 1초가 걸린다 → 격자로 나눠 3km 안에 들 수 있는 이웃 칸만 본다
    var CELL = 0.04, grid = {};
    function cell(v) { return Math.floor(v / CELL); }
    list.forEach(function (p, i) { var k = cell(p[0]) + "," + cell(p[1]); (grid[k] || (grid[k] = [])).push(i); });
    function best(i) {
      var a = list[i], ba = a[2] * Math.PI / 180, da = [Math.sin(ba), Math.cos(ba)], pick = -1, dist = 1e9;
      function see(j) {
        if (j === i) return;
        var b = list[j], v = meters(a, b), len = Math.hypot(v[0], v[1]);
        if (len < 30 || len > 3000) return;
        var bb = b[2] * Math.PI / 180, db = [Math.sin(bb), Math.cos(bb)];
        var ahead = (v[0] * da[0] + v[1] * da[1]) / len, back = -(v[0] * db[0] + v[1] * db[1]) / len;
        if (ahead > 0.8 && back > 0.8 && (len < dist || (len === dist && j < pick))) { dist = len; pick = j; }
      }
      for (var x = cell(a[0]) - 1; x <= cell(a[0]) + 1; x++)
        for (var y = cell(a[1]) - 1; y <= cell(a[1]) + 1; y++) (grid[x + "," + y] || []).forEach(see);
      return pick;
    }
    var out = [];
    list.forEach(function (a, i) {
      var j = best(i);
      if (j > i && best(j) === i) out.push({ a: [a[0], a[1]], b: [list[j][0], list[j][1]], half: Math.min(a[3], list[j][3]) / 2 });
    });
    return out;
  }

  // 길 띠를 덮는 땅색 덮개(지형에 붙는 면) — 네이버 도로면에서 터널 노면만 골라 숨길 수 없어서 위를 덮는다
  function coverData() {
    return { type: "FeatureCollection", features: tunnels.map(function (t) {
      var v = meters(t.a, t.b), len = Math.hypot(v[0], v[1]), nx = -v[1] / len, ny = v[0] / len;
      var kx = 111320 * Math.cos(t.a[1] * Math.PI / 180), ky = 110950, w = t.half + 1.5, cut = Math.min(12, len / 4) / len;
      function p(s, o) { return [t.a[0] + (t.b[0] - t.a[0]) * s + nx * o / kx, t.a[1] + (t.b[1] - t.a[1]) * s + ny * o / ky]; }
      return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[p(cut, -w), p(1 - cut, -w), p(1 - cut, w), p(cut, w), p(cut, -w)]] } };
    }) };
  }

  function build(list, origin) {
    var fill = [], edge = [];
    list.forEach(function (it) {
      var t = it.t, ends = it.e, a = t.a, b = t.b, kx = 111320 * Math.cos(a[1] * Math.PI / 180), ky = 110950;
      var v = meters(a, b), len = Math.hypot(v[0], v[1]), nx = -v[1] / len, ny = v[0] / len, H = t.half;
      function pt(s, off) {
        var m = merc(a[0] + (b[0] - a[0]) * s + nx * off / kx, a[1] + (b[1] - a[1]) * s + ny * off / ky, ends[0] + (ends[1] - ends[0]) * s);
        return [m[0] - origin[0], m[1] - origin[1], m[2]];
      }
      function quad(out, s0, s1, o0, o1) {
        [pt(s0, o0), pt(s1, o0), pt(s1, o1), pt(s0, o0), pt(s1, o1), pt(s0, o1)].forEach(function (p) { out.push(p[0], p[1], p[2]); });
      }
      quad(fill, 0, 1, -H, H);
      for (var s = 0; s < DASH; s += 2) {
        quad(edge, s / DASH, (s + 1.3) / DASH, -H - EDGE, -H);
        quad(edge, s / DASH, (s + 1.3) / DASH, H, H + EDGE);
      }
      quad(edge, 0, 3 / len, -H, H);
      quad(edge, 1 - 3 / len, 1, -H, H);
    });
    return { fill: new Float32Array(fill), edge: new Float32Array(edge) };
  }

  function on3d(map) { return visible && map.getPitch() > 0.5 && !!(map.getTerrain && map.getTerrain()); }

  var layer = {
    id: ID, type: "custom", renderingMode: "3d",
    onAdd: function (map, gl) {
      function shader(type, src) {
        var s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      }
      var p = gl.createProgram();
      gl.attachShader(p, shader(gl.VERTEX_SHADER, "uniform mat4 u_m; attribute vec3 a_p; void main() { gl_Position = u_m * vec4(a_p, 1.0); }"));
      gl.attachShader(p, shader(gl.FRAGMENT_SHADER, "precision mediump float; uniform vec4 u_c; void main() { gl_FragColor = u_c; }"));
      gl.linkProgram(p);
      this.map = map; this.p = p;
      this.a = gl.getAttribLocation(p, "a_p"); this.m = gl.getUniformLocation(p, "u_m"); this.c = gl.getUniformLocation(p, "u_c");
      this.buf = gl.createBuffer();
    },
    render: function (gl, matrix) {
      var map = this.map;
      if (!tunnels.length || !on3d(map) || map.getZoom() < 13) return;
      var bd = map.getBounds(), w = bd.getWest(), e = bd.getEast(), s = bd.getSouth(), n = bd.getNorth(), mx = (e - w) * 0.3, my = (n - s) * 0.3;
      var list = [];
      tunnels.forEach(function (t) {
        var inA = t.a[0] > w - mx && t.a[0] < e + mx && t.a[1] > s - my && t.a[1] < n + my;
        var inB = t.b[0] > w - mx && t.b[0] < e + mx && t.b[1] > s - my && t.b[1] < n + my;
        if (!inA && !inB) return;
        var ea = map.queryTerrainElevation({ lng: t.a[0], lat: t.a[1] }), eb = map.queryTerrainElevation({ lng: t.b[0], lat: t.b[1] });
        if (ea == null || eb == null) return;
        list.push({ t: t, e: [ea + 0.5, eb + 0.5] });
      });
      if (!list.length) return;
      var c = map.getCenter(), origin = merc(c.lng, c.lat, 0);
      var v = build(list, origin), m = Array.prototype.slice.call(matrix), k;
      for (k = 0; k < 4; k++) m[12 + k] = matrix[k] * origin[0] + matrix[4 + k] * origin[1] + matrix[12 + k];
      gl.useProgram(this.p);
      gl.uniformMatrix4fv(this.m, false, new Float32Array(m));
      gl.disable(gl.DEPTH_TEST); // 언덕 속이므로 비쳐 보이게
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.enableVertexAttribArray(this.a);
      var self = this;
      [[v.fill, [0.95, 0.86, 0.72], 0.55], [v.edge, [0.43, 0.34, 0.28], 0.85]].forEach(function (d) {
        gl.bufferData(gl.ARRAY_BUFFER, d[0], gl.DYNAMIC_DRAW);
        gl.vertexAttribPointer(self.a, 3, gl.FLOAT, false, 0, 0);
        gl.uniform4f(self.c, d[1][0] * d[2], d[1][1] * d[2], d[1][2] * d[2], d[2]);
        gl.drawArrays(gl.TRIANGLES, 0, d[0].length / 3);
      });
      gl.enable(gl.DEPTH_TEST);
    }
  };

  // 3D 언덕 표현 중에는 네이버의 지표에 붙은 터널 시설 층을 숨기고, 아니면 되돌린다
  function hide(gl, on) {
    if (on === !!hidden) return;
    if (!on) {
      hidden.forEach(function (id) { if (gl.getLayer(id)) gl.setLayoutProperty(id, "visibility", "visible"); });
      hidden = null;
      return;
    }
    hidden = gl.getStyle().layers.filter(function (l) {
      return /터널|지하도/.test(l.id) && /^(road_facility_polygon|union_line|road_line)$/.test(l["source-layer"] || "") && (l.layout || {}).visibility !== "none";
    }).map(function (l) { return l.id; });
    hidden.forEach(function (id) { gl.setLayoutProperty(id, "visibility", "none"); });
  }

  function firstSymbol(gl) {
    var sym = gl.getStyle().layers.filter(function (l) { return l.type === "symbol"; })[0];
    return sym && sym.id;
  }

  function tick() {
    var gl = gl0;
    if (!gl || !gl.getStyle || !gl.isStyleLoaded || !gl.getStyle()) return;
    try {
      if (!tunnels.length) return;
      var sym = firstSymbol(gl);
      if (!gl.getSource(COVER)) gl.addSource(COVER, { type: "geojson", data: coverData() });
      if (!gl.getLayer(COVER)) {
        hidden = null; // 스타일이 새로 깔렸으면 숨긴 목록도 새로
        gl.addLayer({ id: COVER, type: "fill", source: COVER, minzoom: 13,
          paint: { "fill-color": opts.coverColor || "#efebe3", "fill-opacity": opts.coverOpacity == null ? 0.85 : opts.coverOpacity } }, sym);
      }
      if (!gl.getLayer(ID)) gl.addLayer(layer, sym);
      var three = on3d(gl);
      // 값이 바뀔 때만 쓴다. 같은 값이라도 쓰면 지도가 다시 그려지고 idle 이 또 와서 0.7초마다 홍부의 지도 갱신이 돌았다
      var want = three ? "visible" : "none";
      if (gl.getLayoutProperty(COVER, "visibility") !== want) gl.setLayoutProperty(COVER, "visibility", want);
      hide(gl, three);
    } catch (e) { window.__h3tunnel = String(e && e.message || e); }
  }

  window.H3Tunnel = {
    install: function (gl, o) {
      gl0 = gl; opts = o || {};
      function use(list) { tunnels = pair(list || []); tick(); }
      if (opts.portals) use(opts.portals);
      else if (opts.url) fetch(opts.url).then(function (r) { return r.ok ? r.json() : []; }).then(use, function () { use([]); });
      if (!timer) timer = setInterval(tick, 700);
      gl.on("pitchend", tick);
    },
    setVisible: function (on) {
      visible = !!on;
      tick();
      if (gl0 && gl0.triggerRepaint) gl0.triggerRepaint();
    },
    pairs: function () { return tunnels; }
  };
})();
