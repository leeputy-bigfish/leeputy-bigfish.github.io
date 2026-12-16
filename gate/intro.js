/* =========================================================
   入户页 · 开屏控制
   时间轴在 intro.css 里跑。这里只做三件事：到点收幕、允许跳过、收尾清理。
   底图是静态的，没有 canvas，没有粒子，所以这个文件很短。
   ========================================================= */
(function () {
  "use strict";

  var html = document.documentElement;
  if (!html.classList.contains("intro-on")) return;

  var root = document.getElementById("intro");
  var skipBtn = document.getElementById("introSkip");
  if (!root) { html.classList.remove("intro-on"); return; }

  var seekAt = (location.search.match(/[?&]introat=(\d+)/) || [])[1];

  var OUT_AT = 3660;   // 白闪最亮之后，开始掀幕
  var done = false;
  var timers = [];

  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

  function finish() {
    if (done) return;
    done = true;
    root.classList.add("is-out");
    if (skipBtn) skipBtn.classList.add("is-out");
    later(function () {
      html.classList.remove("intro-on");
      if (root.parentNode) root.parentNode.removeChild(root);
      if (skipBtn && skipBtn.parentNode) skipBtn.parentNode.removeChild(skipBtn);
    }, 720);
  }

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

  /* 调试：?introat=2600 把整条时间轴拨到那一刻定格 */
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
  }
})();
