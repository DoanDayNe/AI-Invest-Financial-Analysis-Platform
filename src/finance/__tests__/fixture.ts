/**
 * SYNTHETIC test fixture, not a real company. Figures are in millions of VND
 * and were chosen so that every VAS identity reconciles exactly, which lets
 * the tests assert exact ratio values. Every sub-group that lists any detail line lists all of
 * them, so the sub-group identities (e.g. 130 = 131 + ... + 139) reconcile too. Replace or add a fixture built from a
 * real, public audited report when one is available.
 */
import type { ExtractedData } from '../types';

const fmt = (n: number) => {
  const s = Math.abs(n).toLocaleString('de-DE'); // dot thousands separator, as in VAS reports
  return n < 0 ? `(${s})` : s;
};

type Line = [code: string, label: string, current: number, prior: number, indent?: number];

const rowsWithCodeField = (lines: Line[]) =>
  lines.map(([code, label, cur, pri, indent = 1]) => ({ indentLevel: indent, code, cells: [label, fmt(cur), fmt(pri)] }));

/** Income statement rows put the code inside a "Mã số" column, as some extractions do. */
const rowsWithCodeColumn = (lines: Line[]) =>
  lines.map(([code, label, cur, pri, indent = 1]) => ({ indentLevel: indent, cells: [label, code, 'V.1', fmt(cur), fmt(pri)] }));

export const BS_LINES: Line[] = [
  ['100', 'TÀI SẢN NGẮN HẠN', 2600, 2200, 0],
  ['110', 'Tiền và các khoản tương đương tiền', 500, 400],
  ['120', 'Đầu tư tài chính ngắn hạn', 200, 100],
  ['130', 'Các khoản phải thu ngắn hạn', 800, 700],
  ['131', 'Phải thu ngắn hạn của khách hàng', 600, 500, 2],
  ['136', 'Phải thu ngắn hạn khác', 200, 200, 2],
  ['140', 'Hàng tồn kho', 1000, 900],
  ['150', 'Tài sản ngắn hạn khác', 100, 100],
  ['200', 'TÀI SẢN DÀI HẠN', 4000, 4000, 0],
  ['220', 'Tài sản cố định', 3000, 3100],
  ['240', 'Tài sản dở dang dài hạn', 400, 300],
  ['250', 'Đầu tư tài chính dài hạn', 500, 500],
  ['260', 'Tài sản dài hạn khác', 100, 100],
  ['270', 'TỔNG CỘNG TÀI SẢN', 6600, 6200, 0],
  ['300', 'NỢ PHẢI TRẢ', 3600, 3500, 0],
  ['310', 'Nợ ngắn hạn', 2000, 1800],
  ['311', 'Phải trả người bán ngắn hạn', 700, 600, 2],
  ['319', 'Phải trả ngắn hạn khác', 500, 500, 2],
  ['320', 'Vay và nợ thuê tài chính ngắn hạn', 800, 700, 2],
  ['330', 'Nợ dài hạn', 1600, 1700],
  ['337', 'Phải trả dài hạn khác', 100, 100, 2],
  ['338', 'Vay và nợ thuê tài chính dài hạn', 1500, 1600, 2],
  ['400', 'VỐN CHỦ SỞ HỮU', 3000, 2700, 0],
  ['410', 'Vốn chủ sở hữu', 3000, 2700],
  ['440', 'TỔNG CỘNG NGUỒN VỐN', 6600, 6200, 0],
];

export const IS_LINES: Line[] = [
  ['01', 'Doanh thu bán hàng và cung cấp dịch vụ', 10200, 9200],
  ['02', 'Các khoản giảm trừ doanh thu', 200, 200],
  ['10', 'Doanh thu thuần', 10000, 9000, 0],
  ['11', 'Giá vốn hàng bán', 7500, 6900],
  ['20', 'Lợi nhuận gộp', 2500, 2100, 0],
  ['21', 'Doanh thu hoạt động tài chính', 50, 40],
  ['22', 'Chi phí tài chính', 300, 280],
  ['23', 'Trong đó: Chi phí lãi vay', 250, 230, 2],
  ['25', 'Chi phí bán hàng', 600, 550],
  ['26', 'Chi phí quản lý doanh nghiệp', 450, 410],
  ['30', 'Lợi nhuận thuần từ hoạt động kinh doanh', 1200, 900, 0],
  ['31', 'Thu nhập khác', 30, 20],
  ['32', 'Chi phí khác', 10, 20],
  ['40', 'Lợi nhuận khác', 20, 0],
  ['50', 'Tổng lợi nhuận kế toán trước thuế', 1220, 900, 0],
  ['51', 'Chi phí thuế TNDN hiện hành', 250, 185],
  ['60', 'Lợi nhuận sau thuế thu nhập doanh nghiệp', 970, 715, 0],
];

export const CF_LINES: Line[] = [
  ['01', 'Lợi nhuận trước thuế', 1220, 900],
  ['02', 'Khấu hao TSCĐ và BĐSĐT', 400, 380],
  ['20', 'Lưu chuyển tiền thuần từ hoạt động kinh doanh', 1300, 1000, 0],
  ['30', 'Lưu chuyển tiền thuần từ hoạt động đầu tư', -600, -500, 0],
  ['40', 'Lưu chuyển tiền thuần từ hoạt động tài chính', -600, -450, 0],
  ['50', 'Lưu chuyển tiền thuần trong năm', 100, 50, 0],
  ['60', 'Tiền và tương đương tiền đầu năm', 400, 350],
  ['61', 'Ảnh hưởng của thay đổi tỷ giá', 0, 0],
  ['70', 'Tiền và tương đương tiền cuối năm', 500, 400, 0],
];

export function buildFixture(): ExtractedData {
  return {
    companyName: 'Công ty Mẫu (dữ liệu giả lập)',
    unit: 'triệu VND',
    dynamicSheets: [
      { sheetName: 'Bảng cân đối kế toán', sheetType: 'balance_sheet', headers: ['Chỉ tiêu', '31/12/2025', '01/01/2025'], rows: rowsWithCodeField(BS_LINES) },
      { sheetName: 'Báo cáo kết quả hoạt động kinh doanh', headers: ['Chỉ tiêu', 'Mã số', 'Thuyết minh', 'Năm 2025', 'Năm 2024'], rows: rowsWithCodeColumn(IS_LINES) },
      { sheetName: 'Báo cáo lưu chuyển tiền tệ', sheetType: 'cash_flow', headers: ['Chỉ tiêu', 'Năm 2025', 'Năm 2024'], rows: rowsWithCodeField(CF_LINES) },
    ],
  };
}
