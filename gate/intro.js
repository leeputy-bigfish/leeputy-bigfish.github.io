/* =========================================================
   入户页 · 开屏控制
   时间轴在 intro.css 里跑；这里只做四件事：
   ① 撒一把水里的浮游（canvas）② 到点收幕 ③ 允许跳过 ④ 收尾清理
   ========================================================= */
(function () {
  "use strict";

  var html = document.documentElement;
  if (!html.classList.contains("intro-on")) return;

  var root = document.getElementById("intro");
  var skipBtn = document.getElementById("introSkip");
  if (!root) { html.classList.remove("intro-on"); return; }

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var seekAt = (location.search.match(/[?&]introat=(\d+)/) ||
                location.search.match(/[?&]introhold=(\d+)/) || [])[1];

  var OUT_AT = 3700;   // 白闪最亮之后，开始掀幕
  var CLEAR_AT = 4380; // 幕布撤干净，交出页面

  var done = false;
  var timers = [];

  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

  /* ---------- 收幕 ---------- */
  function finish() {
    if (done) return;
    done = true;
    stopSea();
    root.classList.add("is-out");
    if (skipBtn) skipBtn.classList.add("is-out");
    later(function () {
      html.classList.remove("intro-on");
      if (root.parentNode) root.parentNode.removeChild(root);
      if (skipBtn && skipBtn.parentNode) skipBtn.parentNode.removeChild(skipBtn);
    }, 700);
  }

  /* ---------- 跳过 ---------- */
  function skip() {
    if (done) return;
    timers.forEach(clearTimeout);
    timers.length = 0;
    finish();
  }

  root.addEventListener("pointerdown", function () { skip(); });
  document.addEventListener("keydown", function (e) {
    if (done) return;
    if (e.key === "Escape" || e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      skip();
    }
  });

  if (skipBtn) skipBtn.addEventListener("click", function (e) { e.stopPropagation(); skip(); });

  /* ---------- 水里的浮游 ---------- */
  var cv = document.getElementById("introSea");
  var ctx = cv && cv.getContext ? cv.getContext("2d", { alpha: true }) : null;
  var DPR = 1, W = 0, H = 0;
  var parts = [];
  var raf = 0;
  var t0 = 0;
  var pointer = { x: -9999, y: -9999, seen: false };
  var TAU = Math.PI * 2;

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function sprite(rgb) {
    var c = document.createElement("canvas");
    c.width = c.height = 64;
    var g = c.getContext("2d");
    var h = 32;
    var grd = g.createRadialGradient(h, h, 0, h, h, h);
    grd.addColorStop(0, "rgba(" + rgb + ",0.95)");
    grd.addColorStop(0.28, "rgba(" + rgb + ",0.42)");
    grd.addColorStop(0.62, "rgba(" + rgb + ",0.10)");
    grd.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(h, h, h, 0, TAU);
    g.fill();
    return c;
  }

  var SP = [sprite("127,227,207"), sprite("120,190,250"), sprite("214,242,255")];

  function build() {
    parts.length = 0;
    var n = Math.max(34, Math.min(150, Math.round((W * H) / 15000)));
    for (var i = 0; i < n; i++) {
      var fore = i < 7; // 最前面几颗：大、暗、慢，撑一点纵深
      parts.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: fore ? rnd(7, 15) : rnd(0.4, 2.1),
        a: fore ? rnd(0.05, 0.13) : rnd(0.10, 0.55),
        vy: fore ? rnd(0.015, 0.06) : rnd(0.03, 0.20),
        vx: rnd(-0.04, 0.04),
        ph: Math.random() * TAU,
        sw: rnd(0.2, 0.9),
        k: (Math.random() * 3) | 0
      });
    }
  }

  function resize() {
    if (!cv) return;
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth;
    H = cv.clientHeight;
    cv.width = Math.max(1, Math.round(W * DPR));
    cv.height = Math.max(1, Math.round(H * DPR));
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    build();
  }

  function draw(t) {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    var wake = Math.min(1, Math.max(0, (t - 240) / 1300));
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.y -= p.vy;
      p.x += p.vx + Math.sin(t * 0.0007 + p.ph) * p.sw * 0.16;
      if (p.y < -24) { p.y = H + 24; p.x = Math.random() * W; }
      if (p.x < -24) p.x = W + 24;
      if (p.x > W + 24) p.x = -24;

      var px = p.x, py = p.y;
      if (pointer.seen) {
        var dx = px - pointer.x, dy = py - pointer.y;
        var d2 = dx * dx + dy * dy;
        if (d2 < 26000) {
          var d = Math.sqrt(d2) || 1;
          var push = (1 - d / 161) * 22;
          px += (dx / d) * push;
          py += (dy / d) * push;
        }
      }

      var tw = 0.55 + 0.45 * Math.sin(t * 0.0016 + p.ph * 2.1);
      ctx.globalAlpha = Math.min(1, p.a * tw * wake);
      var s = p.r * 6;
      ctx.drawImage(SP[p.k], px - s / 2, py - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function loop(now) {
    if (!t0) t0 = now;
    draw(now - t0);
    raf = requestAnimationFrame(loop);
  }

  function startSea() {
    if (!ctx || reduce) return;
    resize();
    raf = requestAnimationFrame(loop);
  }

  function stopSea() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  if (cv) {
    startSea();
    window.addEventListener("resize", function () {
      clearTimeout(cv._t);
      cv._t = setTimeout(resize, 150);
    }, { passive: true });
    window.addEventListener("pointermove", function (e) {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.seen = true;
    }, { passive: true });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stopSea();
      else if (!done && !raf) { t0 = 0; raf = requestAnimationFrame(loop); }
    });
  }

  /* ---------- 调试：?introat=2600 把整条时间轴拨到那一刻定格 ---------- */
  if (seekAt) {
    seek(+seekAt);
    return;
  }

  later(finish, OUT_AT);

  function seek(ms) {
    html.classList.add("intro-seek");
    var all = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
    all.forEach(function (el) {
      var cs = window.getComputedStyle(el);
      var names = cs.animationName;
      if (!names || names === "none") return;
      var del = cs.animationDelay.split(",").map(function (s) {
        var v = parseFloat(s);
        return isNaN(v) ? 0 : v * 1000;
      });
      el.style.animationDelay = del.map(function (d) { return (d - ms) + "ms"; }).join(", ");
      el.style.animationPlayState = "paused";
    });
    if (skipBtn) {
      var sb = window.getComputedStyle(skipBtn);
      var sd = parseFloat(sb.animationDelay);
      skipBtn.style.animationDelay = ((isNaN(sd) ? 0 : sd * 1000) - ms) + "ms";
      skipBtn.style.animationPlayState = "paused";
    }
    var deep = Math.min(1, Math.max(0, (ms - 820) / 1500));
    root.style.setProperty("--i-deep", String(deep));
    if (ctx) {
      stopSea();
      draw(ms);
    }
  }
})();
