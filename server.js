require('dotenv').config();
const express = require('express');
const fetch = require('node-fetch');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY;
const API_BASE = 'https://apis.data.go.kr/6410000';

// ─── routes.json 로드 ─────────────────────────────────────────────────────────
const routesConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8'));
const ROUTES = routesConfig.routes;

// ─── stations.json 로드 (GBIS 엑셀 기반 정류장명) ────────────────────────────
const STATIONS = JSON.parse(fs.readFileSync(path.join(__dirname, 'stations.json'), 'utf8'));

// ─── API 헬퍼 ─────────────────────────────────────────────────────────────────
function apiUrl(service, params) {
  const qs = new URLSearchParams({ serviceKey: API_KEY, _type: 'json', ...params });
  return `${API_BASE}/${service}?${qs}`;
}

async function apiFetch(url) {
  const res = await fetch(url, { timeout: 10000 });
  if (res.status === 403) throw Object.assign(new Error('API 403 Forbidden'), { code: 403 });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ─── 서버 시작 시 초기화 ──────────────────────────────────────────────────────
// busrouteservice API가 허용된 경우: routeId + 정류장 목록 자동 조회
// 403이면: routes.json의 값 + 런타임 자동 탐지로 대응
async function initOneRoute(route) {
  // 1. routeId 조회 (null인 경우에만)
  if (!route.routeId) {
    try {
      const url = apiUrl('busrouteservice/v2/getBusRouteListv2', { keyword: route.num });
      const data = await apiFetch(url);
      const list = data?.response?.msgBody?.busRouteList;
      const items = Array.isArray(list) ? list : list ? [list] : [];
      const matched = items.find(r => r.regionName === '화성');
      if (matched) {
        route.routeId = String(matched.routeId);
        console.log(`[init] ${route.num} routeId 자동 조회 성공: ${route.routeId}`);
      } else {
        console.warn(`[init] ${route.num}: 화성 노선 없음. routes.json에 routeId를 직접 입력하세요.`);
      }
    } catch (e) {
      if (e.code === 403) {
        console.warn(`[init] ${route.num}: busrouteservice 403 — routes.json에 routeId 직접 입력 필요`);
      } else {
        console.error(`[init] ${route.num} routeId 조회 실패:`, e.message);
      }
    }
  }

  // 2. 정류장 목록 + targetSeq 조회 (routeId 있고 targetSeq 모르는 경우)
  if (route.routeId && route.targetSeq == null) {
    try {
      const url = apiUrl('busrouteservice/v2/getBusRouteStationListv2', { routeId: route.routeId });
      const data = await apiFetch(url);
      const list = data?.response?.msgBody?.busRouteStationList;
      const stations = Array.isArray(list) ? list : list ? [list] : [];
      route.stations = stations;

      const target = stations.find(s => String(s.stationId) === route.targetStationId);
      if (target) {
        route.targetSeq = Number(target.stationSeq);
        console.log(`[init] ${route.num}: targetSeq=${route.targetSeq} (${route.targetStationName})`);
      } else {
        console.warn(`[init] ${route.num}: 동탄역(${route.targetStationId}) 미발견. 런타임 자동 탐지 대기.`);
      }
    } catch (e) {
      if (e.code === 403) {
        console.warn(`[init] ${route.num}: busrouteservice 403 — targetSeq는 런타임 자동 탐지로 학습됩니다.`);
      } else {
        console.error(`[init] ${route.num} 정류장 목록 조회 실패:`, e.message);
      }
    }
  }

  if (route.targetSeq != null) {
    console.log(`[init] ${route.num}: 준비 완료 (routeId=${route.routeId}, targetSeq=${route.targetSeq})`);
  }
}

async function initRoutes() {
  console.log('[init] 노선 초기화 시작 (병렬)...');
  await Promise.all(ROUTES.map(initOneRoute));
  const ready = ROUTES.filter(r => r.routeId && r.targetSeq != null).length;
  console.log(`[init] 완료: ${ready}/${ROUTES.length}개 노선 즉시 사용 가능. 나머지는 버스 운행 시 자동 탐지.`);
}

// ─── 런타임 자동 탐지 (busrouteservice 없이 stationSeq 학습) ──────────────────
// getBusLocationListv2 응답에서 stationId == targetStationId인 버스를 발견하면
// 그 stationSeq를 targetSeq로 저장
function discoverTargetSeq(route, buses) {
  const hit = buses.find(b => String(b.stationId) === route.targetStationId);
  if (!hit) return;

  const apiSeq = Number(hit.stationSeq);
  if (route.targetSeq === apiSeq) return; // 이미 정확함

  // null이거나 엑셀 값과 다르면 실제 API 값으로 업데이트
  console.log(`[discover] ${route.num}: targetSeq 업데이트 ${route.targetSeq} → ${apiSeq} (API 실측값)`);
  route.targetSeq = apiSeq;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8'));
    const r = cfg.routes.find(r => r.num === route.num);
    if (r) r.targetSeq = route.targetSeq;
    fs.writeFileSync(path.join(__dirname, 'routes.json'), JSON.stringify(cfg, null, 2), 'utf8');
    console.log(`[discover] ${route.num}: routes.json 업데이트 완료`);
  } catch (e) {
    console.warn(`[discover] routes.json 저장 실패:`, e.message);
  }
}

