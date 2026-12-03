// 홍부 3D 시험판 전용: GL 지도의 이벤트에는 domEvent 가 없고 pointerEvent 만 있다 → 같은 이름으로 채워 준다
(function () {
  "use strict";
  var E = window.naver && naver.maps && naver.maps.Event;
  if (!E) return;
  ["addListener", "once"].forEach(function (name) {
    var orig = E[name];
    if (typeof orig !== "function") return;
    E[name] = function (target, type, fn) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof fn === "function") {
        args[2] = function (e) {
          // 우클릭 끌기(회전·기울기) 직후의 우클릭은 버린다
          if (type === "rightclick" && Date.now() < (window.__h3SuppressRight || 0)) return;
          if (e && typeof e === "object" && e.pointerEvent && !e.domEvent) {
            try { e.domEvent = e.pointerEvent; } catch (x) {}
          }
          return fn.apply(this, arguments);
        };
      }
      return orig.apply(this, args);
    };
  });
})();
