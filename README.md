# NOTION API HUB

## 도착지 비용 조회 (DEST_RATE)

- 대표 Notion DB: `4000b10191ce801c8ed9e2df011bf664`
- 국가별 `타리프 DB ID`, `위경도 DB ID`를 대표 DB에서 읽습니다.
- 환경변수: `NOTION_API_KEY` 또는 `NOTION_TOKEN`.
- Health: `/api/health`
- 국가: `/api/dest-rate/countries`
- 지역: `/api/dest-rate/countries/:countryId/regions`
- 선택 목록: `/api/dest-rate/countries/:countryId/tariff-options`
- 비용 결과: `/api/dest-rate/table`

비용 엔진: `api/destination/dest_table.js`.

구형 비용 API, 고정 DB 매핑 및 이전 엔트리 원본은 `_backup/legacy-destination-costs-20261222/`에 보관했습니다. 백업은 실행 경로에 연결하지 않습니다.
