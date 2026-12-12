/**
 * Baseline: the extraction prompt and schema exactly as on main@9bac831 (src/components/FinancialAnalysis.tsx,
 * handleExtractData), frozen here so later prompt versions can be A/B tested against it.
 */
import { Type } from '../../../src/lib/gemini';

export const EXTRACTION_PROMPT = `Bạn là một hệ thống trích xuất dữ liệu tài chính chính xác tuyệt đối. 
Nhiệm vụ của bạn là đọc hình ảnh/tài liệu báo cáo tài chính và trích xuất số liệu thành bảng biểu JSON.
Mỗi công ty có cấu trúc báo cáo riêng.
YÊU CẦU QUAN TRỌNG:
1. Bóc tách "companyName" (Tên công ty) và "unit" (Đơn vị tính in trên báo cáo, ví dụ "VND", "triệu VND").
2. Hãy "clone" y hệt báo cáo tài chính trong ảnh thành mảng \`dynamicSheets\`, mỗi bảng gán \`sheetType\` là "balance_sheet", "income_statement", "cash_flow" hoặc "other".
3. MÃ SỐ: Với MỖI dòng, ghi Mã số của dòng đó (ví dụ "110", "270", "01", "20") vào trường \`code\`. Nếu dòng không có mã số thì để chuỗi rỗng. KHÔNG đưa Mã số và cột "Thuyết minh" vào \`cells\` hay \`headers\`: \`cells\` chỉ gồm tên khoản mục rồi đến các cột số liệu, theo đúng thứ tự cột trên báo cáo (kỳ này trước, kỳ trước sau). Cột "Chỉ tiêu" chỉ chứa tên khoản mục, KHÔNG chứa công thức như (100 = 110 + 120 + 130). Ví dụ: thay vì "Tài sản ngắn hạn (100 = 110 + 120)", chỉ ghi "Tài sản ngắn hạn".
4. PHÂN CẤP CẤU TRÚC (indentLevel): Cực kỳ quan trọng để giao diện hiển thị đúng. Gán \`indentLevel\` (0, 1, hoặc 2) dựa trên quy tắc sau:
   - Báo cáo Kết quả Kinh doanh: CHỈ gán Cấp 0 (in đậm) cho các mốc lợi nhuận chính (VD: Doanh thu thuần, Lợi nhuận gộp, Lợi nhuận thuần từ HĐKD, Tổng LN trước thuế, Lợi nhuận sau thuế). Các khoản mục chi tiết (Doanh thu bán hàng, Giá vốn, Chi phí tài chính, Chi phí bán hàng, Chi phí quản lý...) BẮT BUỘC gán Cấp 1 hoặc 2.
   - Bảng Cân đối kế toán: Cấp 0 cho TÀI SẢN NGẮN HẠN, DÀI HẠN, NỢ PHẢI TRẢ, VỐN CSH. Cấp 1 cho mục con (Tiền và các khoản tương đương tiền), Cấp 2 cho chi tiết (Tiền).
   - Báo cáo Lưu chuyển Tiền tệ: CHỈ gán Cấp 0 cho 4 dòng cốt lõi: "Lưu chuyển tiền thuần từ hoạt động kinh doanh", "...từ hoạt động đầu tư", "...từ hoạt động tài chính", và BẮT BUỘC gán Cấp 0 cho dòng "Lưu chuyển tiền thuần trong năm/kỳ" để tách rời phần tổng kết cuối bảng. Các dòng thu/chi chi tiết bên trong BẮT BUỘC gán Cấp 1 hoặc 2.
5. ĐỊNH DẠNG SỐ LIỆU TẠI DYNAMIC SHEETS: MỌI CON SỐ BẮT BUỘC PHẢI DÙNG DẤU CHẤM (.) ĐỂ PHÂN CÁCH HÀNG NGHÌN. Ví dụ: Phải xuất "9.000.000.000", tuyệt đối KHÔNG xuất "9000000000" hay "9 000 000 000". Nếu là số âm thì để trong ngoặc đơn "(9.000.000.000)". Chép đúng con số in trên báo cáo, KHÔNG tự quy đổi đơn vị.
6. CHỈ trích xuất, KHÔNG tự tính chỉ số tài chính và KHÔNG thêm bảng nào không có trong báo cáo. Hệ thống sẽ tự tính và tự kiểm tra bằng code.`;

/** The prompt, plus the user's correction note when they ask for a re-read. */
export function buildExtractionPrompt(userFeedback = ''): string {
  if (!userFeedback) return EXTRACTION_PROMPT;
  return EXTRACTION_PROMPT + `\n\nCHÚ Ý! Người dùng đã phản hồi lỗi trong lần trích xuất trước: "${userFeedback}". Hãy đọc kỹ lại báo cáo và sửa sai theo phản hồi này.`;
}

export const EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    companyName: { type: Type.STRING, description: "Tên đầy đủ của công ty được phân tích" },
    unit: { type: Type.STRING, description: "Đơn vị tính in trên báo cáo, ví dụ 'VND' hoặc 'triệu VND'" },
    dynamicSheets: {
      type: Type.ARRAY,
      description: "Danh sách các bảng biểu lấy từ báo cáo tài chính gốc (Bỏ qua Thuyết minh).",
      items: {
        type: Type.OBJECT,
        properties: {
          sheetName: { type: Type.STRING, description: "Tên bảng (VD: Báo cáo Kết quả Kinh doanh)" },
          sheetType: { type: Type.STRING, enum: ["balance_sheet", "income_statement", "cash_flow", "other"], description: "Loại báo cáo" },
          headers: { 
            type: Type.ARRAY, 
            items: { type: Type.STRING },
            description: "Dòng tiêu đề các cột (VD: ['Chỉ tiêu', 'Năm 2023', 'Năm 2022'])"
          },
          rows: {
            type: Type.ARRAY,
            description: "Các dòng dữ liệu.",
            items: {
              type: Type.OBJECT,
              properties: {
                indentLevel: { type: Type.INTEGER, description: "Mức độ thụt lề (0: Đề mục lớn/Tổng, 1: Mục con, 2: Chi tiết)." },
                code: { type: Type.STRING, description: "Mã số VAS của dòng (VD: '110', '01'). Chuỗi rỗng nếu không có." },
                cells: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Các ô trong dòng, tương ứng với headers." }
              },
              required: ["indentLevel", "code", "cells"]
            }
          }
        },
        required: ["sheetName", "sheetType", "headers", "rows"]
      }
    }
  },
  required: ["dynamicSheets"]
};
