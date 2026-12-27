/**
 * נועה AI / Saban Flow — קוד שרת Google Apps Script (Code.gs)
 * גיליון: 1FsLseQrKbIj_AvlE6-dW4J12Gr88P3uaoFVBjEcUjsw ("בדיקת תעודות משלוח")
 *
 * הוראות התקנה:
 * 1. היכנס ל-https://script.google.com ופתח את הפרויקט.
 * 2. הדבק את הקוד הזה בקובץ Code.gs ושמור (Ctrl+S / סמל דיסק).
 * 3. לחץ על 'Deploy' (פריסה) -> 'Manage deployments' (ניהול פריסות) -> ערוך (עפרון) -> בחר 'New version' (גרסה חדשה).
 * 4. ודא: Execute as: "Me", Who has access: "Anyone" (כל אחד, אפילו אנונימי).
 * 5. לחץ Deploy והעתק את הכתובת שמסתיימת ב-/exec.
 */

const API_VERSION = "2026-10-30-v11-logistics-command-center";
const MASTER_SHEET_ID = "1FsLseQrKbIj_AvlE6-dW4J12Gr88P3uaoFVBjEcUjsw";
const TAB_GALYA = "ארכיון_תעודות_גליה";

function getSecretToken() {
  const prop = PropertiesService.getScriptProperties().getProperty("API_TOKEN");
  return prop || "";
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkAuth(token) {
  const valid = getSecretToken();
  return token && String(token).trim() === String(valid).trim();
}

/**
 * מטפל בקריאות GET
 * ?action=ping&token=...
 * ?action=getNotes&token=...
 * ?action=getFile&id=...&token=...
 */
function doGet(e) {
  try {
    const p = e && e.parameter ? e.parameter : {};
    const action = String(p.action || "ping").trim();
    const token = String(p.token || "").trim();

    if (action === "ping") {
      return jsonResponse({
        success: true,
        version: API_VERSION,
        timestamp: new Date().toISOString()
      });
    }

    // אין לבטל אימות עבור נתוני לקוחות והזמנות.
    if (!checkAuth(token)) {
      return jsonResponse({
        success: false,
        error: "unauthorized",
        action: action
      });
    }

    switch (action) {
      case "getOrders":
        return handleGetOrders_(p);
      case "getLogisticsAuditEvidence":
        return handleGetLogisticsAuditEvidence_(p);
      case "manifest":
        return handleGetComaxManifest_(p);

      case "getCustomers":
        return handleGetCustomers_(p);

      case "getCustomer":
        return handleGetCustomer_(p);

      case "searchCustomers":
        return handleSearchCustomers_(p);

      case "getNotes":
        return handleGetNotes(p);
      case "getCustomerHistory":
        return jsonResponse(handleGetCustomerHistory_(p));

      case "getCustomerDocuments":
        return handleGetCustomerDocuments_(p);

      case "getCatalog":
        return jsonResponse(getCatalog_());

      case "getRamiInquiries":
        return handleGetRamiInquiries();

      case "getFile":
        return handleGetFile(p.id);

      case "getWorkroomInquiries":
        return handleGetWorkroomInquiries_(p);

      case "resolveNoteFiles":
        return handleResolveNoteFiles(p);

      case "getIturanPto":
        if (typeof handleGetIturanPto !== "function") {
          return jsonResponse({
            success: false,
            error: "missing_handler",
            message: "יש לוודא שפונקציית איתוראן קיימת בפרויקט"
          });
        }
        return jsonResponse(handleGetIturanPto(p));

      case "getSites":
        if (typeof handleGetSites !== "function") {
          return jsonResponse({
            success: false,
            error: "missing_handler",
            message: "יש לוודא שהקובץ SitesApi.gs קיים בפרויקט"
          });
        }
        return jsonResponse(handleGetSites(p));

      case "getSiteDetails":
        if (typeof handleGetSiteDetails !== "function") {
          return jsonResponse({
            success: false,
            error: "missing_handler",
            message: "יש לוודא שהקובץ SitesApi.gs (v2) קיים בפרויקט"
          });
        }
        return jsonResponse(handleGetSiteDetails(p));

      case "getOrderBootstrapData":
        if (typeof handleGetOrderBootstrapData_ !== "function") {
          return jsonResponse({
            success: false,
            error: "missing_handler",
            message: "יש לוודא שקובץ NewOrder.gs קיים בפרויקט Apps Script"
          });
        }
        return handleGetOrderBootstrapData_();

      case "injectNewOrder":
        if (typeof handleInjectNewOrder_ !== "function") {
          return jsonResponse({
            success: false,
            error: "missing_handler",
            message: "יש לוודא שקובץ NewOrder.gs קיים בפרויקט Apps Script"
          });
        }
        return handleInjectNewOrder_(
          p.payload ? JSON.parse(String(p.payload)) : p
        );

      default:
        return jsonResponse({
          success: false,
          error: "unknown_action",
          action: action
        });
    }
  } catch (err) {
    return jsonResponse({
      success: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}

/**
 * מטפל בשליפת הזמנות עבור הממשק
 */
function handleGetOrders_(params) {
  params = params || {};
  const ss = SpreadsheetApp.openById(params.sheetId || MASTER_SHEET_ID);
  const sheet = ss.getSheetByName("הזמנות");
  if (!sheet) return jsonResponse({ success: false, error: "לא נמצא טאב 'הזמנות'" });

  const values = sheet.getDataRange().getDisplayValues();
  const fetchedAt = new Date().toISOString();
  if (values.length <= 1) {
    return jsonResponse({ success: true, tab: "הזמנות", fetchedAt: fetchedAt, orders: [] });
  }

  const headers = values[0].map(h => String(h || "").trim());
  const headerIndex = function(names) {
    for (let i = 0; i < names.length; i++) {
      const index = headers.indexOf(names[i]);
      if (index >= 0) return index;
    }
    return -1;
  };
  const idCol = headerIndex(["מס' הזמנה", "מס׳ הזמנה", "מספר הזמנה"]);
  if (idCol < 0) return jsonResponse({ success: false, error: "לא נמצאה עמודת מס' הזמנה בטאב הזמנות" });

  const cols = {
    receivedDate: headerIndex(["תאריך קליטה"]),
    deliveryDate: headerIndex(["תאריך אספקה"]),
    deliveryTime: headerIndex(["שעה", "שעת אספקה"]),
    customerNo: headerIndex(["מס' לקוח", "מס׳ לקוח", "מספר לקוח", "customerNo"]),
    customer: headerIndex(["שם לקוח", "לקוח", "customer"]),
    phone: headerIndex(["איש קשר וטלפון", "טלפון", "phone"]),
    address: headerIndex(["כתובת אספקה", "כתובת", "address"]),
    driver: headerIndex(["נהג / משאית", "נהג", "driver"]),
    itemsText: headerIndex(["פירוט מוצרים", "פירוט מוצרים ומק״טים", "פרטי הזמנה"]),
    weightTons: headerIndex(["משקל (טון)", "משקל"]),
    bales60002: headerIndex(["פקדון בלות (60002)", "בלות פקדון (60002)"]),
    pallets60060: headerIndex(["פקדון משטחים (60060/60006)", "פקדון משטחים (60060)", "משטחי סבן (60060)"]),
    noteId: headerIndex(["מס' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח"]),
    status: headerIndex(["סטטוס סידור", "סטטוס"]),
    waze: headerIndex(["קישור Waze", "Waze", "waze"]),
    notes: headerIndex(["הערות", "notes"])
  };

  const orders = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const id = String(row[idCol] || "").trim();
    if (!id || /^row-/i.test(id)) continue;

    const order = {};
    headers.forEach((header, i) => {
      if (header) order[header] = row[i];
    });
    order.id = id;
    Object.keys(cols).forEach(function(key) {
      const index = cols[key];
      if (index >= 0) order[key] = row[index];
    });
    orders.push(order);
  }

  return jsonResponse({
    success: true,
    tab: "הזמנות",
    fetchedAt: fetchedAt,
    orders: orders
  });
}
/**
 * מניפסט קומקס להזמנה: נתוני מקור מתוך טאב "הזמנות".
 * מחזיר רק שורות עם מק"ט וכמות מפורשים; אינו ממציא משקל.
 */
function handleGetComaxManifest_(params) {
  const orderId = String(params.order || params.orderId || "").trim();
  if (!orderId) return jsonResponse({ success: false, error: "חסר מספר הזמנת קומקס" });
  const sheet = SpreadsheetApp.openById(MASTER_SHEET_ID).getSheetByName("הזמנות");
  if (!sheet) return jsonResponse({ success: false, error: "לא נמצא טאב 'הזמנות'" });
  const values = sheet.getDataRange().getDisplayValues();
  if (values.length < 2) return jsonResponse({ success: true, orderId: orderId, source: "הזמנות", items: [] });
  const headers = values[0].map(h => String(h || "").trim());
  const idx = names => headerIndex_(headers, names);
  const idCol = idx(["מס' הזמנה", "מס׳ הזמנה", "מספר הזמנה", "orderId", "id"]);
  if (idCol < 0) return jsonResponse({ success: false, error: "לא נמצאה עמודת מספר הזמנה" });
  const matches = values.slice(1).filter(row => String(row[idCol] || "").trim() === orderId);
  if (matches.length !== 1) return jsonResponse({ success: false, error: matches.length ? "מספר הזמנה כפול בגיליון" : "הזמנת קומקס לא נמצאה בטאב הזמנות" });
  const row = matches[0];
  const itemsCol = idx(["פריטים", "items", "פירוט מוצרים", "פירוט מוצרים ומק״טים", "פרטי הזמנה"]);
  const itemsTextCol = idx(["פירוט מוצרים", "פירוט מוצרים ומק״טים", "פרטי הזמנה", "itemsText"]);
  let raw = itemsCol >= 0 ? row[itemsCol] : "";
  let items = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) items = parsed.map(item => ({
        sku: String(item.sku || item["מק״ט"] || item["מק''ט"] || "").trim(),
        name: String(item.name || item["שם מוצר"] || item["מוצר"] || ""),
        qty: Number(item.qty != null ? item.qty : item.quantity != null ? item.quantity : item["כמות"]),
        unit: String(item.unit || item["יחידה"] || "יח׳"),
        unitWeightKg: Number(item.unitWeightKg || item.weightKg || 0)
      })).filter(item => item.sku && Number.isFinite(item.qty));
    } catch (err) {}
  }
  const textValue = itemsTextCol >= 0 ? String(row[itemsTextCol] || "") : String(raw || "");
  if (!items.length && textValue) {
    textValue.split(/\r?\n/).forEach(line => {
      const m = line.match(/^\s*(?:\d+\s+)?(\d{4,10})\s+(.+?)\s+(שק|בלה|משטח|יח['׳]|דלי|לוח|מטר)\s+(-?\d+(?:[.,]\d+)?)\s*$/);
      if (m) items.push({ sku: m[1], name: m[2].trim(), unit: m[3], qty: Number(m[4].replace(",", ".")), unitWeightKg: 0 });
    });
  }
  const customerNoCol = idx(["מס' לקוח", "מס׳ לקוח", "מספר לקוח", "customerNo"]);
  const customerCol = idx(["שם לקוח", "לקוח", "customer", "customerName"]);
  const addressCol = idx(["כתובת אספקה", "כתובת", "address", "deliveryAddress"]);
  const dateCol = idx(["תאריך אספקה", "תאריך", "date", "deliveryDate"]);
  return jsonResponse({
    success: true,
    orderId: orderId,
    source: "הזמנות",
    customerNo: customerNoCol >= 0 ? String(row[customerNoCol] || "").trim() : "",
    customer: customerCol >= 0 ? String(row[customerCol] || "").trim() : "",
    address: addressCol >= 0 ? String(row[addressCol] || "").trim() : "",
    date: dateCol >= 0 ? String(row[dateCol] || "").trim() : "",
    items: items
  });
}

function handleUpdateOrderStatus_(body) {
  const orderId = String(body.orderId || body.id || "").trim();
  const status = String(body.status || "").trim();
  const allowedStatuses = ["פתוחה", "בהעמסה", "בדרך", "סופק"];
  if (!orderId || /^row-/i.test(orderId)) return jsonResponse({ success: false, error: "invalid_order_id" });
  if (!allowedStatuses.includes(status)) return jsonResponse({ success: false, error: "invalid_order_status" });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return jsonResponse({ success: false, error: "orders_sheet_busy" });
  try {
    const sheet = SpreadsheetApp.openById(MASTER_SHEET_ID).getSheetByName("הזמנות");
    if (!sheet) return jsonResponse({ success: false, error: "לא נמצא טאב 'הזמנות'" });
    const values = sheet.getDataRange().getDisplayValues();
    const headers = values[0].map(h => String(h || "").trim());
    const idCol = headers.indexOf("מס' הזמנה");
    const statusCol = headers.indexOf("סטטוס סידור");
    if (idCol < 0 || statusCol < 0) return jsonResponse({ success: false, error: "required_order_columns_not_found" });
    const matches = [];
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][idCol] || "").trim() === orderId) matches.push(r + 1);
    }
    if (matches.length === 0) return jsonResponse({ success: false, error: "order_not_found", orderId: orderId });
    if (matches.length !== 1) return jsonResponse({ success: false, error: "duplicate_order_id", orderId: orderId });
    const rowNumber = matches[0];
    const cell = sheet.getRange(rowNumber, statusCol + 1);
    cell.setValue(status);
    SpreadsheetApp.flush();
    const savedStatus = String(cell.getDisplayValue() || "").trim();
    if (savedStatus !== status) return jsonResponse({ success: false, error: "write_verification_failed", orderId: orderId, status: savedStatus });
    return jsonResponse({ success: true, orderId: orderId, status: savedStatus, row: rowNumber, updatedAt: new Date().toISOString() });
  } finally {
    lock.releaseLock();
  }
}

