# 동탄역 → 집 (FromDTStoHome)

동탄역에서 집까지 타는 버스 8개 노선의 실시간 위치를 iPhone Safari에서 확인하는 개인용 PWA.

**모니터링 노선**: 200, 205, 208, 18, H2, H9, H12, H17

---

## 빠른 시작

```bash
npm install
cp .env.example .env   # API_KEY 입력
node server.js
# → http://localhost:3000
```

---

## Railway 배포 (단계별)

### 1단계: GitHub 레포 push

```bash
git add .
git commit -m "Initial commit"
git push origin main
```

### 2단계: Railway 프로젝트 생성

1. [railway.app](https://railway.app) 접속 → **Start a New Project**
2. **Deploy from GitHub repo** 선택 → 이 레포 선택 → **Deploy Now**

### 3단계: 환경변수 설정

Railway 대시보드 → 프로젝트 → **Variables** 탭:

| Key | Value |
|-----|-------|
| `API_KEY` | 공공데이터포털 API 키 (디코딩된 값) |

### 4단계: 도메인 발급

**Settings** → **Domains** → **Generate Domain** → `xxx.up.railway.app` 형태의 URL 발급

### 5단계: iPhone 홈 화면에 추가 (PWA)

1. iPhone Safari에서 Railway 도메인 접속
2. 하단 **공유(□↑)** → **"홈 화면에 추가"** → **추가**
3. 홈 화면의 **동탄버스** 앱 실행

---

## routeId 설정 (중요)

현재 `routes.json`에 아래 5개 노선의 `routeId`가 비어 있습니다.

| 노선 | routeId |
|------|---------|
| 208  | ❌ 미설정 |
| H17  | ❌ 미설정 |
| 18   | ❌ 미설정 |
| H2   | ❌ 미설정 |
| H9   | ❌ 미설정 |

### routeId 찾는 방법

**방법 A — 경기버스정보시스템 앱 (추천)**
1. 앱스토어에서 "경기버스정보" 앱 설치
2. 노선 검색 → 해당 노선 탭 → URL 또는 공유 링크에서 routeId 확인

**방법 B — 공공데이터포털에서 추가 API 신청**
1. [data.go.kr](https://data.go.kr) 로그인
2. `경기도_버스노선 정보 조회 서비스` 검색 → 활용신청
3. 승인 후 `busrouteservice` API 자동 조회 기능 활성화됨 (서버가 자동으로 처리)

**방법 C — 직접 입력**
`routes.json`에서 해당 노선의 `"routeId": null` 부분을 찾아 ID를 직접 입력:
```json
{ "num": "208", "routeId": "여기에입력", ... }
```

---

## 동탄역 stationSeq 자동 탐지

`busrouteservice` API 없이도, 서버가 버스 운행 중 **자동으로** 동탄역의 stationSeq를 학습합니다.

- 버스가 동탄역 정류장에 도착하는 순간 탐지 완료
- 탐지 결과는 `routes.json`에 자동 저장 (재시작 후에도 유지)
- 초기 실행 시 앱에 **"탐지 중…"** 표시 → 버스 운행 시간대에 자동 해결

---

## 서버 상태 확인

```bash
curl http://localhost:3000/api/status
```

```json
[
  { "num": "200", "routeId": "233000268", "targetSeq": 42, "ready": true },
  { "num": "208", "routeId": "❌ 미설정", "targetSeq": "⏳ 탐지 대기", "ready": false }
]
```

---

## 환경변수

| 변수명 | 설명 | 기본값 |
|--------|------|--------|
| `API_KEY` | 공공데이터포털 경기도버스 API 키 (디코딩) | 필수 |
| `PORT` | 서버 포트 | `3000` |

---

## 공공데이터 API

- **기관**: 경기도 버스정보시스템 (data.go.kr/6410000)
- **현재 사용**: `buslocationservice/v2/getBusLocationListv2` (버스 실시간 위치)
- **선택 사용**: `busrouteservice/v2/getBusRouteListv2`, `getBusRouteStationListv2` (403 시 자동 탐지로 대체)

---

## 작동 원리

1. **서버 시작 시**: routeId 미설정 노선 자동 조회 시도 (busrouteservice API 허용 시)
2. **매 요청마다**: 8개 노선 위치를 병렬 조회 → 동탄역 이전 버스 필터 → 남은 정거장 계산
3. **자동 탐지**: 버스가 동탄역 정류장에 있을 때 stationSeq 학습 후 routes.json에 저장
4. **프론트엔드**: 30초마다 `/api/buses` 호출, 카운트다운 타이머와 함께 카드 렌더링
