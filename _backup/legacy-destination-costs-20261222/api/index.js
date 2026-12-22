// api/index.js
// 메인 엔트리: Express 앱 생성 + OUTBOUND SOS 라우트 등록

const express = require("express");
const cors    = require("cors");
const axios   = require("axios");

const registerOutboundSosRoutes = require("./sos/outbound");
const registerInboundSosRoutes  = require("./sos/inbound");
const registerSosNoticeRoutes   = require("./sos/notice");
const registerCostsRoutes       = require('./destination/costs');
const registerYesg2mRoutes      = require('./ExternalPackagingCosts/yesg2m');
const registerHansolRoutes      = require('./ExternalPackagingCosts/hansol');
const registerNoticeRoutes      = require('./notice/notice');
const registerSaveHistoryRoutes = require('./account/saveHistory');
const registerGetHistoryListRoutes = require('./account/getHistoryList');
const registerGetHistoryItemRoutes = require('./account/getHistoryItem');
const registerDeleteHistoryRoutes = require('./account/deleteHistory');
const registerSalesHomeRoutes = require('./home/home-sales');
const registerOpsHomeRoutes = require('./home/home-ops');
const registerHomeNoticeRoutes = require('./home/notice');
const registerTrcRoutes         = require('./trc/cal');
const registerPoeCostsRoutes    = require('./ofc/ofc-costs');
const registerMailBookingRoutes = require('./mail/booking');
const registerBookingSchedules = require("./mail/booking-schedules");
const registerMailGreenlightRoutes = require('./mail/greenlight');
const registerUsPartnerMailRoutes = require('./mail/us_partner_mail');
const registerPoaErpRoutes = require('./mail/poa_erp');
const registerSalesInfoRoutes = require('./info/sales_info');
const registerOperInfoRoutes = require('./info/oper_info');
const registerQuotationSaveLoadRoutes = require('./quotation/saveload');
const registerBookingPartnerRoutes = require("./mail/booking-partners");
const registerPartnerRegionsRoutes = require("./account/getPartnerRegions");
const registerRateSearchRoutes = require("./rate/ratesearch");
const registerDestTariffDetails = require('./destination/dest_tariff_details');

const registerDestRateRoutes = require("./destination/dest_rate");
const registerDestTableRoutes = require("./destination/dest_table");
const registerDestDocumentsRoutes = require("./destination/dest_documents");
const registerRateRequestRoutes = require('./rate/request');

const registerUserInfoRoutes = require('./info/user_info');


const app = express();

/* ─────────────────────────────────────────────────────────
   CORS 설정 강화
────────────────────────────────────────────────────────── */

const allowedOrigins = [
  "https://arrrbang.github.io",
  "http://127.0.0.1:5500",
  "http://localhost:5500"
];

/* ─────────────────────────────────────────────────────────
   CORS 설정 강화 (유연한 도메인 허용 방식)
────────────────────────────────────────────────────────── */
const corsOptions = {
  origin: function (origin, callback) {
    // origin이 없거나(서버간 통신), 허용할 도메인 주소가 조금이라도 포함되어 있으면 통과!
    if (!origin || origin.includes("github.io") || origin.includes("localhost") || origin.includes("127.0.0.1")) {
      callback(null, true);
    } else {
      callback(null, false); // 에러를 뿜어내지 않고 부드럽게 차단
    }
  },
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
  optionsSuccessStatus: 204
};

// 모든 경로에 대해 CORS 미들웨어 적용
app.use(cors(corsOptions));

// 브라우저의 Preflight(OPTIONS) 요청에 즉각 응답 설정[cite: 3]
app.options('*', cors(corsOptions));

app.use(express.json({ limit: '50mb' }));

/* ─────────────────────────────────────────────────────────
   Notion 기본 설정 (상태 확인용 헬스체크에만 사용)
────────────────────────────────────────────────────────── */

const NOTION_TOKEN = process.env.NOTION_API_KEY || process.env.NOTION_TOKEN;

function notionHeaders() {
  if (!NOTION_TOKEN) {
    throw new Error("NOTION_API_KEY (또는 NOTION_TOKEN) is missing");
  }
  return {
    Authorization: `Bearer ${NOTION_TOKEN}`,
    "Content-Type": "application/json",
    "Notion-Version": "2022-06-28"
  };
}

/* ─────────────────────────────────────────────────────────
   Health / Notion 연결 체크
────────────────────────────────────────────────────────── */

app.get(["/", "/api/health"], async (req, res) => {
  const tokenPresent = Boolean(NOTION_TOKEN);

  if (!tokenPresent) {
    // 토큰 없으면 서버는 살아있지만, Notion 연동 안 되는 상태
    return res.status(500).json({
      ok: false,
      notion: { tokenPresent: false },
      error: "NOTION_API_KEY (또는 NOTION_TOKEN)이 설정되어 있지 않습니다."
    });
  }

  try {
    // 가벼운 Notion API 호출로 실제 연결 여부 확인
    await axios.get("https://api.notion.com/v1/users/me", {
      headers: notionHeaders()
    });

    res.json({
      ok: true,
      notion: { tokenPresent: true, reachable: true },
      time: new Date().toISOString()
    });
  } catch (e) {
    res.status(500).json({
      ok: false,
      notion: { tokenPresent: true, reachable: false },
      error: "Notion API 연결에 실패했습니다.",
      details: e.response?.data || e.message || String(e)
    });
  }
});

/* ─────────────────────────────────────────────────────────
   라우트 등록
────────────────────────────────────────────────────────── */

registerOutboundSosRoutes(app);
registerInboundSosRoutes(app);
registerSosNoticeRoutes(app);
registerCostsRoutes(app);  
registerYesg2mRoutes(app);
registerHansolRoutes(app);
registerNoticeRoutes(app);
registerSaveHistoryRoutes(app);
registerGetHistoryListRoutes(app);
registerGetHistoryItemRoutes(app);
registerDeleteHistoryRoutes(app);
registerSalesHomeRoutes(app);
registerOpsHomeRoutes(app);
app.get('/api/consolemaker/orders', require('./consolemaker/orders'));
registerHomeNoticeRoutes(app);
registerTrcRoutes(app);
registerPoeCostsRoutes(app);
registerMailBookingRoutes(app);
registerBookingSchedules(app);
registerMailGreenlightRoutes(app);
registerUsPartnerMailRoutes(app);
registerPoaErpRoutes(app);
registerSalesInfoRoutes(app);
registerOperInfoRoutes(app);
registerQuotationSaveLoadRoutes(app);
registerBookingPartnerRoutes(app);
registerPartnerRegionsRoutes(app);
registerRateSearchRoutes(app);

registerDestRateRoutes(app);
registerDestTableRoutes(app);
registerDestDocumentsRoutes(app);
registerRateRequestRoutes(app);

registerUserInfoRoutes(app);
registerDestTariffDetails(app);
/* ─────────────────────────────────────────────────────────
   Export (Vercel @vercel/node)
────────────────────────────────────────────────────────── */

module.exports = app;