/**
 * מטפל בקריאות POST
 * { action: "saveSignedNote", token, noteId, customer, signedBy, statusNote, signedScanDataUrl }
 * { action: "submitApproval", token, noteId, approver, note }
 */
function doPost(e) {
  try {
    let body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    const token = body.token || "";
    if (!checkAuth(token)) {
      return jsonResponse({ success: false, error: "unauthorized" });
    }

    const action = body.action || "";

    if (action === "ping") {
      return jsonResponse({ success: true, version: API_VERSION });
    }

    if (action === "updateOrderStatus") {
      return handleUpdateOrderStatus_(body);
    }

    if (action === "saveLogisticsAuditEvidence") {
      return handleSaveLogisticsAuditEvidence_(body);
    }

    if (action === "submitApproval") {
      return handleSubmitApproval(body);
    }

    if (action === "submitRamiReply") {
      return handleSubmitRamiReply(body);
    }

    if (action === "saveInquiryAnnotations") {
      return handleSaveInquiryAnnotations(body);
    }

    if (action === "saveSignedNote") {
      return handleSaveSignedNote(body);
    }

    if (action === "archiveCustomerDocument") {
      return handleArchiveCustomerDocument_(body);
    }

    if (action === "getWorkroomInquiry") {
      return handleGetWorkroomInquiry_(body);
    }

    if (action === "openOrCreateWorkroomTask") {
      return handleOpenOrCreateWorkroomTask_(body);
    }

    if (action === "ramiReply") {
      return handleWorkroomRamiReply_(body);
    }

    if (action === "harelReply") {
      return handleWorkroomHarelReply_(body);
    }

    if (action === "harelDecide") {
      return handleWorkroomHarelDecision_(body);
    }

    if (action === "harelUploadAssign") {
      return handleWorkroomHarelAssign_(body);
    }

    if (action === "getOrderBootstrapData") {
      if (typeof handleGetOrderBootstrapData_ !== "function") {
        return jsonResponse({ success: false, error: "missing_handler", message: "NewOrder.gs חסר" });
      }
      return handleGetOrderBootstrapData_();
    }

    if (action === "injectNewOrder") {
      if (typeof handleInjectNewOrder_ !== "function") {
        return jsonResponse({ success: false, error: "missing_handler", message: "NewOrder.gs חסר" });
      }
      return handleInjectNewOrder_(body);
    }

    if (action === "updateOrderCustomerNumber") {
      if (typeof handleUpdateOrderCustomerNumber_ !== "function") {
        return jsonResponse({ success: false, error: "missing_handler", message: "NewOrder.gs חסר" });
      }
      return handleUpdateOrderCustomerNumber_(body);
    }

    return jsonResponse({ success: false, error: "unknown action: " + action });
  } catch (err) {
    return jsonResponse({ success: false, error: String(err && err.message ? err.message : err) });
  }
}

function handleGetNotes(params) {
  const notesCacheKey = "notes:v1:" + String(params.sheetId || MASTER_SHEET_ID);
  const cachedNotes = workroomCacheRead_(notesCacheKey);
  if (cachedNotes) return jsonResponse({ success: true, notes: cachedNotes, cachedForSeconds: WORKROOM_CACHE_TTL_SECONDS });
  const ss = SpreadsheetApp.openById(params.sheetId || MASTER_SHEET_ID);
  const sheet = ss.getSheetByName(TAB_GALYA);
  if (!sheet) {
    return jsonResponse({ success: false, error: "Sheet tab not found: " + TAB_GALYA });
  }

  const dataRange = sheet.getDataRange();
  const values = dataRange.getValues();
  if (values.length <= 1) {
    return jsonResponse({ success: true, notes: [] });
  }
  // Read-only metadata: preserve formulas and rich-text hyperlinks without editing the sheet.
  const formulas = dataRange.getFormulas();
  const richTextValues = dataRange.getRichTextValues();

  const headers = values[0].map(h => String(h || "").trim());
  const col = (name) => headers.indexOf(name);

  const idxDateRec = col("תאריך קליטה");
  const idxDateDoc = headerIndex_(headers, ["תאריך תעודה", "תאריך אספקה", "תאריך", "date", "deliveryDate"]);
  const idxTimeDoc = headerIndex_(headers, ["שעת תעודה", "שעת אספקה", "שעה", "time"]);
  const idxDocNum = headerIndex_(headers, ["מס' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח", "מספר ת.מ", "מספר תעודה", "מס׳ תעודה", "docNumber", "noteId", "id"]);
  const idxOrderNum = headerIndex_(headers, ["מס' הזמנה", "מס׳ הזמנה", "מספר הזמנה", "בגין הזמנה", "comaxOrder", "orderId"]);
  const idxCustNum = headerIndex_(headers, ["מס' לקוח", "מס׳ לקוח", "מספר לקוח", "customerNo"]);
  const idxCustName = headerIndex_(headers, ["שם לקוח", "לקוח", "customer", "customerName"]);
  const idxAddress = headerIndex_(headers, ["כתובת אספקה", "כתובת יעד", "כתובת אתר", "כתובת", "address", "siteAddress"]);
  const idxDriver = headerIndex_(headers, ["נהג", "נהג משוייך", "נהג ורכב", "driver"]);
  const idxTruck = headerIndex_(headers, ["רישוי / משאית", "מספר רכב", "משאית", "רכב", "truck"]);
  const idxLink = headerIndex_(headers, ["כתובת הקובץ (URL)", "driveFileId", "scanFileId", "fileId", "מזהה קובץ Drive", "driveUrl", "driveLink", "fileUrl", "קישור לתעודה", "קישור סריקה", "קישור לקובץ סריקה", "קישור קובץ Drive", "קישור דרייב", "קישור לקובץ"]);
  const idxItems = headerIndex_(headers, ["פריטים", "פירוט מוצרים ומק״טים", "סחורה מפורטת", "items"]);
  const idxDeposits = headerIndex_(headers, ["פיקדונות", "פקדונות", "בלות פקדון (60002)", "משטחי סבן (60060)", "deposits"]);
  const idxCrane = headerIndex_(headers, ["זמני מנוף / המתנה", "זמני מנוף/פריקה", "זמן פריקה/מנוף", "craneNotes"]);
  const idxSourceFile = col("קובץ מקור");
  const idxExtractStatus = headerIndex_(headers, ["סטטוס חילוץ", "extractStatus"]);
  const idxUniqueKey = headerIndex_(headers, ["מפתח ייחודי", "key", "uniqueKey"]);
  const idxApprovalStatus = headerIndex_(headers, ["סטטוס אישור", "סטטוס", "approvalStatus"]);
  const idxSignedLink = headerIndex_(headers, ["קישור חתום", "קישור PDF חתום", "קישור סריקה חתומה", "signedUrl", "signedLink"]);
  const idxRami = headerIndex_(headers, ["אישור ראמי", "חתימת ראמי", "ramiApprovedAt"]);
  const idxHarel = headerIndex_(headers, ["אישור הראל", "חתימת הראל", "harelApprovedAt"]);

  const notes = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const docNum = String(row[idxDocNum] || "").trim();
    if (!docNum || /^(ללא[-_ ]?מספר|לא[-_ ]?מספר|test|ddw)/i.test(docNum)) continue;

    const headerLinkValue = [
      ["כתובת הקובץ (URL)", "driveFileId", "scanFileId", "fileId", "מזהה קובץ Drive", "driveUrl", "driveLink", "fileUrl"],
      ["קישור לתעודה", "קישור סריקה", "קישור לקובץ סריקה", "קישור קובץ Drive", "קישור דרייב", "קישור לקובץ"]
    ].map(names => {
      const i = headerIndex_(headers, names);
      return i >= 0 ? driveLinkFromCell_(row[i], formulas[r][i], richTextValues[r][i]) : "";
    }).find(Boolean) || "";
    const columnLLink = row.length > 11
      ? driveLinkFromCell_(row[11], formulas[r][11], richTextValues[r][11])
      : "";
    const columnKLink = row.length > 10
      ? driveLinkFromCell_(row[10], formulas[r][10], richTextValues[r][10])
      : "";
    const columnTLink = row.length > 19
      ? driveLinkFromCell_(row[19], formulas[r][19], richTextValues[r][19])
      : "";
    const signedLinkRaw = idxSignedLink >= 0
      ? driveLinkFromCell_(row[idxSignedLink], formulas[r][idxSignedLink], richTextValues[r][idxSignedLink])
      : "";
    const link = headerLinkValue || columnLLink || columnKLink || columnTLink;
    const signedLink = signedLinkRaw;
    const sourceLink = link || signedLink;
    const fileId = extractDriveFileId_(sourceLink);

    notes.push({
      id: docNum,
      key: idxUniqueKey >= 0 ? String(row[idxUniqueKey] || docNum) : docNum,
      date: idxDateDoc >= 0 ? String(row[idxDateDoc] || "") : "",
      time: idxTimeDoc >= 0 ? String(row[idxTimeDoc] || "") : "",
      docNumber: docNum,
      comaxOrder: idxOrderNum >= 0 ? String(row[idxOrderNum] || docNum) : docNum,
      customerNo: idxCustNum >= 0 ? String(row[idxCustNum] || "") : "",
      customer: idxCustName >= 0 ? String(row[idxCustName] || "") : "",
      address: idxAddress >= 0 ? String(row[idxAddress] || "") : "",
      driver: idxDriver >= 0 ? String(row[idxDriver] || "") : "",
      truck: idxTruck >= 0 ? String(row[idxTruck] || "") : "",
      fileId: fileId,
      driveUrl: link || signedLink,
      items: [],
      depositsText: idxDeposits >= 0 ? String(row[idxDeposits] || "") : "",
      craneNotes: idxCrane >= 0 ? String(row[idxCrane] || "") : "",
      extractStatus: idxExtractStatus >= 0 ? String(row[idxExtractStatus] || "") : "",
      approvalStatus: idxApprovalStatus >= 0 ? String(row[idxApprovalStatus] || "") : "",
      signedUrl: signedLink,
      ramiApprovedAt: idxRami >= 0 ? String(row[idxRami] || "") : "",
      harelApprovedAt: idxHarel >= 0 ? String(row[idxHarel] || "") : "",
      _score: [link, signedLink, row[idxCustName], row[idxCustNum], row[idxDateDoc], row[idxItems]].filter(v => v != null && String(v).trim()).length,
    });
  }

  // Deduplicate display records by stable certificate number; prefer the most complete row.
  const unique = {};
  notes.forEach(note => {
    const key = workroomKey_(note.docNumber);
    if (!key) return;
    if (!unique[key] || Number(note._score || 0) > Number(unique[key]._score || 0)) unique[key] = note;
  });
  const dedupedNotes = Object.keys(unique).map(key => {
    const note = unique[key];
    delete note._score;
    return note;
  });
  workroomCacheWrite_(notesCacheKey, dedupedNotes);
  return jsonResponse({ success: true, notes: dedupedNotes, cachedForSeconds: WORKROOM_CACHE_TTL_SECONDS });
}

