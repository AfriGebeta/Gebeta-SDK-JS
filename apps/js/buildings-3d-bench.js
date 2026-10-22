// Benchmark for the 3D buildings demo. Open buildings-3d.html?bench=1 (plus ?tiles=...) and it
// flies a fixed route over Addis, then reports frame timing and tile transfer. Reload between
// runs so every run starts with an empty tile cache.
(function () {
  var ROUTE = [
    { name: 'CBE Tower', center: [38.7548, 9.015], zoom: 16.6, bearing: -20, pitch: 62 },
    { name: 'Meskel Sq.', center: [38.7614, 9.0112], zoom: 16.4, bearing: -30, pitch: 62 },
    { name: 'Bole', center: [38.788, 8.9965], zoom: 16.2, bearing: 40, pitch: 62 },
    { name: 'Kazanchis', center: [38.766, 9.0185], zoom: 15.2, bearing: -60, pitch: 60 },
    { name: 'Piassa', center: [38.752, 9.0345], zoom: 16.4, bearing: 20, pitch: 62 },
  ];
  var FLY_MS = 4000;
  var ORBIT_MS = 8000;

  function once(map, event) {
    return new Promise(function (resolve) {
      map.once(event, resolve);
    });
  }

  function idle(map) {
    return map.loaded() && !map.isMoving() ? Promise.resolve() : once(map, 'idle');
  }

  function percentile(sorted, p) {
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  }

  function summarize(frames, elapsedMs) {
    var sorted = frames.slice().sort(function (a, b) {
      return a - b;
    });
    return {
      fps: +(frames.length / (elapsedMs / 1000)).toFixed(1),
      p50FrameMs: +percentile(sorted, 0.5).toFixed(1),
      p95FrameMs: +percentile(sorted, 0.95).toFixed(1),
      maxFrameMs: +sorted[sorted.length - 1].toFixed(1),
      // > 50 ms is a visible hitch.
      longFrames: frames.filter(function (f) {
        return f > 50;
      }).length,
    };
  }

  /** Record frame durations while `work` runs. */
  async function measureFrames(work) {
    var frames = [];
    var last = performance.now();
    var running = true;
    function tick(now) {
      frames.push(now - last);
      last = now;
      if (running) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    var start = performance.now();
    await work();
    running = false;
    return summarize(frames.slice(1), performance.now() - start);
  }

  /**
   * Count 3D building tiles as MapLibre finishes loading them. Tiles are fetched in web
   * workers, so the page's Resource Timing API never sees them; transfer size has to come
   * from the server or DevTools.
   */
  function countTiles(map) {
    var loaded = 0;
    function onData(e) {
      if (e.sourceId === 'gebeta-buildings-3d' && e.tile && e.dataType === 'source') loaded++;
    }
    map.on('data', onData);
    return function stop() {
      map.off('data', onData);
      return loaded;
    };
  }

  async function run(map, tilesHost) {
    var stopCounting = countTiles(map);
    map.jumpTo(ROUTE[0]);
    var t0 = performance.now();
    await idle(map);
    var stops = [{ stop: ROUTE[0].name, loadMs: Math.round(performance.now() - t0) }];

    var flight = await measureFrames(async function () {
      for (var i = 1; i < ROUTE.length; i++) {
        var next = ROUTE[i];
        map.flyTo(Object.assign({ duration: FLY_MS, essential: true }, next));
        await once(map, 'moveend');
        var arrived = performance.now();
        await idle(map);
        stops.push({ stop: next.name, loadMs: Math.round(performance.now() - arrived) });
      }
    });

    // Steady-state rendering with everything loaded: one full orbit.
    var orbit = await measureFrames(function () {
      return new Promise(function (resolve) {
        var start = performance.now();
        var bearing = map.getBearing();
        (function step(now) {
          var t = (now - start) / ORBIT_MS;
          map.setBearing(bearing + 360 * Math.min(t, 1));
          if (t < 1) requestAnimationFrame(step);
          else resolve();
        })(start);
      });
    });

    return {
      tiles: tilesHost,
      userAgent: navigator.userAgent.replace(/.*(Chrome\/[\d.]+).*/, '$1'),
      gpu: gpuName(map),
      viewport: innerWidth + 'x' + innerHeight + '@' + devicePixelRatio,
      stops: stops,
      flight: flight,
      orbit: orbit,
      buildingTilesLoaded: stopCounting(),
    };
  }

  function gpuName(map) {
    try {
      var gl = map.getCanvas().getContext('webgl2') || map.getCanvas().getContext('webgl');
      var info = gl.getExtension('WEBGL_debug_renderer_info');
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown';
    } catch (e) {
      return 'unknown';
    }
  }

  function show(result) {
    var pre = document.getElementById('bench-result');
    if (!pre) {
      pre = document.createElement('pre');
      pre.id = 'bench-result';
      pre.style.cssText =
        'position:absolute;right:56px;top:10px;z-index:1000;max-height:85vh;overflow:auto;' +
        'background:rgba(255,255,255,.95);padding:12px;border-radius:8px;font-size:11px;' +
        'box-shadow:0 2px 12px rgba(0,0,0,.15);margin:0';
      document.body.appendChild(pre);
    }
    pre.textContent = JSON.stringify(result, null, 2);
  }

  window.runBuildings3DBenchmark = async function (map, tilesUrl) {
    var tilesHost = tilesUrl
      ? new URL(tilesUrl.replace(/\{[xyz]\}/g, '0')).host
      : 'tiles.gebeta.app';
    show({ status: 'running…' });
    var result = await run(map, tilesHost);
    console.log('[bench]', JSON.stringify(result));
    show(result);
    document.body.dataset.bench = JSON.stringify(result);
    return result;
  };
})();
