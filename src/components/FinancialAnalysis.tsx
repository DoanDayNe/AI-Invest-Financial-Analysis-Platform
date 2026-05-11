import { useState } from 'react';
import { UploadCloud, FileText, Loader2, AlertCircle, CheckCircle2, BarChart3, Edit3, ArrowLeft, RefreshCw, FileSpreadsheet, Download } from 'lucide-react';
import { GoogleGenAI, Type } from '@google/genai';
import Markdown from 'react-markdown';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';

type AppState = 'upload' | 'verification' | 'result';

type DynamicSheet = {
  sheetName: string;
  headers: string[];
  rows: { indentLevel: number; cells: string[] }[];
};

type ExtractedData = {
  companyName: string;
  dynamicSheets: DynamicSheet[];
  summaryCharts?: any;
};

export default function FinancialAnalysis() {
  const [appState, setAppState] = useState<AppState>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [base64File, setBase64File] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Data State
  const [extractedData, setExtractedData] = useState<ExtractedData | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [notesSummary, setNotesSummary] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [activeTab, setActiveTab] = useState(0);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selectedFile = e.target.files[0];
      setFile(selectedFile);
      setResult(null);
      setError(null);
      setExtractedData(null);
      setAppState('upload');
      setActiveTab(0);
      
      const reader = new FileReader();
      reader.onload = () => {
        const res = reader.result as string;
        setBase64File(res.split(',')[1]);
      };
      reader.readAsDataURL(selectedFile);
    }
  };

  const handleExtractData = async (userFeedback: string = "") => {
    if (!file) return;
    
    setIsProcessing(true);
    setError(null);
    if (!userFeedback) setNotesSummary(null);
    
    try {
      let imagesToExtract: { inlineData: { data: string, mimeType: string } }[] = [];
      let extractedNotesText = "";

      if (file.type === 'application/pdf') {
        const { processFinancialPDF } = await import('../utils/pdfParser');
        const pdfData = await processFinancialPDF(file);
        
        if (pdfData.isFallback) {
          imagesToExtract = [{ inlineData: { data: base64File, mimeType: 'application/pdf' } }];
          extractedNotesText = "";
        } else {
          imagesToExtract = pdfData.tableImages.map(base64 => ({
            inlineData: { data: base64, mimeType: 'image/png' }
          }));
          extractedNotesText = pdfData.notesText;
        }
      } else if (base64File) {
        imagesToExtract = [{ inlineData: { data: base64File, mimeType: file.type } }];
      }

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      let prompt = `Bạn là một hệ thống trích xuất dữ liệu tài chính chính xác tuyệt đối. 
Nhiệm vụ của bạn là đọc hình ảnh/tài liệu báo cáo tài chính và trích xuất số liệu thành bảng biểu JSON.
Mỗi công ty có cấu trúc báo cáo riêng.
YÊU CẦU QUAN TRỌNG:
1. Bóc tách "companyName" (Tên công ty).
2. Hãy "clone" y hệt báo cáo tài chính trong ảnh thành mảng \`dynamicSheets\`.
3. TUYỆT ĐỐI BỎ QUA cột "Thuyết minh" và "Mã số". Cột "Chỉ tiêu" chỉ chứa tên khoản mục, KHÔNG được chứa các công thức mã số như (100 = 110 + 120 + 130). Ví dụ: Thay vì "Tài sản ngắn hạn (100 = 110 + 120)", chỉ ghi "Tài sản ngắn hạn". Lược bỏ toàn bộ đoạn công thức trong ngoặc đó đi.
4. PHÂN CẤP CẤU TRÚC (indentLevel): Cực kỳ quan trọng để giao diện hiển thị đúng. Gán \`indentLevel\` (0, 1, hoặc 2) dựa trên quy tắc sau:
   - Báo cáo Kết quả Kinh doanh: CHỈ gán Cấp 0 (in đậm) cho các mốc lợi nhuận chính (VD: Doanh thu thuần, Lợi nhuận gộp, Lợi nhuận thuần từ HĐKD, Tổng LN trước thuế, Lợi nhuận sau thuế). Các khoản mục chi tiết (Doanh thu bán hàng, Giá vốn, Chi phí tài chính, Chi phí bán hàng, Chi phí quản lý...) BẮT BUỘC gán Cấp 1 hoặc 2.
   - Bảng Cân đối kế toán: Cấp 0 cho TÀI SẢN NGẮN HẠN, DÀI HẠN, NỢ PHẢI TRẢ, VỐN CSH. Cấp 1 cho mục con (Tiền và các khoản tương đương tiền), Cấp 2 cho chi tiết (Tiền).
   - Báo cáo Lưu chuyển Tiền tệ: CHỈ gán Cấp 0 cho 4 dòng cốt lõi: "Lưu chuyển tiền thuần từ hoạt động kinh doanh", "...từ hoạt động đầu tư", "...từ hoạt động tài chính", và BẮT BUỘC gán Cấp 0 cho dòng "Lưu chuyển tiền thuần trong năm/kỳ" để tách rời phần tổng kết cuối bảng. Các dòng thu/chi chi tiết bên trong BẮT BUỘC gán Cấp 1 hoặc 2.
5. ĐỊNH DẠNG SỐ LIỆU TẠI DYNAMIC SHEETS: MỌI CON SỐ BẮT BUỘC PHẢI DÙNG DẤU CHẤM (.) ĐỂ PHÂN CÁCH HÀNG NGHÌN. Ví dụ: Phải xuất "9.000.000.000", tuyệt đối KHÔNG xuất "9000000000" hay "9 000 000 000". Nếu là số âm thì để trong ngoặc đơn "(9.000.000.000)".
6. BẢNG CHỈ SỐ TÀI CHÍNH: HÃY TỰ ĐỘNG TÍNH TOÁN và sinh thêm một bảng thứ 4 có tên 'Chỉ số Tài chính' gồm các chỉ số quan trọng (Thanh toán, Hiệu suất, Sinh lời, Đòn bẩy) dựa trên dữ liệu bạn vừa bóc tách.
7. BẢNG TÓM TẮT CHART (summaryCharts): Bóc tách các chỉ số cốt lõi vào \`summaryCharts\` để vẽ biểu đồ. Nếu thiếu, gán null hoặc 0. ĐƠN VỊ CỦA CÁC SỐ TRONG SUMMARY CHARTS BẮT BUỘC LÀ TỶ VNĐ. Ví dụ: Nếu doanh thu là 9.000.000.000 VNĐ, thì xuất số 9. Nếu là 9.500.000.000 thì xuất 9.5. TUYỆT ĐỐI KHÔNG xuất 9000000000.`;

      if (userFeedback) {
        prompt += `\n\nCHÚ Ý! Người dùng đã phản hồi lỗi trong lần trích xuất trước: "${userFeedback}". Hãy đọc kỹ lại báo cáo và sửa sai theo phản hồi này.`;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            parts: [
              ...imagesToExtract,
              { text: prompt }
            ]
          }
        ],
        config: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              companyName: { type: Type.STRING, description: "Tên đầy đủ của công ty được phân tích" },
              dynamicSheets: {
                type: Type.ARRAY,
                description: "Danh sách các bảng biểu lấy từ báo cáo tài chính gốc (Bỏ qua Thuyết minh).",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sheetName: { type: Type.STRING, description: "Tên bảng (VD: Báo cáo Kết quả Kinh doanh)" },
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
                          cells: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Các ô trong dòng, tương ứng với headers." }
                        },
                        required: ["indentLevel", "cells"]
                      }
                    }
                  },
                  required: ["sheetName", "headers", "rows"]
                }
              },
              summaryCharts: {
                type: Type.OBJECT,
                description: "Dữ liệu tóm tắt CHỈ để vẽ biểu đồ (mapping từ báo cáo sang form chuẩn).",
                properties: {
                  revenueProfit: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        period: { type: Type.STRING },
                        revenue: { type: Type.NUMBER },
                        profit: { type: Type.NUMBER }
                      },
                      required: ["period", "revenue", "profit"]
                    }
                  },
                  assets: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        period: { type: Type.STRING },
                        shortTerm: { type: Type.NUMBER },
                        longTerm: { type: Type.NUMBER }
                      },
                      required: ["period", "shortTerm", "longTerm"]
                    }
                  },
                  liabilitiesAndEquity: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        period: { type: Type.STRING },
                        liabilities: { type: Type.NUMBER },
                        equity: { type: Type.NUMBER }
                      },
                      required: ["period", "liabilities", "equity"]
                    }
                  },
                  cashFlow: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        period: { type: Type.STRING },
                        cfo: { type: Type.NUMBER },
                        cfi: { type: Type.NUMBER },
                        cff: { type: Type.NUMBER }
                      },
                      required: ["period", "cfo", "cfi", "cff"]
                    }
                  }
                }
              }
            },
            required: ["dynamicSheets"]
          }
        }
      });

      const parsedResponse = JSON.parse(response.text || '{}');
      if (parsedResponse.dynamicSheets && parsedResponse.dynamicSheets.length > 0) {
        setExtractedData(parsedResponse);

        if (!userFeedback) {
          const notesPromptBase = `Bạn là Chuyên gia Kiểm toán & Phân tích Tài chính cấp cao.
Nhiệm vụ: Đọc kỹ Thuyết minh Báo cáo tài chính và trích xuất/phân tích các rủi ro trọng yếu theo 6 tiêu chí:
1. Chi tiết các khoản mục trọng yếu (Phải thu khác, Trả trước, Hàng tồn kho, Chi phí XDCB dở dang, Dự phòng).
2. Chính sách và phương pháp kế toán (Ghi nhận doanh thu, Thay đổi khấu hao).
3. Giao dịch với các bên liên quan (Sân sau, Bán chịu, Cho vay, Mua tài sản giá cao).
4. Cơ cấu nợ vay và Tài sản đảm bảo (Lãi suất, Lịch đáo hạn, Cầm cố bằng cổ phiếu hay dự án).
5. Nghĩa vụ nợ tiềm tàng và Cam kết ngoại bảng (Kiện tụng, Bảo lãnh thanh toán).
6. Báo cáo bộ phận (Doanh thu/Lợi nhuận theo mảng kinh doanh, Cash cow).

YÊU CẦU ĐẦU RA:
- Trình bày dưới dạng Markdown chuyên nghiệp.
- Nhấn mạnh (in đậm) các dấu hiệu rủi ro (Red flags).
- Nếu không có thông tin về một tiêu chí, ghi "Không có thông tin".
- Tuyệt đối không bịa đặt.`;

          let notesContents: any;
          if (extractedNotesText) {
            notesContents = notesPromptBase + `\n\nVĂN BẢN THUYẾT MINH:\n${extractedNotesText.substring(0, 80000)}`;
          } else if (file.type === 'application/pdf') {
            notesContents = [
              { inlineData: { data: base64File, mimeType: 'application/pdf' } },
              { text: notesPromptBase + "\n\n(Dữ liệu là file PDF đính kèm. Hãy tự tìm phần Thuyết minh để đọc và phân tích)." }
            ];
          } else {
            notesContents = [
              { inlineData: { data: base64File, mimeType: file.type } },
              { text: notesPromptBase + "\n\n(Dữ liệu là hình ảnh đính kèm. Hãy đọc các thông tin thuyết minh nếu có trong ảnh)." }
            ];
          }

          try {
            const notesResponse = await ai.models.generateContent({
              model: 'gemini-2.5-flash',
              contents: notesContents
            });
            setNotesSummary(notesResponse.text || null);
          } catch (e) {
            console.error("Notes extraction failed", e);
          }
        }

        setAppState('verification');
        setFeedback("");
      } else {
        throw new Error("Tài liệu của bạn không chứa các Bảng Báo cáo tài chính chuẩn, hoặc file bị mờ/nghiêng khiến AI không thể đọc được.");
      }
    } catch (err: any) {
      console.error('Extraction error:', err);
      setError(err.message || 'Đã xảy ra lỗi khi bóc tách dữ liệu.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerateAnalysis = async () => {
    if (!extractedData) return;
    
    setIsProcessing(true);
    setError(null);
    
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const prompt = `Bạn là một chuyên gia phân tích tài chính xuất sắc. Dưới đây là bảng số liệu tài chính của doanh nghiệp đã được người dùng đối soát chính xác 100%:

\`\`\`json
${JSON.stringify(extractedData.dynamicSheets, null, 2)}
\`\`\`

[TÓM TẮT THUYẾT MINH RỦI RO]:
${notesSummary ? notesSummary : 'Không có dữ liệu thuyết minh'}

**NHIỆM VỤ:**
1. Đọc và hiểu kỹ cấu trúc báo cáo (Ngân hàng, BĐS, hay Sản xuất).
2. Phân tích chi tiết sự biến động của các chỉ số tài chính cốt lõi giữa các năm.
3. Phân tích các RỦI RO tiềm ẩn từ TÓM TẮT THUYẾT MINH (Sân sau, Khấu hao, Tài sản đảm bảo, Nợ tiềm tàng). Đặc biệt ĐỐI CHIẾU số liệu ở Bảng với các rủi ro ở Thuyết minh để vạch trần bản chất.
4. Trình bày bằng Markdown chuyên nghiệp theo cấu trúc: 
   - TỔNG QUAN
   - PHÂN TÍCH CHUYÊN SÂU & RỦI RO TỪ THUYẾT MINH
   - KẾT LUẬN & ĐIỂM NHẤN ĐẦU TƯ.
Không nhắc lại các con số khô khan thành bảng dài, đưa số liệu vào ngữ cảnh phân tích một cách mượt mà.`;

      // Sử dụng gemini-2.5-flash cho khả năng tư duy mới nhất theo yêu cầu
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [ prompt ],
        config: {
          temperature: 0.7,
          tools: [{ googleSearch: {} }],
        }
      });

      setResult(response.text || 'Không thể tạo phân tích.');
      setAppState('result');
    } catch (err: any) {
      console.error('Analysis error:', err);
      setError(err.message || 'Đã xảy ra lỗi khi phân tích.');
    } finally {
      setIsProcessing(false);
    }
  };

  // State update helpers cho Dynamic Sheets
  const updateSheetName = (sheetIdx: number, value: string) => {
    setExtractedData((prev: any) => {
      const newData = { ...prev };
      newData.dynamicSheets[sheetIdx].sheetName = value;
      return newData;
    });
  };

  const updateHeader = (sheetIdx: number, colIdx: number, value: string) => {
    setExtractedData((prev: any) => {
      const newData = { ...prev };
      newData.dynamicSheets[sheetIdx].headers[colIdx] = value;
      return newData;
    });
  };

  const updateCell = (sheetIdx: number, rowIdx: number, colIdx: number, value: string) => {
    setExtractedData((prev: any) => {
      const newData = { ...prev };
      newData.dynamicSheets[sheetIdx].rows[rowIdx].cells[colIdx] = value;
      return newData;
    });
  };

  const exportToExcel = async () => {
    if (!extractedData) return;
    const workbook = new ExcelJS.Workbook();
    
    extractedData.dynamicSheets.forEach(sheet => {
      const worksheet = workbook.addWorksheet(sheet.sheetName.substring(0, 31));
      
      const headerRow = worksheet.addRow(sheet.headers);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      
      sheet.rows.forEach(row => {
        const parsedCells = row.cells.map(cell => {
          if (!cell) return cell;
          let cleanVal = cell.trim();
          let isNegative = false;
          if (cleanVal.startsWith('(') && cleanVal.endsWith(')')) {
            isNegative = true;
            cleanVal = cleanVal.slice(1, -1).trim();
          } else if (cleanVal.startsWith('-')) {
            isNegative = true;
            cleanVal = cleanVal.slice(1).trim();
          }
          if (/^[\d\.]+$/.test(cleanVal) && cleanVal.length > 0 && cleanVal !== '.') {
            const numStr = cleanVal.replace(/\./g, '');
            if (!isNaN(Number(numStr))) {
               const num = parseFloat(numStr);
               return isNegative ? -num : num;
            }
          }
          return cell;
        });

        const xlRow = worksheet.addRow(parsedCells);
        if (row.indentLevel === 0) {
          xlRow.getCell(1).font = { bold: true };
        }
        const firstCell = xlRow.getCell(1);
        if (row.indentLevel > 0) {
          firstCell.alignment = { indent: row.indentLevel };
        }
        
        xlRow.eachCell((cell, colNumber) => {
          if (typeof cell.value === 'number') {
            cell.numFmt = '#,##0';
          }
        });
      });
      
      worksheet.columns.forEach((column, i) => {
        let maxLength = 0;
        column.eachCell?.({ includeEmpty: true }, function (cell) {
          var columnLength = cell.value ? cell.value.toString().length : 10;
          if (columnLength > maxLength) maxLength = columnLength;
        });
        column.width = i === 0 ? Math.max(30, maxLength + 5) : Math.max(15, maxLength + 2);
      });
    });

    const safeCompanyName = extractedData.companyName 
      ? extractedData.companyName.replace(/[^a-z0-9A-Z]/gi, '_').replace(/_+/g, '_') 
      : 'Doanh_Nghiep';
    const fileName = `${safeCompanyName}_BCTC.xlsx`;
    
    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer]), fileName);
  };

  return (
    <div className="max-w-5xl mx-auto">
      {/* Header */}
      <div className="mb-8">
        <h2 className="text-3xl font-bold text-slate-900 mb-3">Phân tích Báo cáo Tài chính</h2>
        <p className="text-slate-600 leading-relaxed">
          Kiến trúc Dynamic Sheets: Tự động thích ứng với cấu trúc báo cáo của mọi ngành nghề. Sau khi bạn đối soát, hệ thống sẽ chuyển sang AI Phân tích (Gemini 2.5 Flash).
        </p>
      </div>

      {error && (
        <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-xl border border-red-100 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-sm leading-relaxed">{error}</p>
        </div>
      )}

      {/* STATE 1: UPLOAD */}
      {appState === 'upload' && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 mb-8 animate-in fade-in slide-in-from-bottom-4">
          <div className="flex flex-col items-center justify-center w-full">
            <div className="relative flex flex-col items-center justify-center w-full h-64 border-2 border-slate-300 border-dashed rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors">
              <input 
                id="dropzone-file" 
                type="file" 
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
                onChange={handleFileChange} 
                accept="application/pdf,image/*" 
              />
              <div className="flex flex-col items-center justify-center pt-5 pb-6 pointer-events-none">
                <UploadCloud className="w-12 h-12 text-slate-400 mb-4" />
                <p className="mb-2 text-sm text-slate-600">
                  <span className="font-semibold text-indigo-600">Nhấn để tải lên</span> hoặc kéo thả file vào đây
                </p>
                <p className="text-xs text-slate-500">Hỗ trợ định dạng PDF, Hình ảnh (PNG, JPG)</p>
              </div>
            </div>
          </div>

          {file && (
            <div className="mt-6 flex items-center justify-between p-4 bg-indigo-50/50 rounded-xl border border-indigo-100">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-white rounded-lg border border-indigo-100 flex items-center justify-center shrink-0">
                  <FileText className="w-6 h-6 text-indigo-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-900 line-clamp-1">{file.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                </div>
              </div>
              <button
                onClick={() => handleExtractData()}
                disabled={isProcessing}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
              >
                {isProcessing ? (
                  <><Loader2 className="w-5 h-5 animate-spin" /> Đang bóc tách...</>
                ) : (
                  '1. Bóc tách dữ liệu'
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* STATE 2: VERIFICATION (DYNAMIC EDITABLE SHEETS) */}
      {appState === 'verification' && extractedData && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 mb-8 animate-in fade-in slide-in-from-bottom-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-amber-100 rounded-full flex items-center justify-center shrink-0">
                <Edit3 className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">Kiểm chứng Bảng biểu: {extractedData.companyName || 'Không rõ tên công ty'}</h3>
                <p className="text-sm text-slate-500">Hệ thống đã tự động bôi đậm các đề mục lớn. Bạn có thể tự do sửa dữ liệu từng ô.</p>
              </div>
            </div>
            
            <button 
              onClick={exportToExcel}
              className="px-4 py-2 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-medium rounded-lg transition-colors flex items-center gap-2 border border-emerald-200"
            >
              <Download className="w-4 h-4" /> Xuất File Excel
            </button>
          </div>

          <div className="space-y-6">
            {/* Tabs */}
            <div className="flex overflow-x-auto gap-2 pb-2">
              {extractedData.dynamicSheets.map((sheet, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveTab(idx)}
                  className={`px-4 py-2.5 rounded-t-lg font-medium whitespace-nowrap transition-colors border-b-2 ${
                    activeTab === idx 
                      ? 'bg-indigo-50/50 text-indigo-700 border-indigo-600' 
                      : 'text-slate-600 border-transparent hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {sheet.sheetName}
                </button>
              ))}
              {notesSummary && (
                <button
                  onClick={() => setActiveTab(extractedData.dynamicSheets.length)}
                  className={`px-4 py-2.5 rounded-t-lg font-medium whitespace-nowrap transition-colors border-b-2 flex items-center gap-2 ${
                    activeTab === extractedData.dynamicSheets.length 
                      ? 'bg-amber-50/50 text-amber-700 border-amber-500' 
                      : 'text-amber-600 border-transparent hover:bg-amber-50 hover:text-amber-800'
                  }`}
                >
                  <AlertCircle className="w-4 h-4" /> Thuyết minh (AI)
                </button>
              )}
            </div>

            {/* Active Tab Content */}
            {activeTab === extractedData.dynamicSheets.length && notesSummary ? (
              <div className="bg-white rounded-xl border border-amber-200 p-8 shadow-sm overflow-y-auto max-h-[600px] animate-in fade-in prose prose-slate max-w-none prose-h2:text-amber-800 prose-h3:text-amber-700 prose-strong:text-slate-800">
                <Markdown>{notesSummary}</Markdown>
              </div>
            ) : extractedData.dynamicSheets[activeTab] && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl bg-slate-50 p-1 animate-in fade-in">
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-4">
                    <FileSpreadsheet className="w-5 h-5 text-indigo-500" />
                    <input 
                      type="text"
                      value={extractedData.dynamicSheets[activeTab].sheetName}
                      onChange={(e) => updateSheetName(activeTab, e.target.value)}
                      className="font-bold text-slate-800 text-lg flex-1 bg-transparent border-b border-transparent focus:border-indigo-300 outline-none px-1"
                    />
                  </div>
                  
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left text-slate-600 min-w-max">
                      <thead className="text-xs text-slate-700 bg-slate-100 border-y border-slate-200">
                        <tr>
                          {extractedData.dynamicSheets[activeTab].headers.map((header, colIdx) => (
                            <th key={colIdx} className="p-0 border-r border-slate-200 last:border-r-0">
                              <input 
                                type="text"
                                value={header}
                                onChange={(e) => updateHeader(activeTab, colIdx, e.target.value)}
                                className="w-full bg-transparent px-4 py-3 outline-none font-semibold uppercase focus:bg-indigo-50 transition-colors"
                              />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {extractedData.dynamicSheets[activeTab].rows.map((row, rowIdx) => (
                          <tr key={rowIdx} className={`border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors ${row.indentLevel === 0 ? 'bg-slate-50/80' : ''}`}>
                            {row.cells.map((cell, colIdx) => (
                              <td key={colIdx} className="p-0 border-r border-slate-100 last:border-r-0">
                                <input 
                                  type="text"
                                  value={cell}
                                  onChange={(e) => updateCell(activeTab, rowIdx, colIdx, e.target.value)}
                                  className={`w-full bg-transparent py-2.5 outline-none focus:bg-indigo-50 transition-colors ${
                                    colIdx === 0 && row.indentLevel === 0 
                                      ? 'font-bold text-slate-900 text-[15px]' 
                                      : colIdx === 0 && row.indentLevel === 1
                                        ? 'font-medium text-slate-700'
                                        : 'text-slate-700'
                                  }`}
                                  style={{ paddingLeft: colIdx === 0 ? `${row.indentLevel * 1.5 + 1}rem` : '1rem', paddingRight: '1rem' }}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-8 bg-slate-50 p-6 rounded-xl border border-slate-200">
            <h4 className="font-medium text-slate-800 mb-3">AI có bị lóa hay đọc nhầm bảng nào không?</h4>
            <div className="flex gap-3">
              <input 
                type="text" 
                placeholder="VD: Nhờ AI đọc thêm cột Dòng tiền bị thiếu..." 
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                className="flex-1 border border-slate-300 rounded-lg px-4 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
              />
              <button 
                onClick={() => handleExtractData(feedback)}
                disabled={isProcessing}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 font-medium rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                Chạy lại AI
              </button>
            </div>
          </div>

          <div className="mt-8 flex items-center justify-between pt-6 border-t border-slate-100">
            <button 
              onClick={() => { setAppState('upload'); setExtractedData(null); }}
              className="px-5 py-2.5 text-slate-600 hover:bg-slate-100 font-medium rounded-lg transition-colors flex items-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" /> Chọn file khác
            </button>
            <button 
              onClick={handleGenerateAnalysis}
              disabled={isProcessing}
              className="px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-sm transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {isProcessing ? <><Loader2 className="w-5 h-5 animate-spin" /> Đang phân tích...</> : '2. Suy luận bằng Gemini 2.5 Flash'}
            </button>
          </div>
        </div>
      )}

      {/* STATE 3: ANALYSIS RESULT */}
      {appState === 'result' && extractedData && (
        <div className="animate-in fade-in slide-in-from-bottom-4">
          <div className="flex items-center justify-between mb-6">
            <button 
              onClick={() => setAppState('verification')}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 font-medium rounded-lg transition-colors flex items-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" /> Quay lại xem Bảng tính Động
            </button>
          </div>

          {/* Biểu đồ rendering (Re-used - Tùy chọn nếu AI extract được) */}
          {extractedData.summaryCharts && Object.keys(extractedData.summaryCharts).length > 0 && (
            <div className="mb-8 space-y-6">
              <div className="flex items-center gap-2 mb-4">
                <BarChart3 className="w-6 h-6 text-indigo-600" />
                <h3 className="text-xl font-bold text-slate-900">Trực quan hóa Dữ liệu Cốt lõi</h3>
              </div>
              
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {extractedData.summaryCharts.revenueProfit && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Doanh thu & Lợi nhuận (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={extractedData.summaryCharts.revenueProfit} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar yAxisId="left" dataKey="revenue" name="Doanh thu" fill="#4f46e5" radius={[4, 4, 0, 0]} maxBarSize={50} />
                          <Bar yAxisId="right" dataKey="profit" name="Lợi nhuận" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={50} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {extractedData.summaryCharts.cashFlow && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Lưu chuyển tiền tệ (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={extractedData.summaryCharts.cashFlow} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar dataKey="cfo" name="HĐ Kinh doanh" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
                          <Bar dataKey="cfi" name="HĐ Đầu tư" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={40} />
                          <Bar dataKey="cff" name="HĐ Tài chính" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={40} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
                
                {extractedData.summaryCharts.assets && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Cơ cấu Tài sản (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={extractedData.summaryCharts.assets} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar dataKey="shortTerm" name="Tài sản ngắn hạn" stackId="a" fill="#6366f1" maxBarSize={60} />
                          <Bar dataKey="longTerm" name="Tài sản dài hạn" stackId="a" fill="#a5b4fc" radius={[4, 4, 0, 0]} maxBarSize={60} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {extractedData.summaryCharts.liabilitiesAndEquity && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Cơ cấu Nguồn vốn (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={extractedData.summaryCharts.liabilitiesAndEquity} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar dataKey="liabilities" name="Nợ phải trả" stackId="a" fill="#ef4444" maxBarSize={60} />
                          <Bar dataKey="equity" name="Vốn chủ sở hữu" stackId="a" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={60} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {result && (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 mb-12">
              <div className="flex items-center gap-3 mb-8 pb-6 border-b border-slate-100">
                <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-slate-900">Kết quả Phân tích Chuyên sâu</h3>
                  <p className="text-sm text-slate-500">Được lập luận bởi Gemini 2.5 Flash dựa trên số liệu bạn đã kiểm chứng</p>
                </div>
              </div>
              <div className="prose prose-slate prose-indigo max-w-none prose-headings:font-bold prose-h1:text-2xl prose-h2:text-xl prose-h3:text-lg prose-p:leading-relaxed prose-a:text-indigo-600 hover:prose-a:text-indigo-700 prose-li:marker:text-indigo-500">
                <Markdown
                  components={{
                    h2: ({node, ...props}) => <h2 className="text-2xl font-bold text-indigo-900 mt-8 mb-4 border-b pb-2 border-indigo-100" {...props} />,
                    h3: ({node, ...props}) => <h3 className="text-xl font-bold text-indigo-900 mt-8 mb-4 border-b pb-2 border-indigo-100" {...props} />,
                    p: ({node, ...props}) => <p className="mb-4 text-slate-700 leading-relaxed" {...props} />,
                    ul: ({node, ...props}) => <ul className="list-disc pl-6 mb-4 space-y-2 text-slate-700" {...props} />,
                    li: ({node, ...props}) => <li className="pl-1" {...props} />,
                    strong: ({node, ...props}) => <strong className="font-semibold text-slate-900" {...props} />,
                  }}
                >
                  {result
                    .replace(/<br\s*\/?>/gi, '\n')
                    .replace(/\\n/g, '\n')
                    .replace(/^(PHẦN \d+.*)$/gm, '### $1')
                    .replace(/^### ### /gm, '### ')
                    .replace(/^(\d+\.\s.*?):?/gm, '\n\n**$1:**\n\n')
                    .replace(/\n([-*+]\s)(.*?):/g, '\n$1**$2:**')
                    .replace(/\n([-*+]\s)/g, '\n\n$1')
                    .replace(/\n{3,}/g, '\n\n')}
                </Markdown>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}