function handleGetOrders(params) {
  const ss = SpreadsheetApp.openById(params.sheetId || MASTER_SHEET_ID);
  const sheet = ss.getSheetByName("הזמנות"); 
  if (!sheet) {
    return jsonResponse({ success: false, error: "לא נמצא טאב 'הזמנות'" });
  }

  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) {
    return jsonResponse({ success: true, orders: [] });
  }

  const headers = values[0].map(h => String(h || "").trim());
  
  const orders = values.slice(1).map((row, idx) => {
    const order = {};
    headers.forEach((h, i) => {
      order[h] = row[i];
    });
    return order;
  });

  return jsonResponse({ success: true, orders: orders });
}

function handleGetFile(fileId) {
  if (!fileId) {
    return jsonResponse({ success: false, error: "Missing file id" });
  }
  const file = DriveApp.getFileById(fileId);
  const blob = file.getBlob();
  return jsonResponse({
    success: true,
    mimeType: blob.getContentType(),
    base64: Utilities.base64Encode(blob.getBytes()),
    name: file.getName(),
  });
}

/**
 * טיוטת בקרת לוגיסטיקה משותפת. כל שמירה היא גרסה חדשה; השליפה מחזירה את
 * הגרסה האחרונה לכל ממצא. הראיות הן דיווחים/אסמכתאות שסופקו, לא אימות אוטומטי.
 */
function logisticsAuditEvidenceSheet_() {
  const ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
  let sheet = ss.getSheetByName("בקרת_לוגיסטיקה_טיוטה");
  if (!sheet) sheet = ss.insertSheet("בקרת_לוגיסטיקה_טיוטה");
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["נשמר בתאריך", "מספר תעודה", "מזהה בדיקה", "אסמכתא / תוצאת בדיקה", "סטטוס החלטת ראמי", "הסבר ראמי", "מזהה סבב"]);
    sheet.setFrozenRows(1);
  } else if (String(sheet.getRange(1, 7).getDisplayValue() || "").trim() !== "מזהה סבב") {
    sheet.getRange(1, 7).setValue("מזהה סבב");
  }
  return sheet;
}

function readLatestLogisticsAuditState_(noteId) {
  const sheet = logisticsAuditEvidenceSheet_();
  const values = sheet.getDataRange().getDisplayValues();
  const evidence = {};
  const decisions = {};
  let latestBatch = "";
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][1] || "").trim() === String(noteId)) latestBatch = String(values[r][6] || "");
  }
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][1] || "").trim() !== String(noteId)) continue;
    if (latestBatch && String(values[r][6] || "") !== latestBatch) continue;
    const findingId = String(values[r][2] || "").trim();
    if (!findingId) continue;
    evidence[findingId] = String(values[r][3] || "");
    decisions[findingId] = {
      status: String(values[r][4] || "pending"),
      note: String(values[r][5] || "")
    };
  }
  return { evidence: evidence, decisions: decisions };
}

function handleGetLogisticsAuditEvidence_(params) {
  const noteId = String(params.noteId || params.id || "").trim();
  if (!noteId) return jsonResponse({ success: false, error: "חסר מספר תעודה" });
  const state = readLatestLogisticsAuditState_(noteId);
  return jsonResponse({ success: true, noteId: noteId, evidence: state.evidence, decisions: state.decisions });
}

function handleSaveLogisticsAuditEvidence_(body) {
  const noteId = String(body.noteId || "").trim();
  const evidence = body.evidence && typeof body.evidence === "object" && !Array.isArray(body.evidence) ? body.evidence : null;
  const decisions = body.decisions && typeof body.decisions === "object" && !Array.isArray(body.decisions) ? body.decisions : null;
  if (!noteId || !evidence || !decisions || !Object.keys(evidence).length) {
    return jsonResponse({ success: false, error: "חסרים מספר תעודה, אסמכתאות או החלטות ראמי" });
  }
  const evidenceKeys = Object.keys(evidence).sort();
  const decisionKeys = Object.keys(decisions).sort();
  if (evidenceKeys.length !== decisionKeys.length || evidenceKeys.some((key, i) => key !== decisionKeys[i])) {
    return jsonResponse({ success: false, error: "מספר האסמכתאות אינו תואם למספר החלטות ראמי" });
  }
  const sourceSheet = SpreadsheetApp.openById(MASTER_SHEET_ID).getSheetByName(TAB_GALYA);
  if (!sourceSheet) return jsonResponse({ success: false, error: "לא נמצא גיליון ארכיון התעודות" });
  const sourceHeaders = sourceSheet.getRange(1, 1, 1, Math.max(1, sourceSheet.getLastColumn())).getValues()[0].map(h => String(h || "").trim());
  const docIdx = headerIndex_(sourceHeaders, ["מס' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח", "מספר ת.מ", "מספר תעודה", "מס׳ תעודה", "docNumber", "noteId", "id"]);
  if (docIdx < 0) return jsonResponse({ success: false, error: "לא נמצאה עמודת מספר תעודה בארכיון" });
  workroomUniqueRowOrError_(sourceSheet, noteId, sourceHeaders, docIdx);

  const rows = [];
  const batchId = Utilities.getUuid();
  for (let i = 0; i < evidenceKeys.length; i++) {
    const findingId = evidenceKeys[i];
    const value = String(evidence[findingId] || "").trim().slice(0, 2000);
    const decision = decisions[findingId] && typeof decisions[findingId] === "object" ? decisions[findingId] : {};
    const status = String(decision.status || "pending");
    const decisionNote = String(decision.note || "").trim().slice(0, 1000);
    if (!findingId || value.length < 12 || /\[[^\]]+\]|_{3,}|להשלים|בחר מקור|יש למלא|הקלד כאן/i.test(value)) {
      return jsonResponse({ success: false, error: "שמירת הבקרה נחסמה: אסמכתה חסרה או תבנית לא הושלמה", findingId: findingId });
    }
    if (status !== "resolved" && status !== "accepted_exception") {
      return jsonResponse({ success: false, error: "שמירת הבקרה נחסמה: כל ממצא מחייב החלטת ראמי", findingId: findingId });
    }
    if (status === "accepted_exception" && decisionNote.length < 3) {
      return jsonResponse({ success: false, error: "אישור חריגה מחייב הסבר ראמי", findingId: findingId });
    }
    rows.push([new Date().toISOString(), noteId, findingId, value, status, decisionNote, batchId]);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = logisticsAuditEvidenceSheet_();
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 7).setValues(rows);
    SpreadsheetApp.flush();
    const saved = readLatestLogisticsAuditState_(noteId);
    if (Object.keys(saved.evidence).length !== evidenceKeys.length ||
        evidenceKeys.some(key => saved.evidence[key] !== String(evidence[key] || "").trim() ||
          saved.decisions[key].status !== String(decisions[key].status || "") ||
          saved.decisions[key].note !== String(decisions[key].note || "").trim())) {
      return jsonResponse({ success: false, error: "שמירת הבקרה נשלחה אך אימות הקריאה החוזרת נכשל" });
    }
    return jsonResponse({ success: true, noteId: noteId, savedAt: new Date().toISOString(), count: rows.length });
  } finally {
    lock.releaseLock();
  }
}

function approvalEvidenceFromSavedState_(state) {
  const output = {};
  Object.keys(state.evidence || {}).sort().forEach(findingId => {
    const decision = state.decisions[findingId] || {};
    const label = decision.status === "resolved" ? "תוקן ואומת" :
      decision.status === "accepted_exception" ? "מאשר חריגה" : "ללא החלטה";
    output[findingId] = [
      String(state.evidence[findingId] || "").trim(),
      "החלטת ראמי: " + label,
      String(decision.note || "").trim() ? "הסבר ראמי: " + String(decision.note).trim() : ""
    ].filter(Boolean).join("\n");
  });
  return output;
}

function handleSubmitApproval(body) {
  const noteId = String(body.noteId || "").trim();
  const approver = String(body.approver || "");
  const note = String(body.note || "").trim();
  if (!noteId) return jsonResponse({ success: false, error: "Missing noteId" });
  if (approver !== "rami" && approver !== "harel") return jsonResponse({ success: false, error: "approver לא תקין" });
  const auditEvidence = body.auditEvidence && typeof body.auditEvidence === "object" && !Array.isArray(body.auditEvidence)
    ? body.auditEvidence
    : null;
  if (!auditEvidence || Object.keys(auditEvidence).length === 0 ||
      Object.values(auditEvidence).some(value => {
        const text = String(value || "").trim();
        const hasRamiDecision = /החלטת ראמי:\s*(תוקן ואומת|מאשר חריגה)/.test(text);
        const acceptedExceptionHasReason = !/החלטת ראמי:\s*מאשר חריגה/.test(text) ||
          /הסבר ראמי:\s*\S{3,}/.test(text);
        return text.length < 12 ||
          /\[[^\]]+\]|_{3,}|להשלים|בחר מקור|יש למלא|הקלד כאן/i.test(text) ||
          !hasRamiDecision || !acceptedExceptionHasReason;
      })) {
    return jsonResponse({
      success: false,
      error: "האישור נחסם: לכל ממצא נדרשות אסמכתה והחלטת ראמי מפורשת. אישור חריגה מחייב הסבר."
    });
  }

  const savedState = readLatestLogisticsAuditState_(noteId);
  const savedApprovalEvidence = approvalEvidenceFromSavedState_(savedState);
  const submittedKeys = Object.keys(auditEvidence).sort();
  const savedKeys = Object.keys(savedApprovalEvidence).sort();
  if (submittedKeys.length !== savedKeys.length ||
      submittedKeys.some((key, index) => key !== savedKeys[index] ||
        String(auditEvidence[key] || "").trim() !== String(savedApprovalEvidence[key] || "").trim())) {
    return jsonResponse({ success: false, error: "האישור נחסם: יש לשמור את כל האסמכתאות והחלטות ראמי בשרת לפני האישור" });
  }

  const ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
  const sheet = ss.getSheetByName(TAB_GALYA);
  if (!sheet) return jsonResponse({ success: false, error: "Sheet tab not found: " + TAB_GALYA });
  const headers = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0].map(h => String(h || "").trim());
  const docIdx = headerIndex_(headers, ["מס' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח", "מספר ת.מ", "מספר תעודה", "מס׳ תעודה", "docNumber", "noteId", "id"]);
  if (docIdx < 0) return jsonResponse({ success: false, error: "לא נמצאה עמודת מספר תעודה" });
  const rowNum = workroomUniqueRowOrError_(sheet, noteId, headers, docIdx);
  const statusIdx = ensureHeader_(sheet, headers, ["סטטוס אישור"], "סטטוס אישור");
  const ramiIdx = ensureHeader_(sheet, headers, ["אישור ראמי"], "אישור ראמי");
  const harelIdx = ensureHeader_(sheet, headers, ["אישור הראל"], "אישור הראל");
  const noteIdx = ensureHeader_(sheet, headers, ["הערת אישור"], "הערת אישור");
  if (approver === "harel") {
    const ramiValue = String(sheet.getRange(rowNum, ramiIdx + 1).getValue() || "").trim();
    if (!ramiValue) return jsonResponse({ success: false, error: "אישור מנכ״ל חסום: חסר אישור ראמי רשמי בגיליון" });
  }
  const nowStr = Utilities.formatDate(new Date(), "Asia/Jerusalem", "dd/MM/yyyy HH:mm");
  recordLogisticsAuditEvidence_(ss, noteId, approver, auditEvidence, nowStr);

  if (approver === "rami") {
    sheet.getRange(rowNum, ramiIdx + 1).setValue(nowStr);
    sheet.getRange(rowNum, statusIdx + 1).setValue("ממתין לאישור מנכ״ל");
  } else {
    sheet.getRange(rowNum, harelIdx + 1).setValue(nowStr);
    sheet.getRange(rowNum, statusIdx + 1).setValue("מאושר לחיוב");
  }
  if (note) {
    const prev = String(sheet.getRange(rowNum, noteIdx + 1).getValue() || "").trim();
    sheet.getRange(rowNum, noteIdx + 1).setValue((prev ? prev + " | " : "") + approver + ": " + note);
  }
  SpreadsheetApp.flush();
  invalidateWorkroomSheetCache_();
  return jsonResponse({ success: true, noteId: noteId, approver: approver });
}


