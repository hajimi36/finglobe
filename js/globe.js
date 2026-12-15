/* ==========================================================
   FinGlobe - 3D 地球引擎 v3（Three.js r128 + OrbitControls）
   风格：极简抽象艺术 · 点状地球 · TRAE 黑白绿 + 热点红黄蓝
   地球：半透明海洋墨黑球体 + 绿色大陆点阵（按大洲分组）+ 细网格
   交互：悬停大洲 -> 该大洲点阵放大；悬停热点 -> 信息窗
   热点：贴服球面的点阵徽标（红/橙/黄/浅蓝/蓝 按热度）
   ========================================================== */
(function (global) {
  "use strict";

  /* 热点热度外观：红/橙/蓝三色（世界空间点径，随热度增大） */
  var HEAT_STYLE = [
    { color: "#4d9eff", size: 0.030 },  // 0 平静 蓝
    { color: "#4d9eff", size: 0.034 },  // 1 关注 蓝
    { color: "#ff9f43", size: 0.040 },  // 2 升温 橙
    { color: "#ff4757", size: 0.046 },  // 3 火热 红
    { color: "#ff4757", size: 0.052 }   // 4 极热 红
  ];
  /* 侧边栏 / 信息窗中的热度文字色 */
  var HEAT_COLORS = ["#4d9eff", "#4d9eff", "#ff9f43", "#ff4757", "#ff4757"];
  var HEAT_LABELS = ["平静", "关注", "升温", "火热", "极热"];

  var R = 1; // 地球半径（组内再缩放 0.95）

  function FinGlobe(canvas) {
    this.canvas = canvas;
    this.hotspots = [];
    this.continentMeshes = [];
    this._continentTarget = null;
    this._hoverId = null;
    this._selectedId = null;
    this._fly = null;
    this._paused = false;
    this._userDragging = false;
    this._osc = 0;
    this._autoBase = null;
    this._YAXIS = new THREE.Vector3(0, 1, 0);
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._tmpV = new THREE.Vector3();
    this.viewRegion = { left: 0, top: 0, width: 1, height: 1 };

    this._initScene();
    this._buildEarth();
    this._buildContinents();
    this._buildGrid();
    this._buildStars();
    this._bindResize();
    this._animate();
  }

  FinGlobe.HEAT_COLORS = HEAT_COLORS;
  FinGlobe.HEAT_LABELS = HEAT_LABELS;

  /* ---------- 场景初始化 ---------- */
  FinGlobe.prototype._initScene = function () {
    var canvas = this.canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
    this.camera.position.set(0, 0.25, 4.85);
    this._updateView();

    this.controls = new THREE.OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.autoRotate = false; // 自转改为下方有限幅度摆动（保持北半球朝观众）
    this.controls.autoRotateSpeed = 0.45;
    this.controls.rotateSpeed = 0.5;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 2.8;
    this.controls.maxDistance = 7;
    this.controls.enablePan = false;

    // 用户拖拽期间暂停摆动，松手后以当前视角为基准继续摆动
    this.controls.addEventListener("start", function () { this._userDragging = true; }.bind(this));
    this.controls.addEventListener("end", function () {
      this._userDragging = false;
      this._autoBase = this.camera.position.clone();
      this._osc = 0;
    }.bind(this));

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    var sun = new THREE.DirectionalLight(0xffffff, 0.85);
    sun.position.set(5, 2, 3);
    this.scene.add(sun);
    var rim = new THREE.DirectionalLight(0x0FDC78, 0.5);
    rim.position.set(-4, -1, -3);
    this.scene.add(rim);

    this._autoBase = this.camera.position.clone();
  };

  /* ---------- 视口偏移：把地球居中到侧边栏左侧的自由区域 ---------- */
  FinGlobe.prototype._updateView = function () {
    var freeW = window.innerWidth - (window.innerWidth > 1000 ? 392 : 0);
    this.viewRegion = { left: 0, top: 0, width: freeW, height: window.innerHeight };
    if (freeW < window.innerWidth) {
      this.camera.setViewOffset(window.innerWidth, window.innerHeight, 0, 0, freeW, window.innerHeight);
    } else {
      this.camera.clearViewOffset();
    }
  };

  /* ---------- 半透明海洋球体 + 略微倾斜 ---------- */
  FinGlobe.prototype._buildEarth = function () {
    this.earthGroup = new THREE.Group();
    this.earthGroup.scale.setScalar(0.95);
    // 北半球倾向观众（财经事件集中在北半球）
    this.earthGroup.rotation.set(0.3, 0, -0.15);
    this.scene.add(this.earthGroup);

    var geo = new THREE.SphereGeometry(R, 64, 64);
    var mat = new THREE.MeshStandardMaterial({
      color: 0x0b0e12,
      roughness: 0.9,
      metalness: 0.06,
      transparent: true,   // 海洋微透（85% 不透明，几乎实心）
      opacity: 0.85
    });
    this.earthMesh = new THREE.Mesh(geo, mat);
    this.earthGroup.add(this.earthMesh);

    var glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.5
    }));
    glow.scale.set(2.9, 2.9, 1);
    this.earthGroup.add(glow);
  };

  function makeGlowTexture() {
    var c = document.createElement("canvas");
    c.width = c.height = 256;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(128, 128, 62, 128, 128, 128);
    g.addColorStop(0, "rgba(15,220,120,0.34)");
    g.addColorStop(0.45, "rgba(15,220,120,0.12)");
    g.addColorStop(1, "rgba(15,220,120,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }

  /* ---------- 大陆点阵（按大洲分组，支持悬停放大） ---------- */
  FinGlobe.prototype._buildContinents = function () {
    var data = window.LAND_CONTINENTS || { groups: [] };
    var dotTex = makeDotTexture();
    var self = this;

    data.groups.forEach(function (group) {
      var positions = new Float32Array(group.length * 3);
      var centroid = new THREE.Vector3();
      for (var i = 0; i < group.length; i++) {
        var v = self.latLngToVec3(group[i][0], group[i][1], R * 1.0015);
        positions[i * 3] = v.x;
        positions[i * 3 + 1] = v.y;
        positions[i * 3 + 2] = v.z;
        centroid.add(v);
      }
      centroid.multiplyScalar(1 / group.length).normalize();

      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      var mat = new THREE.PointsMaterial({
        color: 0x0FDC78,
        size: 2.3,
        sizeAttenuation: false,
        map: dotTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false
      });
      var pts = new THREE.Points(geo, mat);
      self.earthGroup.add(pts);
      self.continentMeshes.push({ points: pts, centroid: centroid, scale: 1 });
    });
  };

  function makeDotTexture() {
    var c = document.createElement("canvas");
    c.width = c.height = 32;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.55, "rgba(255,255,255,0.85)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  }

  /* ---------- 悬停大洲：命中哪个大洲，哪个大洲放大 ---------- */
  FinGlobe.prototype.setContinentFocus = function (worldPoint) {
    var idx = null;
    if (worldPoint) {
      var local = this.earthGroup.worldToLocal(worldPoint.clone()).normalize();
      var bestA = 0.38; // 约 22°
      for (var i = 0; i < this.continentMeshes.length; i++) {
        var a = this.continentMeshes[i].centroid.angleTo(local);
        if (a < bestA) {
          bestA = a;
          idx = i;
        }
      }
    }
    this._continentTarget = idx;
    // 悬停大洲时暂停自转，让放大效果稳定；离开时恢复
    if (idx !== null) this.pauseAutoRotate();
    else this.resumeAutoRotate();
  };

  /* ---------- 极细经纬网格 ---------- */
  FinGlobe.prototype._buildGrid = function () {
    var mat = new THREE.LineBasicMaterial({
      color: 0x0FDC78,
      transparent: true,
      opacity: 0.055,
      depthWrite: false
    });
    var i, lng, pts;
    for (var lat = -60; lat <= 60; lat += 30) {
      pts = [];
      for (i = 0; i <= 96; i++) {
        lng = i / 96 * 360 - 180;
        pts.push(this.latLngToVec3(lat, lng, R * 1.004));
      }
      this.earthGroup.add(new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(pts), mat));
    }
    for (lng = 0; lng < 360; lng += 30) {
      pts = [];
      for (i = 0; i <= 96; i++) {
        var lat2 = -90 + i / 96 * 180;
        pts.push(this.latLngToVec3(lat2, lng, R * 1.004));
      }
      this.earthGroup.add(new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(pts), mat));
    }
  };

  /* ---------- 星空 ---------- */
  FinGlobe.prototype._buildStars = function () {
    var count = 700;
    var positions = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      var r = 9 + Math.random() * 8;
      var theta = Math.random() * Math.PI * 2;
      var phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    var mat = new THREE.PointsMaterial({
      color: 0x8f8f96,
      size: 1.4,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.5
    });
    this.scene.add(new THREE.Points(geo, mat));
  };

  /* ---------- 坐标换算 ---------- */
  FinGlobe.prototype.latLngToVec3 = function (lat, lng, r) {
    var phi = (90 - lat) * Math.PI / 180;
    var theta = (lng + 180) * Math.PI / 180;
    return new THREE.Vector3(
      -r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi),
      r * Math.sin(phi) * Math.sin(theta)
    );
  };

  /* ---------- 热点：单个点（贴球面、世界尺寸，随镜头缩放） ---------- */
  FinGlobe.prototype.setHotspots = function (items) {
    this.hotspots.forEach(function (hs) { this.earthGroup.remove(hs.group); }, this);
    this.hotspots = [];

    var dotTex = makeDotTexture();

    items.forEach(function (item) {
      var level = item.heat_level || 0;
      var st = HEAT_STYLE[level];
      var dir = this.latLngToVec3(item.region.lat, item.region.lng, 1);

      var group = new THREE.Group();
      // 抬离球面少许，避免点与球面穿插
      group.position.copy(dir.multiplyScalar(R * 1.025));

      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
      var mat = new THREE.PointsMaterial({
        color: st.color,
        size: st.size,
        sizeAttenuation: true,   // 世界空间尺寸：贴住球面、随缩放自然变化
        map: dotTex,
        transparent: true,
        opacity: 1,
        depthTest: true,
        depthWrite: false
      });
      var pts = new THREE.Points(geo, mat);
      group.add(pts);

      group.userData = {
        item: item,
        level: level,
        baseSize: st.size,
        phase: Math.random() * Math.PI * 2,
        pts: pts
      };

      this.earthGroup.add(group);
      this.hotspots.push(group);
    }, this);
  };

  /* ---------- 拾取：返回 {item, point} 或 null ---------- */
  FinGlobe.prototype.pickHit = function (clientX, clientY) {
    var r = this.viewRegion;
    this._ndc.x = ((clientX - r.left) / r.width) * 2 - 1;
    this._ndc.y = -((clientY - r.top) / r.height) * 2 + 1;

    this._raycaster.setFromCamera(this._ndc, this.camera);
    var hits = this._raycaster.intersectObject(this.earthMesh, false);
    if (!hits.length) return null;

    var hitN = hits[0].point.clone().normalize();
    var best = null;
    var bestAngle = 0.13;
    for (var i = 0; i < this.hotspots.length; i++) {
      var wp = this.hotspots[i].getWorldPosition(this._tmpV).clone().normalize();
      var ang = wp.angleTo(hitN);
      if (ang < bestAngle) {
        bestAngle = ang;
        best = this.hotspots[i].userData.item;
      }
    }
    return { item: best, point: hits[0].point };
  };

  FinGlobe.prototype.pick = function (clientX, clientY) {
    var res = this.pickHit(clientX, clientY);
    return res ? res.item : null;
  };

  /* ---------- 屏幕坐标投影（信息窗定位用） ---------- */
  FinGlobe.prototype.projectToScreen = function (item) {
    for (var i = 0; i < this.hotspots.length; i++) {
      var hs = this.hotspots[i];
      if (hs.userData.item.id === item.id) {
        var v = hs.getWorldPosition(this._tmpV).clone();
        v.project(this.camera);
        var r = this.viewRegion;
        return {
          x: (v.x + 1) / 2 * r.width + r.left,
          y: (-v.y + 1) / 2 * r.height + r.top,
          behind: v.z > 1
        };
      }
    }
    return null;
  };

  /* ---------- 镜头飞向热点 ---------- */
  FinGlobe.prototype.flyTo = function (item) {
    var dir = null;
    for (var i = 0; i < this.hotspots.length; i++) {
      if (this.hotspots[i].userData.item.id === item.id) {
        dir = this.hotspots[i].getWorldPosition(this._tmpV).clone().normalize();
        break;
      }
    }
    if (!dir) return;

    this.controls.enabled = false;
    this._fly = {
      start: performance.now(),
      dur: 950,
      from: this.camera.position.clone(),
      to: dir.multiplyScalar(4.5)
    };
    this.setSelected(item.id);
  };

  /* ---------- 高亮控制 ---------- */
  FinGlobe.prototype.setHovered = function (id) { this._hoverId = id; };

  FinGlobe.prototype.setSelected = function (id) { this._selectedId = id; };

  FinGlobe.prototype.pauseAutoRotate = function () { this._paused = true; };

  FinGlobe.prototype.resumeAutoRotate = function () { this._paused = false; };

  FinGlobe.prototype._applyHighlight = function () {
    for (var i = 0; i < this.hotspots.length; i++) {
      var hs = this.hotspots[i];
      var id = hs.userData.item.id;
      var isFocus = id === this._hoverId || id === this._selectedId;
      var dim = (this._selectedId && !isFocus);
      var pts = hs.userData.pts;
      var base = hs.userData.baseSize;
      var targetOpacity = dim ? 0.25 : 1;
      var targetSize = isFocus ? base * 1.5 : base;
      pts.material.opacity += (targetOpacity - pts.material.opacity) * 0.25;
      pts.material.size += (targetSize - pts.material.size) * 0.25;
    }
  };

  /* ---------- 动画循环 ---------- */
  FinGlobe.prototype._animate = function () {
    var self = this;
    var clock = new THREE.Clock();
    var ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

    function loop() {
      requestAnimationFrame(loop);
      var t = clock.getElapsedTime();

      // 高热度热点呼吸（点径在基础尺寸附近起伏）
      for (var i = 0; i < self.hotspots.length; i++) {
        var hs = self.hotspots[i];
        if (hs.userData.level >= 3) {
          var w = Math.sin(t * 2.0 + hs.userData.phase) * 0.5 + 0.5;
          var base = hs.userData.baseSize;
          var cur = hs.userData.pts.material.size;
          var target = base * (1 + 0.12 * w);
          hs.userData.pts.material.size = cur + (target - cur) * 0.15;
        }
      }

      // 大洲悬停放大动画
      for (var j = 0; j < self.continentMeshes.length; j++) {
        var c = self.continentMeshes[j];
        var target = (self._continentTarget === j) ? 1.15 : 1;
        c.scale += (target - c.scale) * 0.08;
        c.points.scale.setScalar(c.scale);
        c.points.material.opacity = Math.min(1, 0.92 + (c.scale - 1) * 0.8);
      }

      // 有限幅度摆动自转：始终围绕北半球朝向的基准视角，±24°
      if (self.controls.enabled && !self._fly && !self._paused && !self._userDragging) {
        self._osc += 0.0012;
        var a = Math.sin(self._osc) * 0.42;
        self.camera.position.copy(self._autoBase).applyAxisAngle(self._YAXIS, a);
      }

      // 镜头飞行
      if (self._fly) {
        var f = self._fly;
        var p = Math.min((performance.now() - f.start) / f.dur, 1);
        self.camera.position.lerpVectors(f.from, f.to, ease(p));
        if (p >= 1) {
          self._fly = null;
          self.controls.enabled = true;
          // 飞行结束后以热点视角为新的摆动基准
          self._autoBase = self.camera.position.clone();
          self._osc = 0;
        }
      }

      self._applyHighlight();
      self.controls.update();
      self.renderer.render(self.scene, self.camera);
    }
    loop();
  };

  FinGlobe.prototype.onResize = function () {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this._updateView();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  FinGlobe.prototype._bindResize = function () {
    window.addEventListener("resize", this.onResize.bind(this));
  };

  global.FinGlobe = FinGlobe;
})(window);
