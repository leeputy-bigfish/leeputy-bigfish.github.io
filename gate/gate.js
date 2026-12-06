/* 入户页 · 粒子
   两层水雪 + 一层会呼吸的浮游光点，跟着指针轻轻躲。
   没有依赖，就一个 canvas。 */
(function () {
  "use strict";

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var canvas = document.getElementById("sea");
  var ctx = canvas && canvas.getContext ? canvas.getContext("2d", { alpha: true }) : null;
  var depthEl = document.getElementById("depth");
  var glowEl = document.getElementById("pointerGlow");

  var DPR = 1, W = 0, H = 0;
  var snow = [], motes = [];
  var last = 0, raf = 0, running = false, diving = false;
  var pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999, seen: false };
  var TAU = Math.PI * 2;

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function makeSprite(rgb, size) {
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var g = c.getContext("2d");
    var h = size / 2;
    var grd = g.createRadialGradient(h, h, 0, h, h, h);
    grd.addColorStop(0, "rgba(" + rgb + ",0.95)");
    grd.addColorStop(0.25, "rgba(" + rgb + ",0.5)");
    grd.addColorStop(0.6, "rgba(" + rgb + ",0.12)");
    grd.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(h, h, h, 0, TAU);
    g.fill();
    return c;
  }

  var SP_MINT = makeSprite("127,227,207", 96);
  var SP_SEA = makeSprite("90,168,242", 96);
  var SP_PALE = makeSprite("205,238,255", 96);

  function build() {
    snow.length = 0;
    motes.length = 0;

    var area = Math.max(1, W * H);

    var nSnow = Math.max(48, Math.min(260, Math.round(area / 7600)));
    for (var i = 0; i < nSnow; i++) {
      snow.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: rnd(0.35, 1.6),
        a: rnd(0.06, 0.4),
        vy: rnd(0.04, 0.26),
        vx: rnd(-0.05, 0.05),
        ph: Math.random() * TAU,
        sw: rnd(0.2, 0.8)
      });
    }

    var nMote = Math.max(9, Math.min(38, Math.round(area / 42000)));
    var pals = [SP_MINT, SP_SEA, SP_PALE];
    for (var j = 0; j < nMote; j++) {
      motes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: rnd(8, 34),
        a: rnd(0.09, 0.3),
        img: pals[j % 3],
        vy: rnd(-0.14, -0.02),
        vx: rnd(-0.08, 0.08),
        ph: Math.random() * TAU,
        sw: rnd(0.25, 1)
      });
    }
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(W * DPR));
    canvas.height = Math.max(1, Math.round(H * DPR));
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    build();
  }

  function draw(dt) {
    ctx.clearRect(0, 0, W, H);

    var pull = diving ? -9 : 1;
    var px = pointer.x, py = pointer.y;
    var i, p, s;

    /* 水雪 */
    ctx.fillStyle = "#d3efff";
    for (i = 0; i < snow.length; i++) {
      p = snow[i];
      p.ph += 0.005 * dt * p.sw;
      p.y += p.vy * dt * pull;
      p.x += p.vx * dt;
      s = Math.sin(p.ph) * 13 * p.sw;

      if (p.y > H + 12) { p.y = -12; p.x = Math.random() * W; }
      if (p.y < -12) { p.y = H + 12; p.x = Math.random() * W; }
      if (p.x < -12) p.x = W + 12;
      if (p.x > W + 12) p.x = -12;

      ctx.globalAlpha = p.a;
      ctx.beginPath();
      ctx.arc(p.x + s, p.y, p.r, 0, TAU);
      ctx.fill();
    }

    /* 浮游的光点 */
    for (i = 0; i < motes.length; i++) {
      p = motes[i];
      p.ph += 0.0032 * dt * p.sw;
      p.y += p.vy * dt * (diving ? -7 : 1);
      p.x += p.vx * dt;

      var sx = p.x + Math.sin(p.ph) * 22 * p.sw;
      var sy = p.y + Math.cos(p.ph * 0.8) * 11 * p.sw;

      if (pointer.seen) {
        var dx = sx - px, dy = sy - py;
        var d2 = dx * dx + dy * dy;
        var R = 190;
        if (d2 < R * R) {
          var d = Math.sqrt(d2) || 1;
          var f = (1 - d / R) * 26;
          sx += (dx / d) * f;
          sy += (dy / d) * f;
        }
      }

      if (sy < -60) sy = H + 40;
      if (sy > H + 60) sy = -40;
      if (sx < -60) sx = W + 40;
      if (sx > W + 60) sx = -40;

      var flick = 0.72 + 0.28 * Math.sin(p.ph * 1.6 + i);
      ctx.globalAlpha = Math.min(1, Math.max(0, p.a * flick));
      ctx.drawImage(p.img, sx - p.r, sy - p.r, p.r * 2, p.r * 2);
    }

    ctx.globalAlpha = 1;
  }

  function frame(now) {
    var dt = last ? Math.min(3, (now - last) / 16.667) : 1;
    last = now;
    draw(dt);
    if (running) raf = requestAnimationFrame(frame);
  }

  function start() {
    if (!ctx || running || reduce) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  /* ---------- 深度计 ---------- */
  var DEPTH = 1038;
  function countDepth() {
    if (!depthEl) return;
    if (reduce) {
      depthEl.textContent = "−" + DEPTH.toLocaleString("en-US");
      return;
    }
    var t0 = 0;
    function step(now) {
      if (!t0) t0 = now;
      var k = Math.min(1, (now - t0) / 2600);
      var eased = 1 - Math.pow(1 - k, 3);
      var v = Math.round(DEPTH * eased);
      depthEl.textContent = "−" + v.toLocaleString("en-US");
      if (k < 1) requestAnimationFrame(step);
    }
    setTimeout(function () { requestAnimationFrame(step); }, 500);
  }

  /* ---------- 指针 ---------- */
  function onMove(x, y) {
    pointer.tx = x;
    pointer.ty = y;
    if (!pointer.seen) {
      pointer.seen = true;
      pointer.x = x;
      pointer.y = y;
      if (glowEl) {
        glowEl.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      }
      document.body.classList.add("has-pointer");
    }
  }

  function followGlow() {
    if (!glowEl) return;
    pointer.x += (pointer.tx - pointer.x) * (reduce ? 1 : 0.09);
    pointer.y += (pointer.ty - pointer.y) * (reduce ? 1 : 0.09);
    glowEl.style.transform = "translate3d(" + pointer.x + "px," + pointer.y + "px,0)";
  }

  /* ---------- 潜进去 ---------- */
  function dive(ev) {
    var link = document.getElementById("enter");
    if (reduce) return;
    if (diving) return;
    if (ev) ev.preventDefault();
    diving = true;
    document.body.classList.add("diving");
    setTimeout(function () {
      window.location.href = (link && link.getAttribute("href")) || "/home/";
    }, 560);
  }

  /* ---------- 启动 ---------- */
  if (ctx) {
    resize();
    if (reduce) {
      draw(1);
    } else {
      start();
    }

    window.addEventListener("resize", function () {
      clearTimeout(resize._t);
      resize._t = setTimeout(function () {
        resize();
        if (reduce) draw(1);
      }, 140);
    }, { passive: true });

    window.addEventListener("pointermove", function (e) {
      onMove(e.clientX, e.clientY);
    }, { passive: true });

    window.addEventListener("pointerleave", function () {
      pointer.seen = false;
      pointer.x = -9999;
      pointer.y = -9999;
      document.body.classList.remove("has-pointer");
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stop();
      else { last = 0; start(); }
    });
  }

  if (glowEl && !reduce) {
    (function loop() {
      followGlow();
      requestAnimationFrame(loop);
    })();
  } else if (glowEl) {
    glowEl.style.display = "none";
  }

  countDepth();

  var enter = document.getElementById("enter");
  if (enter) {
    enter.addEventListener("click", dive);
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || diving) return;
      if (e.target && (e.target.tagName === "A" || e.target.tagName === "BUTTON")) return;
      dive(e);
    });
  }
})();