/**
 * Append immutable evidence references for every audit finding before an approval is written.
 * The application server independently recomputes the expected finding IDs from the live note.
 */
function recordLogisticsAuditEvidence_(ss, noteId, approver, auditEvidence, timestamp) {
  const name = "בקרת_לוגיסטיקה";
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["תאריך", "מספר תעודה", "מאשר", "מזהה בדיקה", "אסמכתא / תוצאת בדיקה"]);
    sheet.setFrozenRows(1);
  }
  const rows = Object.entries(auditEvidence).map(([findingId, evidence]) => {
    const safeEvidence = String(evidence || "").trim().slice(0, 2000);
    return [timestamp, noteId, approver, String(findingId).slice(0, 200), safeEvidence];
  });
  if (!rows.length) throw new Error("לא התקבלו אסמכתאות לוגיסטיות");
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  SpreadsheetApp.flush();
}

function handleSaveSignedNote(body) {
  const noteId = String(body.noteId || "").trim();
  const customer = String(body.customer || "").trim();
  const signedScanDataUrl = String(body.signedScanDataUrl || "");
  const statusNote = String(body.statusNote || "נבדק ונחתם בקנבס").trim();

  if (!noteId || !signedScanDataUrl) return jsonResponse({ success: false, error: "Missing noteId or image dataUrl" });
  if (signedScanDataUrl.indexOf("data:image/") !== 0 || signedScanDataUrl.indexOf(";base64,") < 0 || signedScanDataUrl.length > 25000000) {
    return jsonResponse({ success: false, error: "תמונת חתימה לא תקינה או גדולה מדי" });
  }

  // Resolve the unique destination row before creating a Drive file, so duplicate keys
  // cannot cause orphaned files or writes to an arbitrary first match.
  const ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
  const sheet = ss.getSheetByName(TAB_GALYA);
  if (!sheet) return jsonResponse({ success: false, error: "Sheet tab not found: " + TAB_GALYA });
  const headers = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0].map(h => String(h || "").trim());
  const docIdx = headerIndex_(headers, ["מס' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח", "מספר ת.מ", "מספר תעודה", "מס׳ תעודה", "docNumber", "noteId", "id"]);
  if (docIdx < 0) return jsonResponse({ success: false, error: "לא נמצאה עמודת מספר תעודה" });
  const rowNum = workroomUniqueRowOrError_(sheet, noteId, headers, docIdx);

  const base64Data = signedScanDataUrl.substring(signedScanDataUrl.indexOf(";base64,") + 8);
  const bytes = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(bytes, "image/png", "תעודה_" + noteId + "_חתומה.png");
  let targetFolder = DriveApp.getRootFolder();
  const rootFolders = DriveApp.getFoldersByName("תיקיות לקוחות");
  if (rootFolders.hasNext()) {
    const parentFolder = rootFolders.next();
    if (customer) {
      const custFolders = parentFolder.getFoldersByName(customer);
      targetFolder = custFolders.hasNext() ? custFolders.next() : parentFolder;
    } else {
      targetFolder = parentFolder;
    }
  }
  const savedFile = targetFolder.createFile(blob);
  const fileUrl = savedFile.getUrl();
  const idxSignedLink = ensureHeader_(sheet, headers, ["קישור חתום", "signedUrl", "signedLink"], "קישור חתום");
  const idxApprovalStatus = ensureHeader_(sheet, headers, ["סטטוס אישור"], "סטטוס אישור");
  const idxRami = ensureHeader_(sheet, headers, ["אישור ראמי"], "אישור ראמי");
  const idxNote = ensureHeader_(sheet, headers, ["הערת אישור"], "הערת אישור");
  const nowStr = Utilities.formatDate(new Date(), "Asia/Jerusalem", "dd/MM/yyyy HH:mm");
  sheet.getRange(rowNum, idxSignedLink + 1).setValue(fileUrl);
  sheet.getRange(rowNum, idxRami + 1).setValue(nowStr);
  sheet.getRange(rowNum, idxApprovalStatus + 1).setValue("ממתין לאישור מנכ״ל");
  sheet.getRange(rowNum, idxNote + 1).setValue(statusNote);
  SpreadsheetApp.flush();
  invalidateWorkroomSheetCache_();

  return jsonResponse({ success: true, driveUrl: fileUrl, folder: targetFolder.getName() });
}

/* ------------------------------------------------------------------ */
/* בירור ראמי: שליפה, שמירת מענה ושכבת סימון                             */
/* ------------------------------------------------------------------ */

function getInquirySheet_() {
  const ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
  const candidates = ["בירור_ראמי", "בירור ראמי", "בירור_ראמי ", TAB_GALYA];
  for (const name of candidates) {
    const sheet = ss.getSheetByName(name);
    if (sheet) return sheet;
  }
  throw new Error("לא נמצא גיליון בירור ראמי או ארכיון תעודות");
}

/**
 * Read-only pre-cleanup audit. Run manually from the Apps Script editor.
 * Does not delete rows, edit cells, or alter triggers.
 */
function auditInquirySheet() {
  const sheet = getInquirySheet_();
  const range = sheet.getDataRange();
  const values = range.getValues();
  const formulas = range.getFormulas();
  const rich = range.getRichTextValues();
  const headers = values.length ? values[0].map(h => String(h || "").trim()) : [];
  const docIdx = headerIndex_(headers, ["מס' תעודת משלוח", "מס׳ תעודה", "מספר תעודה", "מספר ת.מ", "docNumber", "noteId", "id"]);
  if (docIdx < 0) throw new Error("לא נמצאה עמודת מפתח ייחודי; לא בוצע שינוי.");
  const counts = {};
  let blankKeyRows = 0;
  let garbageRows = 0;
  let validRows = 0;
  let rowsWithDriveLink = 0;
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const key = String(row[docIdx] || "").trim();
    if (!key) {
      blankKeyRows++;
      continue;
    }
    if (/^(ללא[-_ ]?מספר|לא[-_ ]?מספר|test|ddw)/i.test(key)) {
      garbageRows++;
      continue;
    }
    validRows++;
    const normalized = workroomKey_(key);
    counts[normalized] = (counts[normalized] || 0) + 1;
    const linkFound = [
      ["כתובת הקובץ (URL)", "driveFileId", "scanFileId", "fileId", "מזהה קובץ Drive", "driveUrl", "driveLink", "fileUrl"],
      ["קישור חתום", "קישור לתעודה", "קישור סריקה", "קישור לקובץ סריקה", "קישור קובץ Drive", "קישור דרייב", "קישור לקובץ"]
    ].some(names => {
      const i = headerIndex_(headers, names);
      return i >= 0 && !!driveLinkFromCell_(row[i], formulas[r][i], rich[r][i]);
    }) || [11, 10, 19].some(i => row.length > i && !!driveLinkFromCell_(row[i], formulas[r][i], rich[r][i]));
    if (linkFound) rowsWithDriveLink++;
  }
  const duplicateKeys = Object.keys(counts).filter(key => counts[key] > 1);
  const duplicateRows = duplicateKeys.reduce((sum, key) => sum + counts[key] - 1, 0);
  const report = {
    sheetName: sheet.getName(),
    lastRow: sheet.getLastRow(),
    dataRows: Math.max(0, values.length - 1),
    blankKeyRows: blankKeyRows,
    obviousGarbageRows: garbageRows,
    validRowsIncludingDuplicates: validRows,
    uniqueCertificateKeys: Object.keys(counts).length,
    duplicateGroups: duplicateKeys.length,
    duplicateExtraRows: duplicateRows,
    rowsWithDriveLink: rowsWithDriveLink,
    duplicateExamples: duplicateKeys.slice(0, 20).map(key => ({ key: key, rows: counts[key] })),
    readOnly: true
  };
  Logger.log(JSON.stringify(report, null, 2));
  return report;
}

/**
 * Resolve a Drive link from a cell's raw value, HYPERLINK formula, or rich-text link.
 * This function only reads the sheet; it never writes or alters cell content.
 */
function driveLinkFromCell_(value, formula, richText) {
  const formulaMatch = String(formula == null ? "" : formula).match(/HYPERLINK\s*\(\s*"([^"]+)"/i);
  const candidates = [
    richText && typeof richText.getLinkUrl === "function" ? richText.getLinkUrl() : "",
    String(value == null ? "" : value).trim(),
    formulaMatch ? formulaMatch[1] : "",
  ];
  for (const candidate of candidates) {
    const textValue = String(candidate || "").trim();
    if (/https?:\/\/(?:drive|docs)\.google\.com\//i.test(textValue)) return textValue;
    if (/^[A-Za-z0-9_-]{25,}$/.test(textValue)) return "https://drive.google.com/file/d/" + textValue + "/view";
  }
  return "";
}

function extractDriveFileId_(urlOrId) {
  const raw = String(urlOrId || "").trim();
  if (!raw) return "";
  const match = raw.match(/\/d\/([A-Za-z0-9_-]+)/) || raw.match(/[?&]id=([A-Za-z0-9_-]+)/);
  const id = match ? match[1] : (/^[A-Za-z0-9_-]{25,}$/.test(raw) ? raw : "");
  return id || "";
}

function headerIndex_(headers, names) {
  for (const name of names) {
    const index = headers.indexOf(name);
    if (index >= 0) return index;
  }
  return -1;
}

function ensureHeader_(sheet, headers, names, preferredName) {
  const existing = headerIndex_(headers, names);
  if (existing >= 0) return existing;
  const index = headers.length;
  sheet.getRange(1, index + 1).setValue(preferredName);
  headers.push(preferredName);
  return index;
}

function inquiryRow_(sheet, noteId, headers) {
  const idIndex = headerIndex_(headers, ["מס' תעודת משלוח", "מס׳ תעודה", "מספר תעודה", "מספר ת.מ", "docNumber", "noteId", "id"]);
  if (idIndex < 0) throw new Error("לא נמצאה עמודת מספר תעודה בגיליון הבירור");
  const matches = workroomFindRows_(sheet, noteId, headers, idIndex);
  if (!matches.length) return -1;
  if (matches.length > 1) {
    throw new Error("נמצאו " + matches.length + " שורות עם אותו מספר תעודה. לא בוצעה כתיבה כדי למנוע עדכון שורה שגויה.");
  }
  return matches[0].rowNum;
}


/* ------------------------------------------------------------------ */
/* Unified workroom API: stable keys, thread/task JSON, guarded writes */
/* ------------------------------------------------------------------ */

function workroomHeader_(headers, aliases, preferred) {
  return ensureHeader_(getInquirySheet_(), headers, aliases, preferred);
}

function workroomKey_(value) {
  return String(value == null ? "" : value).trim().replace(/\s+/g, "");
}

function workroomParseJson_(value, fallback) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string" || !value.trim()) return fallback;
  try { return JSON.parse(value); } catch (_) { return fallback; }
}

function workroomMessage_(role, text, action, attachments, replyToId) {
  return {
    id: "msg_" + new Date().getTime() + "_" + Math.random().toString(36).slice(2, 8),
    role: role,
    text: text,
    at: new Date().toISOString(),
    action: action || "replied",
    attachments: attachments || [],
    replyToId: replyToId || ""
  };
}

function workroomColumns_(sheet) {
  const headers = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0]
    .map(h => String(h || "").trim());
  const docIdx = headerIndex_(headers, ["מס' תעודת משלוח", "מס׳ תעודה", "מספר תעודה", "מספר ת.מ", "docNumber", "noteId", "id"]);
  if (docIdx < 0) throw new Error("לא נמצאה עמודת מפתח ייחודי למספר תעודה");
  return { headers: headers, docIdx: docIdx };
}

