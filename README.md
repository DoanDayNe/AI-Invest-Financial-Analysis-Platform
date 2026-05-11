<div align="center">
  <img src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" alt="AI Financial Auditor Banner" width="1200" height="475" />
  <h1>🤖 AI Financial Auditor (Trợ Lý Kiểm Toán Tự Động)</h1>
  <p><i>Phân tích Báo cáo Tài chính tự động hóa 100% bằng sức mạnh của AI.</i></p>
</div>

---

## 💡 Giới thiệu (Overview)

**AI Financial Auditor** là một ứng dụng Web thông minh được thiết kế để tự động hóa hoàn toàn quy trình phân tích Báo cáo Tài chính doanh nghiệp. Hệ thống giải quyết bài toán nan giải trong ngành tài chính: chuyển đổi hàng giờ đồng hồ đọc tài liệu thủ công thành một quy trình tinh gọn chỉ mất chưa tới 1 phút.

Được xây dựng dựa trên kiến trúc **"Two-Brain AI" (2 luồng AI độc lập)**, kết hợp sức mạnh của **Google Gemini 2.5 Flash** và thuật toán tiền xử lý cục bộ (Local PDF Parsing), ứng dụng không chỉ bóc tách số liệu xuất sắc mà còn đóng vai trò như một Kiểm toán viên ảo truy quét rủi ro.

## ✨ Tính năng Nổi bật (Key Features)

- 📄 **Hybrid PDF Parsing:** Chấp mọi định dạng từ PDF Text chuẩn (sử dụng Heuristics cắt chính xác 3 trang bảng biểu giúp giảm 98% token) cho đến PDF bản Scan đóng dấu (Native OCR Fallback).
- 📊 **Dynamic Sheets:** Tự động nhận diện cấu trúc báo cáo của từng công ty, lọc bỏ mã số rườm rà, chuẩn hóa định dạng số kế toán Việt Nam (`9.000.000.000`), cho phép chỉnh sửa trực tiếp trên giao diện.
- 🕵️ **Kẻ Bóc Phốt Thuyết Minh:** Không chỉ đọc số, AI sẽ quét phần *Thuyết minh Báo cáo Tài chính* để truy vết 6 nhóm rủi ro trọng yếu (Giao dịch sân sau, thủ thuật khấu hao, nợ tiềm tàng, v.v.).
- 📈 **Deep Financial Analysis:** AI tự động đối chiếu chéo số liệu Bảng và rủi ro Thuyết minh để đưa ra Báo cáo suy luận chiến lược đầu tư. Trực quan hóa dữ liệu bằng biểu đồ Recharts.
- 📥 **Export to Excel:** Xuất dữ liệu đã làm sạch sang định dạng `.xlsx` với chuẩn Number của Excel để người dùng thực hiện tính toán chuyên sâu.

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
   ```
4. **Khởi chạy máy chủ cục bộ (Run locally):**
   ```bash
   npm run dev
   ```
   Ứng dụng sẽ chạy tại địa chỉ: `http://localhost:3000/`

## 🛠 Công nghệ sử dụng (Tech Stack)

- **Frontend:** React, Tailwind CSS, Lucide Icons
- **Data Visualization:** Recharts
- **PDF & File Processing:** `pdfjs-dist`, `exceljs`, `file-saver`
- **AI Core:** Google Gen AI SDK (`@google/genai` - Gemini 2.5 Flash)

---
*Dự án được xây dựng nhằm mục đích phi thương mại, giúp tối ưu hóa công việc phân tích dữ liệu tài chính.*
