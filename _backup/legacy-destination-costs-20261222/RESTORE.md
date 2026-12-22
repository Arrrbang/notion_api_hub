# 구형 도착지 비용 API 백업 (2026-12-22)

원본 상대 경로 구조를 그대로 유지합니다.
- 이동: api/destination/costs.js, config/db-map.json
- 변경 전 원본 보관: api/index.js, README.md

구형 API는 메인 엔트리에서 등록하지 않습니다. 프론트엔드도 함께 정리한 버전과 사용하세요.
복구 시 이동한 파일을 원래 경로에 돌려놓고 보관된 api/index.js에서 구형 모듈 import 및 registerCostsRoutes(app) 호출을 현재 엔트리에 필요한 경우에만 복원하세요. 이후 수정된 내용을 덮어쓰지 않도록 diff를 확인하세요.