function workroomFindRows_(sheet, key, headers, docIdx) {
  const wanted = workroomKey_(key);
  if (!wanted) return [];
  const values = sheet.getDataRange().getValues();
  const found = [];
  for (let r = 1; r < values.length; r++) {
    if (workroomKey_(values[r][docIdx]) === wanted) found.push({ rowNum: r + 1, row: values[r] });
  }
  return found;
}

function workroomBestRow_(matches, headers) {
  if (!matches.length) return null;
  const score = (entry) => {
    const row = entry.row;
    let n = 0;
    const idx = (names) => headerIndex_(headers, names);
    [["threadJson"], ["taskJson"], ["סטטוס בירור", "status"], ["שם לקוח", "customer"], ["מזהה קובץ Drive", "driveFileId"], ["כתובת הקובץ (URL)", "driveUrl"]].forEach(names => {
      const i = idx(names);
      if (i >= 0 && String(row[i] || "").trim()) n += 2;
    });
    return n;
  };
  return matches.slice().sort((a, b) => score(b) - score(a) || b.rowNum - a.rowNum)[0];
}

function workroomUniqueRowOrError_(sheet, key, headers, docIdx) {
  const matches = workroomFindRows_(sheet, key, headers, docIdx);
  if (!matches.length) throw new Error("התעודה לא נמצאה לפי מפתח: " + key);
  if (matches.length > 1) {
    throw new Error("נמצאו " + matches.length + " שורות עם אותו מספר תעודה. לא בוצעה כתיבה כדי למנוע עדכון שורה שגויה; יש לבצע איחוד כפילויות לאחר גיבוי.");
  }
  return matches[0].rowNum;
}

function workroomStatusLabel_(raw) {
  const value = String(raw || "").trim();
  const map = {
    pending_rami: "ממתין לראמי",
    pending_harel: "ממתין לאישור הראל",
    returned_to_rami: "הוחזר לראמי",
    approved: "אושר",
    rejected: "נדחה"
  };
  return map[value] || value || "ממתין לטיפול";
}

function workroomReadRows_(sheet) {
  const range = sheet.getDataRange();
  const values = range.getValues();
  if (values.length <= 1) return [];
  const formulas = range.getFormulas();
  const rich = range.getRichTextValues();
  const headers = values[0].map(h => String(h || "").trim());
  const idx = names => headerIndex_(headers, names);
  const docIdx = idx(["מס' תעודת משלוח", "מס׳ תעודה", "מספר תעודה", "מספר ת.מ", "docNumber", "noteId", "id"]);
  if (docIdx < 0) throw new Error("לא נמצאה עמודת מספר תעודה");
  const output = [];
  const grouped = {};
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const docNumber = String(row[docIdx] || "").trim();
    // Ignore blank / obvious generated garbage keys. Never delete them here.
    if (!docNumber || /^(ללא[-_ ]?מספר|לא[-_ ]?מספר|test|ddw)/i.test(docNumber)) continue;
    const get = names => {
      for (const name of names) {
        const i = headers.indexOf(name);
        if (i >= 0) {
          const value = String(row[i] == null ? "" : row[i]).trim();
          if (value) return value;
        }
      }
      return "";
    };
    const threadRaw = get(["threadJson", "היסטוריית בירור JSON"]);
    const taskRaw = get(["taskJson", "משימה JSON"]);
    let thread = workroomParseJson_(threadRaw, []);
    if (!Array.isArray(thread)) thread = [];
    if (!thread.length) {
      const legacyReply = get(["הסבר ומענה מראמי", "מענה ראמי", "ramiReply"]);
      if (legacyReply) thread = [workroomMessage_("rami", legacyReply, "replied")];
    }
    let task = workroomParseJson_(taskRaw, null);
    if (Array.isArray(task)) task = null;
    const driveCandidates = [];
    const addDrive = (names) => {
      const i = idx(names);
      if (i >= 0) driveCandidates.push(driveLinkFromCell_(row[i], formulas[r][i], rich[r][i]));
    };
    addDrive(["מזהה קובץ Drive", "driveFileId", "scanFileId", "fileId"]);
    addDrive(["כתובת הקובץ (URL)", "driveUrl", "driveLink", "fileUrl"]);
    addDrive(["קישור חתום", "קישור PDF חתום", "קישור סריקה חתומה", "signedUrl", "signedLink"]);
    addDrive(["קישור לתעודה", "קישור סריקה", "קישור לקובץ סריקה", "קישור קובץ Drive", "קישור דרייב", "קישור לקובץ"]);
    [11, 10, 19].forEach(i => { if (row.length > i) driveCandidates.push(driveLinkFromCell_(row[i], formulas[r][i], rich[r][i])); });
    const driveUrl = driveCandidates.find(v => v && (/drive\.google\.com|docs\.google\.com/i.test(v) || /^[A-Za-z0-9_-]{25,}$/.test(v))) || "";
    const fileId = extractDriveFileId_(driveUrl) || (/^[A-Za-z0-9_-]{25,}$/.test(driveUrl) ? driveUrl : "");
    const statusRaw = get(["workflowStatus", "סטטוס בירור", "סטטוס אישור", "status"]) || "pending_rami";
    const raw = {
      id: docNumber,
      docNumber: docNumber,
      customer: get(["שם לקוח", "customer", "customerName"]),
      customerNo: get(["מס' לקוח", "מס׳ לקוח", "מספר לקוח", "customerNo"]),
      address: get(["כתובת אספקה", "כתובת", "address"]),
      driver: get(["נהג", "נהג ורכב", "driver"]),
      status: statusRaw,
      issue: get(["תיאור החריגה / הטעות שזוהתה", "תיאור חריגה", "הערת אישור", "errorReason", "issue"]),
      aiAnalysis: get(["ניתוח AI וכתב יד", "ניתוח AI", "aiAnalysis"]),
      kind: get(["kind", "סוג בירור"]) || "other",
      thread: thread,
      task: task,
      scanFileId: fileId,
      fileId: fileId,
      driveUrl: driveUrl,
      updatedAt: get(["updatedAt", "עודכן בתאריך"]) || new Date().toISOString(),
      _rowNum: r + 1,
      _rowScore: [get(["שם לקוח", "customer"]), get(["תיאור החריגה / הטעות שזוהתה", "issue"]), driveUrl, threadRaw, taskRaw].filter(Boolean).length
    };
    const key = workroomKey_(docNumber);
    const old = grouped[key];
    if (!old || raw._rowScore > old._rowScore || (raw._rowScore === old._rowScore && raw._rowNum > old._rowNum)) grouped[key] = raw;
  }
  Object.keys(grouped).forEach(k => {
    const item = grouped[k];
    delete item._rowNum;
    delete item._rowScore;
    output.push(item);
  });
  return { headers: headers, inquiries: output };
}

const WORKROOM_CACHE_TTL_SECONDS = 45;
const WORKROOM_CACHE_CHUNK_CHARS = 30000;

function workroomCacheKey_(sheetName) {
  return "workroom:v1:" + String(sheetName || "default").replace(/[^A-Za-z0-9_-]/g, "_");
}

function workroomCacheRead_(baseKey) {
  const cache = CacheService.getScriptCache();
  const metaRaw = cache.get(baseKey + ":meta");
  if (!metaRaw) return null;
  try {
    const meta = JSON.parse(metaRaw);
    if (!meta || !Number.isInteger(meta.chunks) || meta.chunks < 1 || meta.chunks > 100) return null;
    let json = "";
    for (let i = 0; i < meta.chunks; i++) {
      const part = cache.get(baseKey + ":" + i);
      if (part == null) return null;
      json += part;
    }
    return JSON.parse(json);
  } catch (err) {
    return null;
  }
}

function workroomCacheWrite_(baseKey, value) {
  const cache = CacheService.getScriptCache();
  const json = JSON.stringify(value);
  const chunks = [];
  for (let i = 0; i < json.length; i += WORKROOM_CACHE_CHUNK_CHARS) {
    chunks.push(json.substring(i, i + WORKROOM_CACHE_CHUNK_CHARS));
  }
  if (!chunks.length) chunks.push("{}");
  try {
    for (let i = 0; i < chunks.length; i++) {
      cache.put(baseKey + ":" + i, chunks[i], WORKROOM_CACHE_TTL_SECONDS);
    }
    cache.put(baseKey + ":meta", JSON.stringify({ chunks: chunks.length }), WORKROOM_CACHE_TTL_SECONDS);
  } catch (err) {
    // Cache is an optimization only; a cache quota/size failure must not fail the API.
    cache.remove(baseKey + ":meta");
  }
}

function invalidateWorkroomSheetCache_() {
  const cache = CacheService.getScriptCache();
  const sheet = getInquirySheet_();
  const baseKey = workroomCacheKey_(sheet.getName());
  const metaRaw = cache.get(baseKey + ":meta");
  if (metaRaw) {
    try {
      const meta = JSON.parse(metaRaw);
      for (let i = 0; i < Number(meta.chunks || 0); i++) cache.remove(baseKey + ":" + i);
    } catch (err) {}
  }
  cache.remove(baseKey + ":meta");
  const notesKey = "notes:v1:" + MASTER_SHEET_ID;
  const notesMeta = cache.get(notesKey + ":meta");
  if (notesMeta) {
    try {
      const meta = JSON.parse(notesMeta);
      for (let i = 0; i < Number(meta.chunks || 0); i++) cache.remove(notesKey + ":" + i);
    } catch (err) {}
  }
  cache.remove(notesKey + ":meta");
}

function handleGetWorkroomInquiries_(params) {
  const sheet = getInquirySheet_();
  const baseKey = workroomCacheKey_(sheet.getName());
  let inquiries = workroomCacheRead_(baseKey);
  if (!inquiries) {
    const result = workroomReadRows_(sheet);
    inquiries = result.inquiries;
    workroomCacheWrite_(baseKey, inquiries);
  }
  const requestedStatus = String((params && params.status) || "").trim();
  if (requestedStatus) {
    const statuses = requestedStatus.split(",").map(s => s.trim()).filter(Boolean);
    inquiries = inquiries.filter(item => statuses.indexOf(String(item.status || "")) >= 0);
  }
  return jsonResponse({ success: true, inquiries: inquiries, cachedForSeconds: WORKROOM_CACHE_TTL_SECONDS });
}

function handleGetWorkroomInquiry_(body) {
  const key = String(body.inquiryId || body.id || body.noteId || "").trim();
  if (!key) return jsonResponse({ success: false, error: "חסר מזהה בירור" });
  const result = workroomReadRows_(getInquirySheet_());
  const wanted = workroomKey_(key);
  const inquiry = result.inquiries.find(i => workroomKey_(i.id) === wanted || workroomKey_(i.docNumber) === wanted) || null;
  return jsonResponse({ success: true, inquiry: inquiry });
}

function workroomWriteState_(sheet, rowNum, headers, state) {
  const threadIdx = ensureHeader_(sheet, headers, ["threadJson", "היסטוריית בירור JSON"], "threadJson");
  const taskIdx = ensureHeader_(sheet, headers, ["taskJson", "משימה JSON"], "taskJson");
  // Keep workflow state separate from legacy Hebrew approval/status columns.
  const statusIdx = ensureHeader_(sheet, headers, ["workflowStatus"], "workflowStatus");
  const updatedIdx = ensureHeader_(sheet, headers, ["updatedAt", "עודכן בתאריך"], "updatedAt");
  sheet.getRange(rowNum, threadIdx + 1).setValue(JSON.stringify(state.thread || []));
  sheet.getRange(rowNum, taskIdx + 1).setValue(state.task ? JSON.stringify(state.task) : "");
  sheet.getRange(rowNum, statusIdx + 1).setValue(state.status || "pending_rami");
  sheet.getRange(rowNum, updatedIdx + 1).setValue(new Date().toISOString());
}