// ─── 정류장명 조회 ────────────────────────────────────────────────────────────
function getStationName(route, stationSeq) {
  const name = STATIONS[route.num]?.[String(stationSeq)];
  if (name) return name;
  return `정류장 ${stationSeq}`;
}

// ─── /api/buses ───────────────────────────────────────────────────────────────
app.get('/api/buses', async (req, res) => {
  try {
    const results = await Promise.all(ROUTES.map(async (route) => {
      const base = { routeNum: route.num, section: route.section };

      if (!route.routeId) {
        return { ...base, hasService: false, reason: 'routeId 미설정' };
      }

      try {
        const url = apiUrl('buslocationservice/v2/getBusLocationListv2', { routeId: route.routeId });
        const data = await apiFetch(url);
        const list = data?.response?.msgBody?.busLocationList;
        const buses = Array.isArray(list) ? list : list ? [list] : [];

        // 런타임 자동 탐지: 동탄역에 있는 버스 발견 시 targetSeq 학습
        discoverTargetSeq(route, buses);

        if (route.targetSeq == null) {
          // targetSeq 미확인: 버스 운행 시간에 동탄역 정차 버스 발견 시 자동 해결됨
          return { ...base, hasService: false, reason: '동탄역 위치 탐지 중' };
        }

        // 동탄역 이전 접근 중인 버스만 필터 (stationSeq < targetSeq)
        const approaching = buses.filter(b => Number(b.stationSeq) < route.targetSeq);

        if (approaching.length === 0) {
          return { ...base, hasService: false };
        }

        // 가장 가까운 버스 (stationSeq 최대값)
        const closest = approaching.reduce((a, b) =>
          Number(b.stationSeq) > Number(a.stationSeq) ? b : a
        );

        const remaining = route.targetSeq - Number(closest.stationSeq);
        const currentStation = getStationName(route, closest.stationSeq);

        return {
          ...base,
          hasService: true,
          remaining,
          currentStation,
          targetStation: route.targetStationName,
        };
      } catch (e) {
        console.error(`[buses] ${route.num} 위치 조회 실패:`, e.message);
        return { ...base, hasService: false };
      }
    }));

    res.json(results);
  } catch (e) {
    console.error('[buses] 전체 오류:', e.message);
    res.status(500).json({ error: '버스 정보를 가져오지 못했습니다.' });
  }
});

// ─── /api/debug — 원시 API 응답 진단용 ───────────────────────────────────────
app.get('/api/debug', async (req, res) => {
  try {
    const results = await Promise.all(ROUTES.map(async (route) => {
      const base = { routeNum: route.num, routeId: route.routeId, targetSeq: route.targetSeq, targetStationId: route.targetStationId };
      if (!route.routeId) return { ...base, error: 'routeId 미설정' };
      try {
        const url = apiUrl('buslocationservice/v2/getBusLocationListv2', { routeId: route.routeId });
        const data = await apiFetch(url);
        const list = data?.response?.msgBody?.busLocationList;
        const buses = (Array.isArray(list) ? list : list ? [list] : [])
          .map(b => ({
            stationSeq: Number(b.stationSeq),
            stationId: String(b.stationId),
            remaining: route.targetSeq != null ? route.targetSeq - Number(b.stationSeq) : null,
            atTarget: String(b.stationId) === route.targetStationId
          }))
          .sort((a, b) => a.stationSeq - b.stationSeq);
        const approachingCount = buses.filter(b => b.remaining != null && b.remaining > 0).length;
        const selectedBus = buses.filter(b => b.remaining != null && b.remaining > 0)
          .sort((a, b) => a.remaining - b.remaining)[0] || null;
        return { ...base, busCount: buses.length, approachingCount, selectedBus, buses };
      } catch (e) {
        return { ...base, error: e.message };
      }
    }));
    res.json(results);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── /api/status — 초기화 상태 확인 ──────────────────────────────────────────
app.get('/api/status', (req, res) => {
  res.json(ROUTES.map(r => ({
    num: r.num,
    routeId: r.routeId ?? '❌ 미설정',
    targetSeq: r.targetSeq ?? '⏳ 탐지 대기',
    ready: !!(r.routeId && r.targetSeq != null),
  })));
});

// ─── /api/health ──────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─── 정적 파일 ────────────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ─── 서버 시작 ────────────────────────────────────────────────────────────────
initRoutes().catch(e => {
  console.error('[init] 초기화 중 예외 발생:', e.message);
}).finally(() => {
  app.listen(PORT, () => {
    console.log(`[server] http://localhost:${PORT}`);
    console.log(`[server] 상태 확인: http://localhost:${PORT}/api/status`);
  });
});
