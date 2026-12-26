(function () {
  "use strict";
  var RM = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var fmt = function (n) { return Math.round(n).toLocaleString("en-US"); };

  // scroll progress + sticky bar state
  var prog = $(".px-prog"), top = $(".top");
  function onScroll() {
    var m = document.documentElement.scrollHeight - innerHeight;
    if (prog) prog.style.transform = "scaleX(" + (m > 0 ? scrollY / m : 0) + ")";
    if (top) top.classList.toggle("stuck", scrollY > 24);
  }
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // cursor glow on cards
  $$(".fact,.card,.app,.flow li,.side-box,.example").forEach(function (el) {
    el.classList.add("glow");
    el.addEventListener("pointermove", function (e) {
      var r = el.getBoundingClientRect();
      el.style.setProperty("--px", e.clientX - r.left + "px");
      el.style.setProperty("--py", e.clientY - r.top + "px");
    }, { passive: true });
  });

  // scroll reveal (classes added by JS, so the page is fully visible if this fails)
  if (!RM && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        var t = e.target;
        io.unobserve(t);
        t.classList.add("in");
        setTimeout(function () { t.classList.remove("rv", "in"); t.style.removeProperty("--d"); }, 1100);
      });
    }, { threshold: 0.12 });
    $$(".hero>div:first-child,.fact,.px-mq,.main>.app,.lab .card,.sec-h,.sec-p,.flow li,.example,.faq details").forEach(function (el, i) {
      el.style.setProperty("--d", (i % 4) * 0.08 + "s");
      el.classList.add("rv");
      io.observe(el);
    });
  }

  // stat count-up
  if (!RM && "IntersectionObserver" in window) {
    $$(".fact strong").forEach(function (el) {
      var m = el.textContent.match(/^(\d+)(.*)$/);
      if (!m) return;
      var end = +m[1], suf = m[2], done = false;
      var io2 = new IntersectionObserver(function (es) {
        if (!es[0].isIntersecting || done) return;
        done = true; io2.disconnect();
        var t0 = performance.now();
        (function f(t) {
          var p = Math.min(1, (t - t0) / 1100);
          el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))) + suf;
          if (p < 1) requestAnimationFrame(f);
        })(t0);
      });
      io2.observe(el);
    });
  }

  // orbit parallax + live demo feed
  var orbit = $(".orbit");
  if (orbit && !RM && matchMedia("(pointer:fine)").matches) {
    addEventListener("pointermove", function (e) {
      var x = e.clientX / innerWidth - 0.5, y = e.clientY / innerHeight - 0.5;
      orbit.style.transform = "translate(" + (x * -14).toFixed(1) + "px," + (y * -10).toFixed(1) + "px)";
    }, { passive: true });
  }
  var base = [44600, 45046, 44823], cur = base.slice();
  var pills = ["d1", "d2", "d3"].map(function (c) { return $(".dot." + c + " b"); });
  var chip = null;
  if (orbit) {
    chip = document.createElement("div");
    chip.className = "px-med";
    chip.innerHTML = "<i></i>Median <b>44,823</b><em>demo feed</em>";
    orbit.appendChild(chip);
  }
  function tick() {
    var drift = (Math.random() - 0.5) * 40;
    cur = cur.map(function (v, i) { return Math.max(base[i] - 300, Math.min(base[i] + 300, v + drift + (Math.random() - 0.5) * 60)); });
    pills.forEach(function (e, i) {
      if (!e) return;
      e.textContent = fmt(cur[i]);
      e.classList.remove("fl"); void e.offsetWidth; e.classList.add("fl");
    });
    if (chip) {
      var med = cur.slice().sort(function (a, b) { return a - b; })[1];
      chip.querySelector("b").textContent = fmt(med);
      chip.classList.remove("pulse"); void chip.offsetWidth; chip.classList.add("pulse");
    }
  }
  if (!RM) setInterval(tick, 2200);

  // confetti
  function burst(x, y) {
    if (RM) return;
    var c = document.createElement("canvas");
    c.className = "px-conf"; c.width = innerWidth; c.height = innerHeight;
    document.body.appendChild(c);
    var g = c.getContext("2d");
    if (!g) { c.remove(); return; }
    var cols = ["#f6e4a6", "#d9ab3f", "#e7c158", "#f6f1e4", "#34d399"], ps = [];
    for (var i = 0; i < 120; i++) {
      var a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 9;
      ps.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 6, w: 5 + Math.random() * 5, h: 3 + Math.random() * 4, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[i % cols.length] });
    }
    var t0 = performance.now();
    (function f(t) {
      var k = t - t0;
      g.clearRect(0, 0, c.width, c.height);
      ps.forEach(function (p) {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        g.save(); g.translate(p.x, p.y); g.rotate(p.r);
        g.globalAlpha = Math.max(0, 1 - k / 1800); g.fillStyle = p.c;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
      });
      if (k < 1800) requestAnimationFrame(f); else c.remove();
    })(t0);
  }

  function fill(e) { e.style.setProperty("--p", (e.value - e.min) / (e.max - e.min) * 100 + "%"); }

  // payout simulator
  var side = "above";
  function sim() {
    var t = +$("#sim-t").value, s = +$("#sim-s").value, p = +$("#sim-p").value;
    ["#sim-t", "#sim-s", "#sim-p"].forEach(function (i) { fill($(i)); });
    $("#sim-t-v").textContent = fmt(t);
    $("#sim-s-v").textContent = s + " XLM";
    $("#sim-p-v").textContent = fmt(p);
    var win = side === "above" ? p >= t : p < t;
    $("#sim-out").className = "sim-out " + (win ? "win" : "lose");
    $("#sim-res").textContent = win ? "You win " + s * 2 + " XLM" : "You lose " + s + " XLM";
    $("#sim-sub").textContent = (win ? "Net +" : "Net -") + s + " XLM. Price " + fmt(p) + " is " + (p >= t ? "at or above" : "below") + " " + fmt(t) + ". The pot is " + s * 2 + " XLM.";
    var pc = function (v) { return (v - 40000) / 10000 * 100; }, tp = pc(t), z = $("#sim-z");
    z.style.left = (side === "above" ? tp : 0) + "%";
    z.style.width = (side === "above" ? 100 - tp : tp) + "%";
    $("#sim-tk").style.left = tp + "%";
    $("#sim-pd").style.left = pc(p) + "%";
    return win;
  }

  // guard lab
  function lab() {
    var v = [1, 2, 3].map(function (n) {
      var e = $("#g" + n); fill(e);
      $("#g" + n + "-v").textContent = fmt(+e.value);
      return +e.value;
    });
    var s = v.slice().sort(function (a, b) { return a - b; }), med = s[1], gap = (s[2] - s[0]) / med * 100, ok = gap <= 5, vd = $("#lab-verdict");
    vd.className = "verdict " + (ok ? "ok" : "no");
    vd.textContent = ok ? "Used: " + fmt(med) + ", the middle price. Gap " + gap.toFixed(1) + "%." : "Blocked: gap " + gap.toFixed(1) + "% is over the 5% limit.";
  }

  if ($("#sim-t")) {
    $$(".px-seg button").forEach(function (b) {
      b.addEventListener("click", function () {
        side = b.getAttribute("data-v");
        $$(".px-seg button").forEach(function (x) { x.classList.toggle("on", x === b); });
        sim();
      });
    });
    ["#sim-t", "#sim-s", "#sim-p"].forEach(function (i) { $(i).addEventListener("input", sim); });
    ["#g1", "#g2", "#g3"].forEach(function (i) { $(i).addEventListener("input", lab); });
    $("#sim-go").addEventListener("click", function (e) {
      var el = $("#sim-p"), from = +el.value, to = Math.round((42000 + Math.random() * 5500) / 50) * 50;
      var r = e.currentTarget.getBoundingClientRect(), t0 = performance.now(), dur = RM ? 1 : 900;
      (function f(t) {
        var p = Math.min(1, (t - t0) / dur), k = 1 - Math.pow(1 - p, 3);
        el.value = Math.round((from + (to - from) * k) / 50) * 50;
        var w = sim();
        if (p < 1) requestAnimationFrame(f); else if (w) burst(r.left + r.width / 2, r.top);
      })(t0);
    });
    sim(); lab();
  }
})();