function workroomGetState_(sheet, rowNum, headers) {
  const values = sheet.getRange(rowNum, 1, 1, sheet.getLastColumn()).getValues()[0];
  const threadIdx = headerIndex_(headers, ["threadJson", "היסטוריית בירור JSON"]);
  const taskIdx = headerIndex_(headers, ["taskJson", "משימה JSON"]);
  const legacyIdx = headerIndex_(headers, ["הסבר ומענה מראמי", "מענה ראמי", "ramiReply"]);
  let thread = threadIdx >= 0 ? workroomParseJson_(values[threadIdx], []) : [];
  if (!Array.isArray(thread)) thread = [];
  if (!thread.length && legacyIdx >= 0 && String(values[legacyIdx] || "").trim()) {
    thread = [workroomMessage_("rami", String(values[legacyIdx]), "replied")];
  }
  const task = taskIdx >= 0 ? workroomParseJson_(values[taskIdx], null) : null;
  const status = ["workflowStatus", "סטטוס בירור", "status"].map(name => {
    const i = headers.indexOf(name);
    return i >= 0 ? String(values[i] || "").trim() : "";
  }).find(Boolean) || "pending_rami";
  return { thread: thread, task: task && typeof task === "object" && !Array.isArray(task) ? task : null, status: status };
}

function workroomValidateReply_(text) {
  const reply = String(text || "").trim();
  if (reply.length < 3) throw new Error("המענה קצר מדי");
  if (reply.length > 2000) throw new Error("המענה ארוך מדי");
  if (/^ddw+$/i.test(reply) || /^(test|בדיקה בלבד|טסט)$/i.test(reply)) {
    throw new Error("המענה נראה כמו טקסט בדיקה ולא נשמר");
  }
  return reply;
}

/**
 * Opens the workroom item for a delivery note, creating a task-backed row when absent.
 * Idempotent for already-open tasks: repeated button clicks won't duplicate tasks.
 */
