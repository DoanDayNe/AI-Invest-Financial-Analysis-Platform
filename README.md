<div align="center">
  <img src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" alt="AI Invest Banner" width="1200" height="475" />
  <h1>🤖 AI Invest - Financial Statements Analysis</h1>
  <p><i>Hệ thống tự động hóa quá trình Phân tích Báo cáo Tài chính bằng sức mạnh của AI.</i></p>
</div>

---

## 💡 Giới thiệu (Overview)

**AI Invest** là một nền tảng Web thông minh cung cấp tính năng **Financial Statements Analysis** nhằm tự động hóa hoàn toàn quy trình bóc tách và phân tích dữ liệu tài chính doanh nghiệp. Hệ thống giải quyết bài toán nan giải trong ngành đầu tư: chuyển đổi hàng giờ đồng hồ đọc tài liệu thủ công thành một quy trình tinh gọn chỉ mất chưa tới 1 phút.

Được xây dựng dựa trên kiến trúc **"Two-Brain AI" (2 luồng AI độc lập)**, kết hợp sức mạnh của **Google Gemini (3.6 Flash, dự phòng 4 Hydrogen)** và thuật toán tiền xử lý cục bộ (Local PDF Parsing), ứng dụng không chỉ bóc tách số liệu xuất sắc mà còn hỗ trợ đắc lực trong việc rà soát rủi ro tài chính chuyên sâu.

## ✨ Tính năng Nổi bật (Key Features)

- 📄 **Hybrid PDF Parsing:** Chấp mọi định dạng từ PDF Text chuẩn (sử dụng Heuristics cắt chính xác 3 trang bảng biểu giúp giảm 98% token) cho đến PDF bản Scan đóng dấu (Native OCR Fallback).
- 📊 **Dynamic Sheets:** T tự động nhận diện cấu trúc báo cáo của từng công ty, lọc bỏ mã số rườm rà, chuẩn hóa định dạng số kế toán Việt Nam (`9.000.000.000`), cho phép chỉnh sửa trực tiếp trên giao diện.
- 🕵️ **Phân tích Rủi ro Thuyết minh:** Không chỉ đọc số, luồng AI chuyên sâu sẽ quét phần *Thuyết minh Báo cáo Tài chính* để rà soát 6 nhóm rủi ro trọng yếu (Giao dịch với bên liên quan, thay đổi chính sách kế toán, nợ tiềm tàng, v.v.).
- 📈 **Deep Financial Analysis:** Tự động đối chiếu chéo số liệu Bảng và rủi ro Thuyết minh để đưa ra Báo cáo suy luận chiến lược đầu tư. Trực quan hóa dữ liệu bằng biểu đồ Recharts.
- 📥 **Export to Excel:** Xuất dữ liệu đã làm sạch sang định dạng `.xlsx` với chuẩn Number của Excel để người dùng thực hiện tính toán tài chính chuyên sâu.

## 🚀 Cài đặt & Chạy ứng dụng (Getting Started)

**Yêu cầu hệ thống:** `Node.js` phiên bản mới nhất.

1. **Clone repository này về máy:**
   ```bash
   git clone https://github.com/DoanDayNe/AI-Invest-Financial-Analysis-Platform.git
   ```
2. **Cài đặt các gói phụ thuộc (Dependencies):**
   ```bash
   npm install
   ```
3. **Cấu hình API Key:**
   Tạo một file `.env.local` ở thư mục gốc và dán Google Gemini API Key của bạn vào:
   ```env
   GEMINI_API_KEY=your_api_key_here
   # Optional: override the models chosen in bench/README.md
   # GEMINI_MODEL=gemini-3.6-flash
   # GEMINI_FALLBACK_MODEL=gemini-4-hydrogen
   ```
   The key is only read by the server (`api/generate.ts` on Vercel, a Vite middleware in `npm run dev`); it is never inlined into the browser bundle. On Vercel, set the same variables under Project Settings > Environment Variables.
4. **Khởi chạy máy chủ cục bộ (Run locally):**
   ```bash
   npm run dev
   ```
   Ứng dụng sẽ chạy tại địa chỉ: `http://localhost:3000/`

## 🛠 Công nghệ sử dụng (Tech Stack)

- **Frontend:** React, Tailwind CSS, Lucide Icons
- **Data Visualization:** Recharts
- **PDF & File Processing:** `pdfjs-dist`, `exceljs`, `file-saver`
- **AI Core:** Google Gen AI SDK (Gemini REST API qua serverless function `api/generate.ts`; model chọn theo `bench/README.md`)

---
*Dự án AI Invest được xây dựng nhằm mục đích tối ưu hóa công việc phân tích dữ liệu tài chính cho các nhà đầu tư.*