function handleOpenOrCreateWorkroomTask_(body) {
  const noteId = String(body.noteId || body.docNumber || "").trim();
  if (!noteId) return jsonResponse({ success: false, error: "חסר מספר תעודה" });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getInquirySheet_();
    const cols = workroomColumns_(sheet);
    const matches = workroomFindRows_(sheet, noteId, cols.headers, cols.docIdx);
    if (matches.length > 1) {
      return jsonResponse({ success: false, error: "נמצאו מספר שורות לאותה תעודה; לא נוצרה משימה כדי למנוע כפילות." });
    }

    let rowNum;
    let headers = cols.headers;
    if (matches.length === 1) {
      rowNum = matches[0].rowNum;
    } else {
      const docIdx = ensureHeader_(sheet, headers, ["מס' תעודת משלוח", "מס׳ תעודה", "מספר תעודה", "מספר ת.מ", "docNumber", "noteId", "id"], "מס' תעודת משלוח");
      const customerIdx = ensureHeader_(sheet, headers, ["שם לקוח", "customer", "customerName"], "שם לקוח");
      const customerNoIdx = ensureHeader_(sheet, headers, ["מס' לקוח", "מס׳ לקוח", "מספר לקוח", "customerNo"], "מס' לקוח");
      const addressIdx = ensureHeader_(sheet, headers, ["כתובת אספקה", "כתובת", "address"], "כתובת אספקה");
      const driverIdx = ensureHeader_(sheet, headers, ["נהג", "driver"], "נהג");
      const issueIdx = ensureHeader_(sheet, headers, ["תיאור החריגה / הטעות שזוהתה", "תיאור חריגה", "issue"], "תיאור החריגה / הטעות שזוהתה");
      const analysisIdx = ensureHeader_(sheet, headers, ["ניתוח AI וכתב יד", "ניתוח AI", "aiAnalysis"], "ניתוח AI וכתב יד");
      const fileIdx = ensureHeader_(sheet, headers, ["מזהה קובץ Drive", "driveFileId", "scanFileId", "fileId"], "מזהה קובץ Drive");
      const urlIdx = ensureHeader_(sheet, headers, ["כתובת הקובץ (URL)", "driveUrl", "driveLink", "fileUrl"], "כתובת הקובץ (URL)");
      const row = new Array(sheet.getLastColumn()).fill("");
      row[docIdx] = noteId;
      row[customerIdx] = String(body.customer || "");
      row[customerNoIdx] = String(body.customerNo || "");
      row[addressIdx] = String(body.address || "");
      row[driverIdx] = String(body.driver || "");
      row[issueIdx] = String(body.issue || "נפתחה משימת בירור מתוך תעודת המשלוח");
      row[analysisIdx] = String(body.aiAnalysis || "");
      row[fileIdx] = String(body.fileId || "");
      row[urlIdx] = String(body.driveUrl || "");
      rowNum = sheet.getLastRow() + 1;
      sheet.getRange(rowNum, 1, 1, row.length).setValues([row]);
    }

    // Re-read after any new row/headers so JSON state uses the final column layout.
    const refreshed = workroomColumns_(sheet);
    headers = refreshed.headers;
    const state = workroomGetState_(sheet, rowNum, headers);
    if (state.task && state.task.status === "open") {
      invalidateWorkroomSheetCache_();
      return jsonResponse({ success: true, created: false, noteId: noteId, inquiryId: noteId, task: state.task, status: state.status });
    }

    const task = {
      id: "task_" + new Date().getTime() + "_" + Math.random().toString(36).slice(2, 8),
      inquiryId: noteId,
      noteId: noteId,
      status: "open",
      assignedTo: "rami",
      createdBy: "harel",
      reason: String(body.issue || "בדיקה וטיפול בתעודת המשלוח"),
      dueAt: new Date(Date.now() + 4 * 3600000).toISOString(),
      nudgeEveryMin: 60,
      nudgeCount: 0,
      sourceFileId: String(body.fileId || ""),
      createdAt: new Date().toISOString()
    };
    state.thread.push(workroomMessage_("system", "נפתחה משימה לתעודת משלוח " + noteId + " מתוך מסך התעודה.", "opened"));
    workroomWriteState_(sheet, rowNum, headers, {
      thread: state.thread,
      task: task,
      status: state.status || "pending_rami"
    });
    SpreadsheetApp.flush();
    invalidateWorkroomSheetCache_();
    return jsonResponse({ success: true, created: true, noteId: noteId, inquiryId: noteId, task: task, status: state.status || "pending_rami" });
  } catch (err) {
    return jsonResponse({ success: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function handleWorkroomRamiReply_(body) {
  const key = String(body.noteId || body.inquiryId || "").trim();
  const reply = workroomValidateReply_(body.text);
  if (!key) return jsonResponse({ success: false, error: "חסר מספר תעודה" });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getInquirySheet_();
    const { headers, docIdx } = workroomColumns_(sheet);
    const rowNum = workroomUniqueRowOrError_(sheet, key, headers, docIdx);
    const state = workroomGetState_(sheet, rowNum, headers);
    const handoffToHarel = body.handoffToHarel === true;
    if (handoffToHarel) {
      const officialSheet = SpreadsheetApp.openById(MASTER_SHEET_ID).getSheetByName(TAB_GALYA);
      if (!officialSheet) throw new Error("לא נמצא גיליון התעודות לאימות אישור ראמי");
      const officialHeaders = officialSheet.getRange(1, 1, 1, Math.max(1, officialSheet.getLastColumn())).getValues()[0].map(h => String(h || "").trim());
      const officialDocIdx = headerIndex_(officialHeaders, ["מס' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח", "מספר ת.מ", "מספר תעודה", "מס׳ תעודה", "docNumber", "noteId", "id"]);
      if (officialDocIdx < 0) throw new Error("לא נמצאה עמודת מספר תעודה לאימות אישור ראמי");
      const officialRowNum = workroomUniqueRowOrError_(officialSheet, key, officialHeaders, officialDocIdx);
      const officialRamiIdx = headerIndex_(officialHeaders, ["אישור ראמי"]);
      const officialRamiValue = officialRamiIdx >= 0 ? String(officialSheet.getRange(officialRowNum, officialRamiIdx + 1).getValue() || "").trim() : "";
      if (!officialRamiValue) throw new Error("העברה להראל חסומה: לא נמצא אישור ראמי רשמי");
      const savedEvidence = readLogisticsAuditEvidence_(key);
      const evidenceValues = Object.values(savedEvidence);
      if (!evidenceValues.length || evidenceValues.some(value => {
        const text = String(value || "").trim();
        return !/החלטת ראמי:\s*(תוקן ואומת|מאשר חריגה)/.test(text) ||
          (/החלטת ראמי:\s*מאשר חריגה/.test(text) && !/הסבר ראמי:\s*\S{3,}/.test(text));
      })) {
        throw new Error("העברה להראל חסומה: חסרות אסמכתאות או החלטות מפורשות של ראמי");
      }
    }
    state.thread.push(workroomMessage_("rami", reply, "replied", [], String(body.replyToId || "")));
    const nextStatus = handoffToHarel ? "pending_harel" : state.status;
    workroomWriteState_(sheet, rowNum, headers, { thread: state.thread, task: state.task, status: nextStatus });
    const legacyIdx = ensureHeader_(sheet, headers, ["הסבר ומענה מראמי", "מענה ראמי", "ramiReply"], "הסבר ומענה מראמי");
    const prev = String(sheet.getRange(rowNum, legacyIdx + 1).getValue() || "").trim();
    const stamp = Utilities.formatDate(new Date(), "Asia/Jerusalem", "dd/MM/yyyy HH:mm");
    sheet.getRange(rowNum, legacyIdx + 1).setValue(prev ? prev + "\n[" + stamp + "] ראמי: " + reply : "[" + stamp + "] ראמי: " + reply);
    SpreadsheetApp.flush();
  invalidateWorkroomSheetCache_();
    return jsonResponse({ success: true, inquiryId: key, status: nextStatus });
  } catch (err) {
    return jsonResponse({ success: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}


function handleWorkroomHarelReply_(body) {
  const key = String(body.noteId || body.inquiryId || "").trim();
  let reply;
  try { reply = workroomValidateReply_(body.text); }
  catch (err) { return jsonResponse({ success: false, error: String(err.message || err) }); }
  if (!key) return jsonResponse({ success: false, error: "חסר מספר תעודה" });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getInquirySheet_();
    const { headers, docIdx } = workroomColumns_(sheet);
    const rowNum = workroomUniqueRowOrError_(sheet, key, headers, docIdx);
    const state = workroomGetState_(sheet, rowNum, headers);
    state.thread.push(workroomMessage_("harel", reply, "replied", [], String(body.replyToId || "")));
    workroomWriteState_(sheet, rowNum, headers, { thread: state.thread, task: state.task, status: state.status });
    SpreadsheetApp.flush();
  invalidateWorkroomSheetCache_();
    return jsonResponse({ success: true, inquiryId: key, status: state.status });
  } catch (err) {
    return jsonResponse({ success: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function readLogisticsAuditEvidence_(noteId) {
  const sheet = SpreadsheetApp.openById(MASTER_SHEET_ID).getSheetByName("בקרת_לוגיסטיקה");
  if (!sheet || sheet.getLastRow() < 2) return {};
  const rows = sheet.getDataRange().getDisplayValues();
  const result = {};
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || "").trim() !== String(noteId).trim()) continue;
    const id = String(rows[i][3] || "").trim();
    const evidence = String(rows[i][4] || "").trim();
    if (id && evidence.length >= 12) result[id] = evidence;
  }
  return result;
}

function handleWorkroomHarelDecision_(body) {
  const key = String(body.noteId || body.inquiryId || "").trim();
  const decision = String(body.decision || "");
  if (!key) return jsonResponse({ success: false, error: "חסר מזהה תעודה" });
  if (["approve", "reject", "return"].indexOf(decision) < 0) return jsonResponse({ success: false, error: "החלטה לא תקינה" });
  const reason = String(body.reason || "").trim();
  if (decision === "return" && reason.length < 3) return jsonResponse({ success: false, error: "חובה למלא מה חסר בהחזרה לראמי" });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getInquirySheet_();
    const { headers, docIdx } = workroomColumns_(sheet);
    const rowNum = workroomUniqueRowOrError_(sheet, key, headers, docIdx);
    const state = workroomGetState_(sheet, rowNum, headers);
    const text = String(body.text || "").trim();
    let status = "pending_harel";
    let task = state.task;
    if (decision === "approve") {
      const evidence = readLogisticsAuditEvidence_(key);
      const official = JSON.parse(handleSubmitApproval({ noteId: key, approver: "harel", note: text || "אושר בדשבורד המנכ״ל", auditEvidence: evidence }).getContent());
      if (!official || official.success !== true) return jsonResponse({ success: false, error: official && official.error ? official.error : "האישור הרשמי נכשל" });
      status = "approved";
      if (task && task.status === "open") task.status = "done";
      state.thread.push(workroomMessage_("harel", text || "התעודה אושרה ונרשמה כאישור רשמי לחיוב.", "approved"));
    } else if (decision === "reject") {
      status = "rejected";
      if (task && task.status === "open") task.status = "cancelled";
      state.thread.push(workroomMessage_("harel", text || reason || "התעודה נדחתה.", "rejected"));
    } else {
      status = "returned_to_rami";
      // החזרה לתיקון מבטלת את סבב האישור הקודם; ראמי חייב לאשר מחדש.
      const officialSheet = SpreadsheetApp.openById(MASTER_SHEET_ID).getSheetByName(TAB_GALYA);
      if (!officialSheet) throw new Error("לא נמצא גיליון התעודות לאיפוס אישורים");
      const approvalHeaders = officialSheet.getRange(1, 1, 1, Math.max(1, officialSheet.getLastColumn())).getValues()[0].map(h => String(h || "").trim());
      const approvalDocIdx = headerIndex_(approvalHeaders, ["מס\' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח", "מספר ת.מ", "מספר תעודה", "מס׳ תעודה", "docNumber", "noteId", "id"]);
      if (approvalDocIdx < 0) throw new Error("לא נמצאה עמודת מספר תעודה לאיפוס אישורים");
      const officialRowNum = workroomUniqueRowOrError_(officialSheet, key, approvalHeaders, approvalDocIdx);
      const approvalRamiIdx = headerIndex_(approvalHeaders, ["אישור ראמי"]);
      const approvalHarelIdx = headerIndex_(approvalHeaders, ["אישור הראל"]);
      const approvalStatusIdx = headerIndex_(approvalHeaders, ["סטטוס אישור"]);
      if (approvalRamiIdx >= 0) officialSheet.getRange(officialRowNum, approvalRamiIdx + 1).clearContent();
      if (approvalHarelIdx >= 0) officialSheet.getRange(officialRowNum, approvalHarelIdx + 1).clearContent();
      if (approvalStatusIdx >= 0) officialSheet.getRange(officialRowNum, approvalStatusIdx + 1).setValue("הוחזר לתיקון ראמי");
      task = {
        id: "task_" + new Date().getTime() + "_" + Math.random().toString(36).slice(2, 8),
        inquiryId: key,
        noteId: key,
        status: "open",
        assignedTo: "rami",
        createdBy: "harel",
        reason: reason,
        dueAt: body.dueAt || new Date(Date.now() + 4 * 3600000).toISOString(),
        nudgeEveryMin: Math.max(15, Number(body.nudgeEveryMin) || 60),
        nudgeCount: 0,
        canvasAnnotationUrl: String(body.annotationUrl || ""),
        sourceFileId: String(body.fileId || ""),
        createdAt: new Date().toISOString()
      };
      state.thread.push(workroomMessage_("harel", "הוחזר לראמי. מה חסר: " + reason + (text ? "\\n" + text : ""), "returned_to_rami"));
    }
    workroomWriteState_(sheet, rowNum, headers, { thread: state.thread, task: task, status: status });
    SpreadsheetApp.flush();
  invalidateWorkroomSheetCache_();
    return jsonResponse({ success: true, inquiryId: key, status: status, task: task });
  } catch (err) {
    return jsonResponse({ success: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function handleWorkroomHarelAssign_(body) {
  const reason = String(body.reason || "").trim();
  if (reason.length < 3) return jsonResponse({ success: false, error: "חובה למלא מה חסר" });
  body.decision = "return";
  body.text = body.text || "נפתחה משימת המשך לראמי";
  return handleWorkroomHarelDecision_(body);
}

function handleGetRamiInquiries() {
  const sheet = getInquirySheet_();
  const dataRange = sheet.getDataRange();
  const values = dataRange.getValues();
  if (!values.length) return jsonResponse({ success: true, inquiries: [] });
  // Read formulas and rich-text links too: some Drive links are attached to cell text,
  // rather than stored as the visible cell value.
  const formulas = dataRange.getFormulas();
  const richTextValues = dataRange.getRichTextValues();
  const headers = values[0].map(h => String(h || "").trim());
  const idx = (names) => headerIndex_(headers, names);
  const docIdx = idx(["מס' תעודת משלוח", "מס׳ תעודה", "מספר תעודה", "מספר ת.מ", "docNumber", "noteId", "id"]);
  if (docIdx < 0) return jsonResponse({ success: false, error: "לא נמצאה עמודת מספר תעודה" });
  const linkIdx = idx(["כתובת הקובץ (URL)", "driveFileId", "scanFileId", "fileId", "מזהה קובץ Drive", "driveUrl", "driveLink", "fileUrl", "קישור חתום", "קישור לתעודה", "קישור סריקה", "קישור לקובץ סריקה", "קישור קובץ Drive", "קישור דרייב", "קישור לקובץ"]);
  const signedIdx = idx(["קישור חתום", "קישור PDF חתום", "קישור סריקה חתומה", "signedUrl", "signedLink"]);
  const inquiries = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const docNumber = String(row[docIdx] || "").trim();
    if (!docNumber || /^(ללא[-_ ]?מספר|לא[-_ ]?מספר|test|ddw)/i.test(docNumber)) continue;
    const get = (names) => {
      for (const name of names) {
        const i = headers.indexOf(name);
        if (i >= 0) {
          const value = String(row[i] || "").trim();
          if (value) return value;
        }
      }
      return "";
    };
    const headerDriveLink = [
      ["כתובת הקובץ (URL)", "driveFileId", "scanFileId", "fileId", "מזהה קובץ Drive", "driveUrl", "driveLink", "fileUrl"],
      ["קישור לתעודה", "קישור סריקה", "קישור לקובץ סריקה", "קישור קובץ Drive", "קישור דרייב", "קישור לקובץ"]
    ].map(names => {
      const i = idx(names);
      return i >= 0 ? driveLinkFromCell_(row[i], formulas[r][i], richTextValues[r][i]) : "";
    }).find(Boolean) || "";
    const signedLink = signedIdx >= 0
      ? driveLinkFromCell_(row[signedIdx], formulas[r][signedIdx], richTextValues[r][signedIdx])
      : "";
    // Actual scan links may be stored in K or T without a recognized header.
    const columnKLink = row.length > 10
      ? driveLinkFromCell_(row[10], formulas[r][10], richTextValues[r][10])
      : "";
    const columnTLink = row.length > 19
      ? driveLinkFromCell_(row[19], formulas[r][19], richTextValues[r][19])
      : "";
    const columnLLink = row.length > 11
      ? driveLinkFromCell_(row[11], formulas[r][11], richTextValues[r][11])
      : "";
    const driveUrl = headerDriveLink || signedLink || columnLLink || columnKLink || columnTLink;
    const fileId = extractDriveFileId_(driveUrl);
    inquiries.push({
      rowIndex: r + 1,
      id: docNumber,
      docNumber: docNumber,
      receivedDate: get(["תאריך קליטה", "תאריך תעודה", "date", "receivedDate"]),
      date: get(["תאריך תעודה", "תאריך קליטה", "date"]),
      customer: get(["שם לקוח", "customer", "customerName"]),
      address: get(["כתובת אספקה", "כתובת", "address"]),
      driver: get(["נהג", "נהג ורכב", "driver"]),
      issue: get(["תיאור החריגה / הטעות שזוהתה", "תיאור חריגה", "הערת אישור", "errorReason", "issue"]),
      errorReason: get(["תיאור החריגה / הטעות שזוהתה", "תיאור חריגה", "errorReason", "issue"]),
      aiAnalysis: get(["ניתוח AI וכתב יד", "ניתוח AI", "aiAnalysis"]),
      ramiReply: get(["הסבר ומענה מראמי", "מענה ראמי", "ramiReply"]),
      status: workroomStatusLabel_(get(["workflowStatus", "סטטוס בירור", "סטטוס אישור", "status"])),
      harelApproval: get(["אושר ע״י הראל", "אישור הראל", "harelApproval"]),
      fileId: fileId,
      driveUrl: driveUrl,
      driveLink: driveUrl,
      rounds: [],
      _score: [driveUrl, get(["שם לקוח", "customer", "customerName"]), get(["תיאור החריגה / הטעות שזוהתה", "תיאור חריגה", "errorReason", "issue"]), get(["ניתוח AI וכתב יד", "ניתוח AI", "aiAnalysis"]), get(["הסבר ומענה מראמי", "מענה ראמי", "ramiReply"])].filter(Boolean).length,
    });
  }
  const unique = {};
  inquiries.forEach(item => {
    const key = workroomKey_(item.docNumber);
    if (!key) return;
    if (!unique[key] || Number(item._score || 0) > Number(unique[key]._score || 0)) unique[key] = item;
  });
  const deduped = Object.keys(unique).map(key => {
    const item = unique[key];
    delete item._score;
    return item;
  });
  return jsonResponse({ success: true, inquiries: deduped });
}
function handleSubmitRamiReply(body) {
  const noteId = String(body.noteId || "").trim();
  let reply = "";
  try { reply = workroomValidateReply_(body.text); }
  catch (err) { return jsonResponse({ success: false, error: String(err && err.message ? err.message : err) }); }
  if (!noteId) return jsonResponse({ success: false, error: "חסר מספר תעודה" });

  const sheet = getInquirySheet_();
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h || "").trim());
  const rowNum = inquiryRow_(sheet, noteId, headers);
  if (rowNum < 0) return jsonResponse({ success: false, error: "התעודה לא נמצאה בגיליון הבירור" });

  const replyIdx = ensureHeader_(sheet, headers, ["הסבר ומענה מראמי", "מענה ראמי", "ramiReply"], "הסבר ומענה מראמי");
  const statusIdx = ensureHeader_(sheet, headers, ["סטטוס בירור", "סטטוס אישור", "status"], "סטטוס בירור");
  const prev = String(sheet.getRange(rowNum, replyIdx + 1).getValue() || "").trim();
  const nowStr = Utilities.formatDate(new Date(), "Asia/Jerusalem", "dd/MM/yyyy HH:mm");
  const entry = "[" + nowStr + "] ראמי: " + reply;
  sheet.getRange(rowNum, replyIdx + 1).setValue(prev ? prev + "\n" + entry : entry);

  let nextStatus = String(sheet.getRange(rowNum, statusIdx + 1).getValue() || "ממתין למענה ראמי").trim();
  if (body.handoffToHarel === true) {
    const officialSheet = SpreadsheetApp.openById(MASTER_SHEET_ID).getSheetByName(TAB_GALYA);
    if (!officialSheet) return jsonResponse({ success: false, error: "לא נמצא גיליון התעודות לאימות העברה להראל" });
    const officialHeaders = officialSheet.getRange(1, 1, 1, Math.max(1, officialSheet.getLastColumn())).getValues()[0].map(h => String(h || "").trim());
    const officialDocIdx = headerIndex_(officialHeaders, ["מס' תעודת משלוח", "מס׳ תעודת משלוח", "מספר תעודת משלוח", "מספר ת.מ", "מספר תעודה", "מס׳ תעודה", "docNumber", "noteId", "id"]);
    if (officialDocIdx < 0) return jsonResponse({ success: false, error: "לא נמצאה עמודת מספר תעודה" });
    const officialRowNum = workroomUniqueRowOrError_(officialSheet, noteId, officialHeaders, officialDocIdx);
    const officialRamiIdx = headerIndex_(officialHeaders, ["אישור ראמי"]);
    const officialRamiValue = officialRamiIdx >= 0 ? String(officialSheet.getRange(officialRowNum, officialRamiIdx + 1).getValue() || "").trim() : "";
    const savedEvidence = readLogisticsAuditEvidence_(noteId);
    const evidenceValues = Object.values(savedEvidence);
    if (!officialRamiValue || !evidenceValues.length || evidenceValues.some(value => {
      const text = String(value || "").trim();
      return !/החלטת ראמי:\s*(תוקן ואומת|מאשר חריגה)/.test(text) ||
        (/החלטת ראמי:\s*מאשר חריגה/.test(text) && !/הסבר ראמי:\s*\S{3,}/.test(text));
    })) {
      return jsonResponse({ success: false, error: "העברה להראל חסומה: נדרשים אישור ראמי ואסמכתאות עם החלטה לכל ממצא" });
    }
    nextStatus = "ממתין לאישור הראל";
  }

  sheet.getRange(rowNum, statusIdx + 1).setValue(nextStatus);
  SpreadsheetApp.flush();
  invalidateWorkroomSheetCache_();
  return jsonResponse({ success: true, noteId: noteId, status: nextStatus });
}

function handleSaveInquiryAnnotations(body) {
  const noteId = String(body.noteId || "").trim();
  const layerData = String(body.pngDataUrl || "");
  const compositeData = String(body.compositeDataUrl || "");
  const annotationJson = String(body.annotationJson || "{}");
  if (!noteId) return jsonResponse({ success: false, error: "חסר מספר תעודה" });
  if (!/^data:image\/png;base64,/.test(layerData) || !/^data:image\/png;base64,/.test(compositeData)) {
    return jsonResponse({ success: false, error: "נדרשות תמונת שכבה ותמונה משולבת בפורמט PNG" });
  }
  if (layerData.length > 25000000 || compositeData.length > 25000000 || annotationJson.length > 1000000) {
    return jsonResponse({ success: false, error: "קובצי הסימון חורגים מהגודל המותר" });
  }

  const sheet = getInquirySheet_();
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h || "").trim());
  const rowNum = inquiryRow_(sheet, noteId, headers);
  if (rowNum < 0) return jsonResponse({ success: false, error: "התעודה לא נמצאה בגיליון הבירור" });

  const folders = DriveApp.getFoldersByName("תיקי בירור - סימונים");
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("תיקי בירור - סימונים");
  const layerBytes = Utilities.base64Decode(layerData.replace(/^data:image\/png;base64,/, ""));
  const compositeBytes = Utilities.base64Decode(compositeData.replace(/^data:image\/png;base64,/, ""));
  const layerFile = folder.createFile(Utilities.newBlob(layerBytes, "image/png", "בירור_" + noteId + "_שכבת_סימון.png"));
  const compositeFile = folder.createFile(Utilities.newBlob(compositeBytes, "image/png", "בירור_" + noteId + "_תמונה_משולבת.png"));
  const jsonFile = folder.createFile(Utilities.newBlob(annotationJson, "application/json", "בירור_" + noteId + "_נתוני_סימון.json"));

  const layerIdx = ensureHeader_(sheet, headers, ["קישור שכבת סימון"], "קישור שכבת סימון");
  const compositeIdx = ensureHeader_(sheet, headers, ["קישור תמונה משולבת"], "קישור תמונה משולבת");
  const jsonIdx = ensureHeader_(sheet, headers, ["קישור נתוני סימון"], "קישור נתוני סימון");
  sheet.getRange(rowNum, layerIdx + 1).setValue(layerFile.getUrl());
  sheet.getRange(rowNum, compositeIdx + 1).setValue(compositeFile.getUrl());
  sheet.getRange(rowNum, jsonIdx + 1).setValue(jsonFile.getUrl());
  SpreadsheetApp.flush();
  invalidateWorkroomSheetCache_();
  return jsonResponse({
    success: true,
    noteId: noteId,
    driveUrl: compositeFile.getUrl(),
    annotationUrl: layerFile.getUrl(),
    metadataUrl: jsonFile.getUrl(),
  });
}


/* ------------------------------------------------------------------ */
/* ארכיון מסמכי לקוח — העלאת PDF/תמונה מתוך תיק הלקוח                  */
/* ------------------------------------------------------------------ */

function handleArchiveCustomerDocument_(body) {
  const customerNo = String(body.customerNo || "").trim();
  const customerName = String(body.customerName || "").trim();
  const docType = String(body.docType || "").trim();
  const fileName = String(body.fileName || "מסמך לקוח").trim();
  const mimeType = String(body.mimeType || "").trim().toLowerCase();
  const base64 = String(body.base64 || "").trim();

  if (!customerNo || !customerName) {
    return jsonResponse({ success: false, error: "חסר מספר לקוח או שם לקוח" });
  }
  if (!["order", "delivery_note", "other"].includes(docType)) {
    return jsonResponse({ success: false, error: "סוג מסמך לא תקין" });
  }
  if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
    return jsonResponse({ success: false, error: "ניתן להעלות PDF או תמונה בלבד" });
  }
  if (!base64 || base64.length > 17000000) {
    return jsonResponse({ success: false, error: "הקובץ ריק או גדול מדי (מקסימום 12MB)" });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return jsonResponse({ success: false, error: "ארכיון הלקוחות עסוק. נסו שוב בעוד רגע." });
  }

  try {
    const bytes = Utilities.base64Decode(base64);
    const safeName = fileName.replace(/[\\/:*?"<>|#%{}~&]/g, "_").slice(0, 140);
    const typeLabel = docType === "order" ? "הזמנה" : docType === "delivery_note" ? "תעודת_משלוח" : "מסמך";
    const timestamp = Utilities.formatDate(new Date(), "Asia/Jerusalem", "yyyyMMdd_HHmmss");
    const blob = Utilities.newBlob(bytes, mimeType, typeLabel + "_" + customerNo + "_" + timestamp + "_" + safeName);

    const folder = getOrCreateCustomerArchiveFolder_(customerNo, customerName);
    const file = folder.createFile(blob);
    const uploadedAt = new Date().toISOString();
    file.setDescription(
      "נועה AI | מסמך לקוח | מספר לקוח: " + customerNo +
      " | סוג: " + typeLabel +
      " | הועלה: " + uploadedAt
    );

    const document = {
      customerNo: customerNo,
      customerName: customerName,
      docType: docType,
      docTypeLabel: typeLabel.replace("_", " "),
      fileId: file.getId(),
      fileName: file.getName(),
      originalFileName: fileName,
      mimeType: mimeType,
      driveUrl: file.getUrl(),
      folderName: folder.getName(),
      uploadedAt: uploadedAt,
      status: "נשמר בתיק לקוח"
    };
    appendCustomerDocumentRegister_(document);

    return jsonResponse({ success: true, ...document });
  } catch (err) {
    return jsonResponse({
      success: false,
      error: "שמירת המסמך נכשלה: " + String(err && err.message ? err.message : err)
    });
  } finally {
    lock.releaseLock();
  }
}



function appendCustomerDocumentRegister_(document) {
  const ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
  const tabName = "ארכיון_מסמכי_לקוחות";
  let sheet = ss.getSheetByName(tabName);
  const headers = [
    "תאריך העלאה", "מספר לקוח", "שם לקוח", "סוג מסמך",
    "שם קובץ", "שם קובץ מקורי", "MIME", "קישור ל-Drive",
    "מזהה קובץ", "שם תיקייה", "סטטוס"
  ];
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  sheet.appendRow([
    document.uploadedAt, document.customerNo, document.customerName,
    document.docTypeLabel, document.fileName, document.originalFileName,
    document.mimeType, document.driveUrl, document.fileId,
    document.folderName, document.status
  ]);
}

function handleGetCustomerDocuments_(params) {
  const customerNo = String(params.customerNo || "").trim();
  if (!customerNo) return jsonResponse({ success: false, error: "חסר מספר לקוח" });

  // סנכרון קבצים שכבר נמצאים בתיק הלקוח ב-Drive, כדי שגם העלאות קודמות יוצגו.
  syncCustomerArchiveFolderToRegister_(customerNo);

  const ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
  const sheet = ss.getSheetByName("ארכיון_מסמכי_לקוחות");
  if (!sheet || sheet.getLastRow() < 2) {
    return jsonResponse({ success: true, customerNo: customerNo, documents: [], count: 0 });
  }

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(value => String(value || "").trim());
  const indexOf = name => headers.indexOf(name);
  const indexes = {
    uploadedAt: indexOf("תאריך העלאה"),
    customerNo: indexOf("מספר לקוח"),
    customerName: indexOf("שם לקוח"),
    docTypeLabel: indexOf("סוג מסמך"),
    fileName: indexOf("שם קובץ"),
    originalFileName: indexOf("שם קובץ מקורי"),
    mimeType: indexOf("MIME"),
    driveUrl: indexOf("קישור ל-Drive"),
    fileId: indexOf("מזהה קובץ"),
    folderName: indexOf("שם תיקייה"),
    status: indexOf("סטטוס")
  };
  const documents = values.slice(1)
    .filter(row => String(row[indexes.customerNo] || "").trim() === customerNo)
    .map(row => {
      const item = {};
      Object.keys(indexes).forEach(key => {
        const index = indexes[key];
        if (index >= 0) {
          const value = row[index];
          item[key] = value instanceof Date ? value.toISOString() : String(value == null ? "" : value);
        }
      });
      return item;
    })
    .reverse();

  return jsonResponse({
    success: true,
    customerNo: customerNo,
    documents: documents,
    count: documents.length,
    fetchedAt: new Date().toISOString()
  });
}



function syncCustomerArchiveFolderToRegister_(customerNo) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;

  try {
    const roots = DriveApp.getFoldersByName("תיקיות לקוחות");
    if (!roots.hasNext()) return;
    const root = roots.next();
    const folders = root.getFolders();
    let customerFolder = null;
    const prefix = customerNo + " - ";
    while (folders.hasNext()) {
      const candidate = folders.next();
      if (candidate.getName().indexOf(prefix) === 0) {
        customerFolder = candidate;
        break;
      }
    }
    if (!customerFolder) return;

    const ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
    let sheet = ss.getSheetByName("ארכיון_מסמכי_לקוחות");
    if (!sheet) {
      sheet = ss.insertSheet("ארכיון_מסמכי_לקוחות");
      const headers = [
        "תאריך העלאה", "מספר לקוח", "שם לקוח", "סוג מסמך",
        "שם קובץ", "שם קובץ מקורי", "MIME", "קישור ל-Drive",
        "מזהה קובץ", "שם תיקייה", "סטטוס"
      ];
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    }
    const values = sheet.getDataRange().getValues();
    const headers = values.length ? values[0].map(value => String(value || "").trim()) : [];
    const fileIdColumn = headers.indexOf("מזהה קובץ");
    const knownIds = {};
    if (fileIdColumn >= 0) {
      values.slice(1).forEach(row => {
        const id = String(row[fileIdColumn] || "").trim();
        if (id) knownIds[id] = true;
      });
    }

    const files = customerFolder.getFiles();
    while (files.hasNext()) {
      const file = files.next();
      const fileId = file.getId();
      if (knownIds[fileId]) continue;

      const fileName = file.getName();
      const normalized = fileName.toLowerCase();
      let docType = "other";
      let docTypeLabel = "מסמך";
      if (normalized.indexOf("תעודת_משלוח_") === 0) {
        docType = "delivery_note";
        docTypeLabel = "תעודת משלוח";
      } else if (normalized.indexOf("הזמנה_") === 0) {
        docType = "order";
        docTypeLabel = "הזמנה";
      }

      appendCustomerDocumentRegister_({
        customerNo: customerNo,
        customerName: customerFolder.getName().replace(prefix, ""),
        docType: docType,
        docTypeLabel: docTypeLabel,
        fileId: fileId,
        fileName: fileName,
        originalFileName: fileName,
        mimeType: file.getMimeType(),
        driveUrl: file.getUrl(),
        folderName: customerFolder.getName(),
        uploadedAt: file.getDateCreated().toISOString(),
        status: "סונכרן מתיק Drive"
      });
      knownIds[fileId] = true;
    }
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateCustomerArchiveFolder_(customerNo, customerName) {
  const rootName = "תיקיות לקוחות";
  const rootMatches = DriveApp.getFoldersByName(rootName);
  const root = rootMatches.hasNext() ? rootMatches.next() : DriveApp.createFolder(rootName);

  const canonicalName = customerNo + " - " + customerName;
  const canonicalMatches = root.getFoldersByName(canonicalName);
  if (canonicalMatches.hasNext()) return canonicalMatches.next();

  // תאימות לתיקיות הוותיקות שנוצרו לפי שם לקוח בלבד.
  const legacyMatches = root.getFoldersByName(customerName);
  if (legacyMatches.hasNext()) {
    const legacy = legacyMatches.next();
    if (!legacyMatches.hasNext()) return legacy;
  }

  return root.createFolder(canonicalName);
}
