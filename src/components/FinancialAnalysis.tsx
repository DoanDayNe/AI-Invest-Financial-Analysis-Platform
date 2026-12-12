import { useEffect, useMemo, useState } from 'react';
import { UploadCloud, FileText, Loader2, AlertCircle, CheckCircle2, BarChart3, Edit3, ArrowLeft, RefreshCw, FileSpreadsheet, Download, ShieldCheck, ShieldAlert, Calculator, Flag, Scale } from 'lucide-react';
import { generate } from '../lib/gemini';
import { checkCommentary, type CommentaryCheck } from '../finance/commentaryCheck';
import { EXTRACTION_SCHEMA, FACTS_SCHEMA, INDUSTRIES, LENS_LABEL, SCOPE_LABEL, buildAnalysisPrompt, buildExtractPrompt, buildFactsPrompt, buildNotesPrompt, emptyContext, splitPromptSources, getIndustry, normalizeProfile, type BusinessProfile, type CompanyContext, type Lens } from '../finance/prompts';
import { mapStatements } from '../finance/mapper';
import { runChecks, summarizeChecks } from '../finance/checks';
import { buildChartData, computeRatios, formatRatio } from '../finance/ratios';
import { computeScores, type ScoreResult, type ScoreTone } from '../finance/scores';
import { buildInsights } from '../finance/insights';
import { AMOUNT_KEYS, AMOUNT_LABELS, computeRedFlags, formatFlagValue, normalizeFacts, type FootnoteFacts } from '../finance/footnotes';
import type { ExtractedData } from '../finance/types';
import { BENCHMARK_METRICS, POSITION_LABEL, SIMILAR_BAND, compareToIndustry, compareToValues, emptyBenchmark, validateBenchmark, type IndustryBenchmark } from '../finance/benchmarks';
import committedBenchmarks from '../finance/benchmarks/industry.json';
import committedPeers from '../finance/benchmarks/peers.json';
import { NSO, compareToNso } from '../finance/nso';
import { MIN_PEERS, buildSnapshot, industries, peerStats, type PeerSnapshot } from '../finance/peers';

const BENCHMARK_STORAGE_KEY = 'ai-invest.industry-benchmarks.v1';
const PEER_STORAGE_KEY = 'ai-invest.peer-snapshots.v1';
const loadLocal = <T,>(key: string): T[] => {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
};
const POSITION_CLASS = { better: 'bg-emerald-50 text-emerald-700', worse: 'bg-red-50 text-red-700', similar: 'bg-slate-100 text-slate-600', na: 'bg-slate-100 text-slate-400' } as const;
import Markdown from 'react-markdown';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import ExcelJS from 'exceljs';
import Stepper, { type Step } from './ui/Stepper';
import Overview from './result/Overview';
import { saveAs } from 'file-saver';

type AppState = 'upload' | 'verification' | 'result';

// Tab keys: `sheet-<index>`, 'ratios', 'scores', 'industry', 'flags', 'checks', 'notes'
type TabKey = string;
type ResultTab = 'overview' | 'ratios' | 'scores' | 'industry' | 'notes';

const TAB_ON = 'bg-brand-50/50 text-brand-700 border-brand-600';
const TAB_OFF = 'text-slate-600 border-transparent hover:bg-slate-50 hover:text-slate-900';
const tabClass = (on: boolean) => `px-4 py-2.5 rounded-t-lg font-medium whitespace-nowrap transition-colors border-b-2 flex items-center gap-2 ${on ? TAB_ON : TAB_OFF}`;

const TONE_CLASS: Record<ScoreTone, string> = {
  good: 'bg-emerald-50 text-emerald-700',
  watch: 'bg-amber-50 text-amber-700',
  bad: 'bg-red-50 text-red-700',
  na: 'bg-slate-100 text-slate-500',
};

function formatScore(sc: ScoreResult): string {
  if (sc.value === null) return 'N/A';
  if (sc.unit === '%') return `${(sc.value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
  if (sc.unit === 'x') return `${sc.value.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}x`;
  return sc.value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

const STMT_SHEET_LABEL: Record<string, string> = { bs: 'CĐKT', is: 'KQKD', cf: 'LCTT' };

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
  const [footnoteFacts, setFootnoteFacts] = useState<FootnoteFacts | null>(null);
  const [preAuditNpat, setPreAuditNpat] = useState('');
  // Industry averages typed by the user (kept in this browser) plus any committed to the repo.
  const [localBenchmarks, setLocalBenchmarks] = useState<IndustryBenchmark[]>(() => loadLocal(BENCHMARK_STORAGE_KEY));
  // Peer companies saved from this app, for the self-computed industry median.
  const [localPeers, setLocalPeers] = useState<PeerSnapshot[]>(() => loadLocal(PEER_STORAGE_KEY));
  useEffect(() => {
    localStorage.setItem(PEER_STORAGE_KEY, JSON.stringify(localPeers));
  }, [localPeers]);
  const allPeers = useMemo(() => [...(committedPeers as PeerSnapshot[]), ...localPeers], [localPeers]);
  const [nsoSector, setNsoSector] = useState('CẢ NƯỚC');
  const [peerForm, setPeerForm] = useState({ ticker: '', industry: '', reportNote: '' });
  useEffect(() => {
    localStorage.setItem(BENCHMARK_STORAGE_KEY, JSON.stringify(localBenchmarks));
  }, [localBenchmarks]);
  const benchmarks = useMemo(() => [...(committedBenchmarks as IndustryBenchmark[]), ...localBenchmarks], [localBenchmarks]);
  /** 'peer:<industry>' for the self-computed median, 'src:<index>' for a sourced dataset. */
  const [benchmarkKey, setBenchmarkKey] = useState('');
  const [draftBenchmark, setDraftBenchmark] = useState<IndustryBenchmark>(emptyBenchmark);
  const [benchmarkErrors, setBenchmarkErrors] = useState<string[]>([]);
  const [feedback, setFeedback] = useState("");
  // Company context sent with every prompt. The user can set ticker, industry and lens before
  // extraction; extraction and the notes fill the rest; the user confirms it before analysis.
  const [ctx, setCtx] = useState<CompanyContext>(emptyContext);
  /** Numbers in the AI analysis checked against the numbers the prompt supplied. */
  const [numberCheck, setNumberCheck] = useState<CommentaryCheck | null>(null);
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [statementForm, setStatementForm] = useState<string>('corporate');
  const [activeTab, setActiveTab] = useState<TabKey>('sheet-0');
  // Step 3 (results computed in code) has its own tabs, separate from the step 2 sheet tabs.
  const [resultTab, setResultTab] = useState<ResultTab>('overview');

  // Deterministic engine: recomputed on every edit, so checks update live.
  const statements = useMemo(() => mapStatements(extractedData), [extractedData]);
  const checks = useMemo(() => runChecks(statements), [statements]);
  const checkSummary = useMemo(() => summarizeChecks(checks), [checks]);
  const failedChecks = useMemo(() => checks.filter((c) => c.status === 'fail'), [checks]);
  const ratios = useMemo(() => computeRatios(statements), [statements]);
  const scores = useMemo(() => computeScores(statements, checks), [statements, checks]);
  const redFlags = useMemo(
    () => (footnoteFacts ? computeRedFlags(statements, { facts: footnoteFacts, preAuditNpat, checks }) : []),
    [statements, footnoteFacts, preAuditNpat, checks],
  );
  const nsoComparison = useMemo(() => compareToNso(statements, nsoSector), [statements, nsoSector]);
  const fmtNso = (v: number | null, unit: '%' | 'x') => (v === null ? 'N/A' : unit === '%' ? `${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} lần`);
  const peerIndustries = useMemo(() => industries(allPeers), [allPeers]);
  const activeKey = benchmarkKey || (peerIndustries[0] ? `peer:${peerIndustries[0]}` : benchmarks.length ? 'src:0' : '');
  const selectedBenchmark = activeKey.startsWith('src:') ? benchmarks[Number(activeKey.slice(4))] ?? null : null;
  const selectedPeerIndustry = activeKey.startsWith('peer:') ? activeKey.slice(5) : null;
  const peerResult = useMemo(
    () => (selectedPeerIndustry ? peerStats(allPeers, selectedPeerIndustry, peerForm.ticker) : null),
    [allPeers, selectedPeerIndustry, peerForm.ticker],
  );
  const comparison = useMemo(() => {
    if (selectedBenchmark) return compareToIndustry(ratios, selectedBenchmark);
    if (peerResult) return compareToValues(ratios, Object.fromEntries(peerResult.stats.map((x) => [x.ratioId, x.median])));
    return [];
  }, [ratios, selectedBenchmark, peerResult]);
  const benchmarkLabel = selectedBenchmark
    ? `Nguồn: ${selectedBenchmark.sourceName}, ${selectedBenchmark.industry}, kỳ ${selectedBenchmark.period}, lấy ngày ${selectedBenchmark.retrievedAt} (${selectedBenchmark.url}). Định nghĩa của nguồn có thể khác công thức của app.`
    : peerResult
      ? `Trung vị app tự tính từ ${peerResult.peers.length} DN ngành "${selectedPeerIndustry}" (${peerResult.peers.map((p) => `${p.ticker} ${p.period}`).join(', ')}), cùng công thức với app; cần tối thiểu ${MIN_PEERS} DN cho mỗi chỉ số.`
      : '';
  const savePeer = () => {
    if (failedChecks.length || !peerForm.ticker.trim() || !peerForm.industry.trim()) return;
    const snap = buildSnapshot(ratios, {
      ticker: peerForm.ticker,
      companyName: statements.companyName,
      industry: peerForm.industry,
      period: ratios[0]?.values[0]?.periodLabel ?? '',
      reportNote: peerForm.reportNote,
    });
    setLocalPeers((xs) => [...xs.filter((x) => !(x.ticker === snap.ticker && x.period === snap.period)), snap]);
  };
  const saveBenchmark = () => {
    const errors = validateBenchmark(draftBenchmark);
    setBenchmarkErrors(errors);
    if (errors.length) return;
    setLocalBenchmarks((xs) => [...xs, draftBenchmark]);
    setBenchmarkKey(`src:${benchmarks.length}`);
    setDraftBenchmark(emptyBenchmark());
  };
  const insights = useMemo(() => buildInsights(statements, ratios, scores, checks), [statements, ratios, scores, checks]);
  const chartData = useMemo(() => buildChartData(statements), [statements]);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [extractionNote, setExtractionNote] = useState<string | null>(null);
  /** `${sheetIndex}:${rowIndex}` of every line that is the target of a failed check. */
  const failedRows = useMemo(() => {
    const set = new Set<string>();
    failedChecks.forEach((c) => {
      if (c.target.sheetIndex !== undefined && c.target.rowIndex !== undefined) set.add(`${c.target.sheetIndex}:${c.target.rowIndex}`);
    });
    return set;
  }, [failedChecks]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selectedFile = e.target.files[0];
      setFile(selectedFile);
      setResult(null);
      setError(null);
      setExtractedData(null);
      setProfile(null);
      setCtx((c) => ({ ...c, companyName: '', principalActivities: '', reportScope: 'unknown' }));
      setAppState('upload');
      setActiveTab('sheet-0');
      
      const reader = new FileReader();
      reader.onload = () => {
        const res = reader.result as string;
        setBase64File(res.split(',')[1]);
      };
      reader.readAsDataURL(selectedFile);
    }
  };


  const industryOptions = INDUSTRIES.map((i) => (
    <option key={i.key} value={i.key}>{i.key === 'other' ? 'Chưa xác định / để AI nhận diện' : i.label}</option>
  ));
  const lensButtons = (
    <div className="flex gap-2">
      {(['investment', 'credit'] as Lens[]).map((l) => (
        <button key={l} type="button" onClick={() => setCtx((c) => ({ ...c, lens: l }))}
          className={`px-3 py-1.5 rounded-lg text-sm border ${ctx.lens === l ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>
          {LENS_LABEL[l]}
        </button>
      ))}
    </div>
  );

  const handleExtractData = async (userFeedback: string = "") => {
    if (!file) return;
    
    setIsProcessing(true);
    setError(null);
    if (!userFeedback) {
      setNotesSummary(null);
      setFootnoteFacts(null);
    }
    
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

      const prompt = buildExtractPrompt(ctx, userFeedback);
      const extractionSchema = EXTRACTION_SCHEMA;
      const parts = [...imagesToExtract, { text: prompt }];
      // Footnote facts + company profile read the whole file, independently of the tables, so they
      // run in parallel with the extraction (only on the first pass, not on a user correction).
      const factsPromise = !userFeedback && base64File
        ? generate('notes_facts', [{ inlineData: { data: base64File, mimeType: file.type || 'application/pdf' } }, { text: buildFactsPrompt(ctx) }], FACTS_SCHEMA)
        : null;
      factsPromise?.catch(() => undefined); // handled below; avoids an unhandled rejection if extraction fails first
      const first = (await generate('extract', parts, extractionSchema)).text;
      let parsedResponse = JSON.parse(first || '{}');

      // Self-check: if any accounting identity fails, get a second reading from the most accurate
      // model and keep whichever reading reconciles better. Costs one extra call only on failure.
      const failCount = (d: any) => runChecks(mapStatements(d)).filter((c) => c.status === 'fail').length;
      const firstFails = parsedResponse.dynamicSheets?.length ? failCount(parsedResponse) : Infinity;
      setExtractionNote(null);
      if (firstFails > 0 && firstFails !== Infinity) {
        try {
          const second = JSON.parse((await generate('extract_second_opinion', parts, extractionSchema)).text || '{}');
          const secondFails = second.dynamicSheets?.length ? failCount(second) : Infinity;
          if (secondFails < firstFails) {
            parsedResponse = second;
            setExtractionNote(`Lần đọc đầu có ${firstFails} đẳng thức lệch; hệ thống đã tự đọc lại bằng mô hình dự phòng và giữ bản có ${secondFails} lệch.`);
          } else {
            setExtractionNote(`Lần đọc đầu có ${firstFails} đẳng thức lệch; lần đọc lại không tốt hơn (${secondFails === Infinity ? 'lỗi' : secondFails} lệch) nên giữ bản đầu. Hãy soát các dòng tô đỏ.`);
          }
        } catch (e) {
          console.error('Second reading failed', e);
        }
      }
      if (parsedResponse.dynamicSheets && parsedResponse.dynamicSheets.length > 0) {
        setExtractedData(parsedResponse);

        if (!userFeedback) {
          // 1) Facts + profile (already running). 2) Merge into the context. 3) Notes review with it.
          let nextCtx: CompanyContext = {
            ...ctx,
            companyName: parsedResponse.companyName || ctx.companyName,
            reportScope: ['consolidated', 'separate'].includes(parsedResponse.reportScope) ? parsedResponse.reportScope : ctx.reportScope,
          };
          setStatementForm(typeof parsedResponse.statementForm === 'string' ? parsedResponse.statementForm : 'corporate');
          if (factsPromise) {
            try {
              const raw = JSON.parse((await factsPromise).text || '{}');
              setFootnoteFacts(normalizeFacts(raw));
              const prof = normalizeProfile(raw.businessProfile);
              setProfile(prof);
              if (prof) {
                nextCtx = {
                  ...nextCtx,
                  // The user's own choice wins; the model's suggestion only fills blanks.
                  ticker: nextCtx.ticker || prof.ticker || '',
                  industry: nextCtx.industry !== 'other' ? nextCtx.industry : prof.industry,
                  principalActivities: prof.principalActivities,
                };
              }
            } catch (e) {
              console.error('Footnote facts extraction failed', e);
            }
          }
          setCtx(nextCtx);

          let notesParts: { text?: string; inlineData?: { data: string; mimeType: string } }[];
          if (extractedNotesText) {
            notesParts = [{ text: buildNotesPrompt(nextCtx, 'text') + `\n\nVĂN BẢN THUYẾT MINH:\n${extractedNotesText.substring(0, 80000)}` }];
          } else {
            notesParts = [
              { inlineData: { data: base64File!, mimeType: file.type || 'application/pdf' } },
              { text: buildNotesPrompt(nextCtx, file.type === 'application/pdf' ? 'pdf' : 'image') },
            ];
          }
          try {
            setNotesSummary((await generate('notes', notesParts)).text || null);
          } catch (e) {
            console.error('Notes extraction failed', e);
          }
        }

        setAppState('verification');
        setActiveTab('sheet-0');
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
      const prompt = buildAnalysisPrompt({
        ctx: { ...ctx, companyName: ctx.companyName || statements.companyName },
        fs: statements,
        ratios,
        scores,
        checks,
        insights,
        nso: { sector: nsoSector, rows: nsoComparison, sourceLine: `${NSO.source.publisher}, ${NSO.source.title}, số liệu năm ${NSO.source.dataYear}` },
        benchmark: { label: benchmarkLabel, rows: comparison },
        redFlags,
        formatFlag: formatFlagValue,
        notesSummary,
      });

      // Model and Google Search grounding are chosen server-side (server/gemini.ts).
      const analysis = await generate('analysis', [{ text: prompt }]);
      const groundingNote = analysis.grounded
        ? ''
        : '\n\n---\n_Lưu ý: lần phân tích này không dùng được Google Search (hết hạn mức miễn phí), nên chỉ dựa trên số liệu báo cáo và kiến thức sẵn có của mô hình._';
      setResult((analysis.text || 'Không thể tạo phân tích.') + groundingNote);
      const src = splitPromptSources(prompt);
      setNumberCheck(analysis.text ? checkCommentary(analysis.text, src.verified, src.unverified) : null);
      setAnalysisError(null);
      setAppState('result');
    } catch (err: any) {
      // The code-computed findings do not depend on Gemini, so the result page still opens.
      console.error('Analysis error:', err);
      setResult(null);
      setAnalysisError(err.message || 'Đã xảy ra lỗi khi gọi AI.');
      setAppState('result');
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

  const updateCode = (sheetIdx: number, rowIdx: number, value: string) => {
    setExtractedData((prev: any) => {
      const newData = { ...prev };
      newData.dynamicSheets[sheetIdx].rows[rowIdx].code = value;
      return newData;
    });
  };

  const exportToExcel = async () => {
    if (!extractedData) return;
    const workbook = new ExcelJS.Workbook();
    
    extractedData.dynamicSheets.forEach(sheet => {
      const worksheet = workbook.addWorksheet(sheet.sheetName.substring(0, 31));
      
      const headerRow = worksheet.addRow(['Mã số', ...sheet.headers]);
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

        const xlRow = worksheet.addRow([row.code || '', ...parsedCells]);
        if (row.indentLevel === 0) {
          xlRow.getCell(2).font = { bold: true };
        }
        const firstCell = xlRow.getCell(2);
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
        column.width = i === 0 ? 8 : i === 1 ? Math.max(30, maxLength + 5) : Math.max(15, maxLength + 2);
      });
    });

    // Code-computed ratios
    const ratioSheet = workbook.addWorksheet('Chỉ số (tính bằng code)');
    const periodLabels = ratios[0]?.values.map((v) => v.periodLabel) ?? [];
    const ratioHeader = ratioSheet.addRow(['Nhóm', 'Chỉ số', 'Công thức', ...periodLabels]);
    ratioHeader.font = { bold: true };
    ratios.forEach((r) => {
      const row = ratioSheet.addRow([r.group, r.name, r.formula, ...r.values.map((v) => v.value)]);
      r.values.forEach((_, i) => {
        const cell = row.getCell(4 + i);
        cell.numFmt = r.unit === '%' ? '0.0%' : r.unit === 'days' ? '0' : r.unit === 'VND' ? '#,##0' : '0.00';
      });
    });
    ratioSheet.columns.forEach((col, i) => { col.width = i === 2 ? 55 : i === 1 ? 32 : 18; });

    // Credit and forensic scores
    const scoreSheet = workbook.addWorksheet('Tín dụng & Forensic');
    scoreSheet.addRow(['Nhóm', 'Điểm', 'Giá trị (kỳ này)', 'Đánh giá', 'Công thức', 'Nguồn', 'Thiếu dữ liệu']).font = { bold: true };
    scores.forEach((sc) => {
      const row = scoreSheet.addRow([sc.group, sc.name, sc.value, sc.zone.label, sc.formula, sc.source, sc.missing.join(', ')]);
      row.getCell(3).numFmt = sc.unit === '%' ? '0.0%' : '0.00';
    });
    scoreSheet.columns.forEach((col, i) => { col.width = [24, 40, 16, 28, 60, 60, 24][i] ?? 18; });

    // Official benchmark (Cục Thống kê)
    {
      const nsoSheet = workbook.addWorksheet('Mốc Cục Thống kê');
      nsoSheet.addRow([`${NSO.source.publisher} | ${NSO.source.title} | số liệu năm ${NSO.source.dataYear} | nhóm: ${nsoSector} | ${NSO.source.url} | lấy ngày ${NSO.source.retrievedAt}`]);
      nsoSheet.addRow(['Chỉ số', 'Công thức (theo định nghĩa của nguồn)', 'Doanh nghiệp', `Nhóm ${NSO.source.dataYear}`, 'Nhóm bình quân 2021-2024', 'Đánh giá', 'Biểu / trang']).font = { bold: true };
      nsoComparison.forEach((c) => nsoSheet.addRow([c.name, c.formula, fmtNso(c.company, c.unit), fmtNso(c.sector, c.unit), fmtNso(c.sectorAvg, c.unit), POSITION_LABEL[c.position], `Biểu ${c.table}, tr. ${c.page}`]));
      nsoSheet.columns.forEach((col, i) => { col.width = [24, 40, 16, 16, 22, 18, 16][i] ?? 18; });
    }

    // Industry comparison
    if (benchmarkLabel) {
      const indSheet = workbook.addWorksheet('So sánh ngành');
      indSheet.addRow([benchmarkLabel]);
      indSheet.addRow(['Chỉ số', 'Công thức của app', 'Doanh nghiệp', 'Trung bình ngành', 'Chênh lệch tương đối', 'Đánh giá (góc nhìn chủ nợ)']).font = { bold: true };
      comparison.forEach((c) => indSheet.addRow([c.name, c.formula, formatRatio(c.company, c.unit), formatRatio(c.industry, c.unit), c.relative === null ? '' : `${(c.relative * 100).toFixed(1)}%`, POSITION_LABEL[c.position]]));
      indSheet.columns.forEach((col, i) => { col.width = [32, 50, 16, 18, 20, 26][i] ?? 18; });
    }

    // Footnote red flags
    if (redFlags.length) {
      const flagSheet = workbook.addWorksheet('Cờ đỏ thuyết minh');
      flagSheet.addRow(['Cờ', 'Giá trị', 'Đánh giá', 'Công thức', 'Căn cứ', 'Nguồn trong báo cáo', 'Thiếu dữ liệu']).font = { bold: true };
      redFlags.forEach((f) => flagSheet.addRow([f.name, formatFlagValue(f), f.inconsistency ?? f.label, f.formula, f.basis, f.evidence.join('; '), f.missing.join(', ')]));
      flagSheet.columns.forEach((col, i) => { col.width = [40, 18, 40, 50, 60, 50, 30][i] ?? 18; });
    }

    // Accounting identity checks
    const checkSheet = workbook.addWorksheet('Kiểm tra kế toán');
    const checkHeader = checkSheet.addRow(['Mã kiểm tra', 'Kỳ', 'Kết quả', 'Đẳng thức', 'Số báo cáo', 'Số tính lại', 'Chênh lệch', 'Ghi chú']);
    checkHeader.font = { bold: true };
    checks.forEach((c) => {
      checkSheet.addRow([
        c.id,
        c.period === 'current' ? 'Kỳ này' : 'Kỳ trước',
        c.status === 'pass' ? 'Khớp' : c.status === 'fail' ? 'LỆCH' : 'Bỏ qua',
        c.formula,
        c.reported ?? null,
        c.computed ?? null,
        c.difference ?? null,
        c.hint || c.reason || (c.assumedZero.length ? `Coi bằng 0: ${c.assumedZero.join(', ')}` : ''),
      ]);
    });
    checkSheet.columns.forEach((col, i) => { col.width = i === 3 ? 60 : i === 7 ? 60 : 14; });

    const safeCompanyName = extractedData.companyName 
      ? extractedData.companyName.replace(/[^a-z0-9A-Z]/gi, '_').replace(/_+/g, '_') 
      : 'Doanh_Nghiep';
    const fileName = `${safeCompanyName}_BCTC.xlsx`;
    
    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer]), fileName);
  };

  const stepIndex = appState === 'upload' ? 0 : appState === 'verification' ? 1 : result ? 3 : 2;
  const steps: Step[] = [
    { label: 'Tải BCTC', status: stepIndex > 0 ? 'done' : 'current' },
    { label: 'Kiểm chứng', status: stepIndex > 1 ? 'done' : stepIndex === 1 ? 'current' : 'todo' },
    { label: 'Kết quả', status: stepIndex > 2 ? 'done' : stepIndex === 2 ? 'current' : 'todo' },
    { label: 'Nhận định AI', status: stepIndex === 3 ? 'current' : 'todo' },
  ];
  // Going back keeps the extracted data; only "Chọn file khác" clears it.
  const goToStep = (i: number) => {
    if (i === 0) return; // re-uploading is done with the "Chọn file khác" button, which clears the data
    if (i === 1) setAppState('verification');
    if (i === 2) setAppState('result');
  };

  return (
    <div>
      {/* App top bar: where am I, which step, is the data sound, export */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-7 min-h-14 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
        <div className="flex items-center gap-2 text-sm text-slate-500 min-w-0">
          <span>Phân tích BCTC</span>
          {extractedData && (
            <>
              <span aria-hidden="true">/</span>
              <span className="text-slate-900 font-medium truncate max-w-[14rem]">{ctx.ticker || extractedData.companyName || 'Doanh nghiệp'}</span>
            </>
          )}
        </div>
        <Stepper steps={steps} onSelect={goToStep} />
        <div className="flex items-center gap-3">
          {extractedData && (
            failedChecks.length ? (
              <span className="flex items-center gap-1.5 text-xs font-semibold text-red-700"><span aria-hidden="true" className="w-2 h-2 rounded-full bg-red-500" />{failedChecks.length} đẳng thức lệch</span>
            ) : (
              <span title="Kiểm tra đẳng thức kế toán chạy lại sau mỗi lần sửa số; chi tiết chỉ hiện khi có dòng lệch." className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"><span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-500" />{checkSummary.pass}/{checkSummary.run} kiểm tra đạt</span>
            )
          )}
          {extractedData && (
            <button onClick={exportToExcel} className="h-9 px-3 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-sm font-medium text-slate-700 flex items-center gap-2">
              <Download className="w-4 h-4" /> Xuất Excel
            </button>
          )}
        </div>
      </div>

      <div className="max-w-[1320px] mx-auto px-7 py-6">
      {appState === 'upload' && (
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900 mb-2">Phân tích Báo cáo Tài chính</h1>
          <p className="text-slate-600 leading-relaxed max-w-3xl">
            AI chỉ đọc số liệu và viết nhận định. Mọi chỉ số tài chính và bước kiểm tra đẳng thức kế toán đều được tính bằng code theo Mã số VAS, nên bạn có thể kiểm chứng từng con số.
          </p>
        </div>
      )}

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
                  <span className="font-semibold text-brand-600">Nhấn để tải lên</span> hoặc kéo thả file vào đây
                </p>
                <p className="text-xs text-slate-500">Hỗ trợ định dạng PDF, Hình ảnh (PNG, JPG)</p>
              </div>
            </div>
          </div>


          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">Mã chứng khoán (không bắt buộc)</span>
              <input value={ctx.ticker} onChange={(e) => setCtx((c) => ({ ...c, ticker: e.target.value.toUpperCase() }))} placeholder="VD: GAS" className="border border-slate-300 rounded-md px-2 py-1.5" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">Ngành</span>
              <select value={ctx.industry} onChange={(e) => setCtx((c) => ({ ...c, industry: e.target.value as CompanyContext['industry'] }))} className="border border-slate-300 rounded-md px-2 py-1.5 bg-white">{industryOptions}</select>
            </label>
            <div className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">Mục đích phân tích</span>
              {lensButtons}
            </div>
            <p className="md:col-span-3 text-xs text-slate-500">Thông tin này được đưa vào mọi câu lệnh gửi AI để AI hiểu doanh nghiệp, ngành và người đọc. Bỏ trống thì AI tự nhận diện từ thuyết minh, bạn xác nhận lại ở bước sau.</p>
          </div>

          {file && (
            <div className="mt-6 flex items-center justify-between p-4 bg-brand-50/50 rounded-xl border border-brand-100">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-white rounded-lg border border-brand-100 flex items-center justify-center shrink-0">
                  <FileText className="w-6 h-6 text-brand-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-900 line-clamp-1">{file.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                </div>
              </div>
              <button
                onClick={() => handleExtractData()}
                disabled={isProcessing}
                className="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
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
                <h3 className="text-xl font-bold text-slate-900">Rà lại số AI đã đọc: {extractedData.companyName || 'Không rõ tên công ty'}</h3>
                <p className="text-sm text-slate-500">Sửa trực tiếp ô nào sai; kiểm tra kế toán chạy lại sau mỗi lần sửa. Chưa có chỉ số nào được tính ở bước này.</p>
              </div>
            </div>
          </div>


          {/* Company context, confirmed by the user before the analysis prompt is built */}
          <div className="mb-6 p-4 rounded-xl border border-brand-200 bg-brand-50/40 text-sm">
            <p className="font-semibold text-brand-900 mb-3">Hồ sơ doanh nghiệp gửi kèm câu lệnh AI (hãy kiểm tra trước khi phân tích)</p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <label className="flex flex-col gap-1 md:col-span-2">
                <span className="text-slate-600">Tên doanh nghiệp</span>
                <input value={ctx.companyName} onChange={(e) => setCtx((c) => ({ ...c, companyName: e.target.value }))} className="border border-slate-300 rounded-md px-2 py-1.5 bg-white" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-600">Mã chứng khoán</span>
                <input value={ctx.ticker} onChange={(e) => setCtx((c) => ({ ...c, ticker: e.target.value.toUpperCase() }))} className="border border-slate-300 rounded-md px-2 py-1.5 bg-white" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-600">Loại báo cáo</span>
                <select value={ctx.reportScope} onChange={(e) => setCtx((c) => ({ ...c, reportScope: e.target.value as CompanyContext['reportScope'] }))} className="border border-slate-300 rounded-md px-2 py-1.5 bg-white">
                  {(['consolidated', 'separate', 'unknown'] as const).map((k) => <option key={k} value={k}>{SCOPE_LABEL[k]}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 md:col-span-2">
                <span className="text-slate-600">Ngành</span>
                <select value={ctx.industry} onChange={(e) => setCtx((c) => ({ ...c, industry: e.target.value as CompanyContext['industry'] }))} className="border border-slate-300 rounded-md px-2 py-1.5 bg-white">{industryOptions}</select>
              </label>
              <div className="flex flex-col gap-1 md:col-span-2">
                <span className="text-slate-600">Mục đích phân tích</span>
                {lensButtons}
              </div>
            </div>
            {profile && (
              <p className="mt-3 text-xs text-slate-600">
                AI gợi ý ngành <b>{getIndustry(profile.industry).label}</b> từ thuyết minh{profile.page ? ` (tr. ${profile.page})` : ''}: “{profile.principalActivities || profile.quote}”
              </p>
            )}
            {(statementForm !== 'corporate' || getIndustry(ctx.industry).unsupported) && (
              <p className="mt-2 text-xs text-red-700">Báo cáo này có vẻ không theo mẫu doanh nghiệp B01-DN (Thông tư 200/202). Mã số dòng của ngân hàng, chứng khoán, bảo hiểm khác mẫu này nên chỉ số và kiểm tra đẳng thức có thể sai.</p>
            )}
          </div>

          {/* Accounting identity summary (computed in code) */}
          {/* Checks always run; when every identity holds, only the badge in the top bar shows. */}
          {(failedChecks.length > 0 || statements.warnings.length > 0 || extractionNote) && (
          <div className={`mb-6 p-4 rounded-xl border flex items-start gap-3 ${failedChecks.length ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'}`}>
            {failedChecks.length ? <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" /> : <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />}
            <div className="flex-1 text-sm">
              <p className={`font-semibold ${failedChecks.length ? 'text-red-800' : 'text-amber-800'}`}>
                Kiểm tra đẳng thức kế toán: {checkSummary.pass}/{checkSummary.run} khớp
                {checkSummary.skipped > 0 && <span className="font-normal text-slate-500"> · {checkSummary.skipped} bỏ qua do thiếu dòng</span>}
              </p>
              {extractionNote && <p className="text-slate-600 mt-1">{extractionNote}</p>}
              {failedChecks.length > 0 ? (
                <ul className="mt-2 space-y-1 text-red-700">
                  {failedChecks.slice(0, 4).map((c, i) => (
                    <li key={i}>
                      <span className="font-mono">{STMT_SHEET_LABEL[c.target.stmt]} {c.target.code}</span> ({c.period === 'current' ? 'kỳ này' : 'kỳ trước'}): {c.description}, lệch {c.difference?.toLocaleString('vi-VN')}
                      {c.hint && <span className="block text-red-600/80">{c.hint}</span>}
                    </li>
                  ))}
                  {failedChecks.length > 4 && <li>… và {failedChecks.length - 4} lỗi khác (xem tab Kiểm tra kế toán)</li>}
                </ul>
              ) : null}
              {statements.warnings.length > 0 && (
                <ul className="mt-2 text-amber-700 list-disc pl-5">
                  {statements.warnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              )}
            </div>
          </div>
          )}

          <div className="space-y-6">
            {/* Tabs */}
            <div className="flex overflow-x-auto gap-2 pb-2">
              {extractedData.dynamicSheets.map((sheet, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveTab(`sheet-${idx}`)}
                  className={`px-4 py-2.5 rounded-t-lg font-medium whitespace-nowrap transition-colors border-b-2 ${
                    activeTab === `sheet-${idx}`
                      ? 'bg-brand-50/50 text-brand-700 border-brand-600' 
                      : 'text-slate-600 border-transparent hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {sheet.sheetName}
                </button>
              ))}
              {footnoteFacts && (
                <button
                  onClick={() => setActiveTab('flags')}
                  className={`px-4 py-2.5 rounded-t-lg font-medium whitespace-nowrap transition-colors border-b-2 flex items-center gap-2 ${
                    activeTab === 'flags' ? 'bg-brand-50/50 text-brand-700 border-brand-600' : 'text-slate-600 border-transparent hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Flag className="w-4 h-4" /> Dữ kiện thuyết minh (AI)
                </button>
              )}
              <button
                onClick={() => setActiveTab('checks')}
                className={`px-4 py-2.5 rounded-t-lg font-medium whitespace-nowrap transition-colors border-b-2 flex items-center gap-2 ${
                  activeTab === 'checks' ? 'bg-brand-50/50 text-brand-700 border-brand-600' : 'text-slate-600 border-transparent hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="w-4 h-4" /> Kiểm tra kế toán
              </button>
            </div>

            {/* Active Tab Content */}
            {activeTab === 'flags' && footnoteFacts && (
              <div className="border border-slate-200 rounded-xl bg-white p-4 animate-in fade-in space-y-4">
                <p className="text-xs text-slate-500">
                  AI chỉ chép dữ kiện từ thuyết minh kèm số trang; mọi tỷ lệ và đánh giá dưới đây tính bằng code. Hãy đối chiếu từng số với trang được dẫn và sửa nếu sai. Đơn vị: {statements.unitLabel}.
                </p>
                <label className="block text-sm">
                  <span className="font-medium text-slate-800">LNST trước kiểm toán</span>
                  <span className="block text-xs text-slate-500 mb-1">Không có trong BCTC đã kiểm toán: lấy từ BCTC tự lập (quý 4 hoặc năm chưa kiểm toán), cùng đơn vị.</span>
                  <input value={preAuditNpat} onChange={(e) => setPreAuditNpat(e.target.value)} placeholder="Ví dụ 12.345.678" className="w-64 border border-slate-300 rounded-md px-2 py-1 text-sm tabular-nums" />
                </label>
                {redFlags.map((f) => (
                  <div key={f.id} className="border border-slate-100 rounded-lg p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold text-slate-900">{f.name}</span>
                      <div className="flex items-center gap-3">
                        {f.unit !== 'opinion' && <span className="text-lg font-bold tabular-nums text-slate-900">{formatFlagValue(f)}</span>}
                        <span className={`text-xs font-medium px-2 py-1 rounded-full ${TONE_CLASS[f.tone]}`}>{f.label}</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 font-mono">{f.formula}</p>
                    {f.inconsistency && <p className="text-xs text-red-600 mt-2">{f.inconsistency}</p>}
                    {f.missing.length > 0 && !f.blocked && <p className="text-xs text-red-600 mt-2">Thiếu: {f.missing.join(', ')}</p>}
                    {f.evidence.length > 0 && <p className="text-xs text-slate-600 mt-2">Nguồn: {f.evidence.join('; ')}</p>}
                    <p className="text-[11px] text-slate-400 mt-2">Căn cứ: {f.basis}</p>
                  </div>
                ))}
                <div>
                  <h4 className="text-sm font-semibold text-slate-800 mb-2">Dữ kiện AI trích từ thuyết minh (có thể sửa)</h4>
                  <table className="w-full text-xs text-slate-700">
                    <thead className="bg-slate-100">
                      <tr>
                        <th className="px-2 py-2 text-left">Dữ kiện</th>
                        <th className="px-2 py-2 text-right">Cuối kỳ</th>
                        <th className="px-2 py-2 text-right">Đầu kỳ</th>
                        <th className="px-2 py-2 text-left">Trang, trích dẫn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {AMOUNT_KEYS.map((k) => (
                        <tr key={k} className="border-b border-slate-100">
                          <td className="px-2 py-1">{AMOUNT_LABELS[k]}</td>
                          {(['current', 'prior'] as const).map((col) => (
                            <td key={col} className="px-2 py-1 text-right">
                              <input
                                value={footnoteFacts[k][col] ?? ''}
                                placeholder="không thấy"
                                onChange={(e) => setFootnoteFacts({ ...footnoteFacts, [k]: { ...footnoteFacts[k], [col]: e.target.value.trim() ? e.target.value : null } })}
                                className="w-36 border border-slate-200 rounded px-1 py-0.5 text-right tabular-nums"
                              />
                            </td>
                          ))}
                          <td className="px-2 py-1 text-slate-500">{footnoteFacts[k].page ? `tr. ${footnoteFacts[k].page}` : '–'}{footnoteFacts[k].quote ? `: “${footnoteFacts[k].quote}”` : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'checks' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white p-4 animate-in fade-in">
                <table className="w-full text-sm text-left text-slate-700 min-w-max">
                  <thead className="text-xs text-slate-700 bg-slate-100 border-y border-slate-200">
                    <tr>
                      <th className="px-3 py-3">Kết quả</th>
                      <th className="px-3 py-3">Kỳ</th>
                      <th className="px-3 py-3">Đẳng thức</th>
                      <th className="px-3 py-3 text-right">Số báo cáo</th>
                      <th className="px-3 py-3 text-right">Số tính lại</th>
                      <th className="px-3 py-3 text-right">Chênh lệch</th>
                      <th className="px-3 py-3">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.map((c, i) => (
                      <tr key={i} className={`border-b border-slate-100 last:border-0 ${c.status === 'fail' ? 'bg-red-50' : ''}`}>
                        <td className="px-3 py-2">
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded ${c.status === 'pass' ? 'bg-emerald-100 text-emerald-800' : c.status === 'fail' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-600'}`}>
                            {c.status === 'pass' ? 'Khớp' : c.status === 'fail' ? 'Lệch' : 'Bỏ qua'}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{c.period === 'current' ? 'Kỳ này' : 'Kỳ trước'}</td>
                        <td className="px-3 py-2">
                          <span className="block text-slate-900">{c.description}</span>
                          <span className="block text-xs font-mono text-slate-500">{c.formula}</span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.reported?.toLocaleString('vi-VN') ?? '–'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.computed?.toLocaleString('vi-VN') ?? '–'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.difference?.toLocaleString('vi-VN') ?? '–'}</td>
                        <td className="px-3 py-2 text-xs text-slate-600 max-w-xs">
                          {c.hint || c.reason || (c.assumedZero.length ? `Coi bằng 0: ${c.assumedZero.join(', ')}` : '')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab.startsWith('sheet-') && (() => {
              const sheetIdx = Number(activeTab.slice(6));
              const sheet = extractedData.dynamicSheets[sheetIdx];
              if (!sheet) return null;
              return (
              <div className="overflow-x-auto border border-slate-200 rounded-xl bg-slate-50 p-1 animate-in fade-in">
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-4">
                    <FileSpreadsheet className="w-5 h-5 text-brand-500" />
                    <input 
                      type="text"
                      value={sheet.sheetName}
                      onChange={(e) => updateSheetName(sheetIdx, e.target.value)}
                      className="font-bold text-slate-800 text-lg flex-1 bg-transparent border-b border-transparent focus:border-brand-300 outline-none px-1"
                    />
                  </div>
                  
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left text-slate-600 min-w-max">
                      <thead className="text-xs text-slate-700 bg-slate-100 border-y border-slate-200">
                        <tr>
                          <th className="px-3 py-3 w-20 border-r border-slate-200 font-semibold uppercase" title="Mã số VAS dùng để tính toán và kiểm tra">Mã số</th>
                          {sheet.headers.map((header, colIdx) => (
                            <th key={colIdx} className="p-0 border-r border-slate-200 last:border-r-0">
                              <input 
                                type="text"
                                value={header}
                                onChange={(e) => updateHeader(sheetIdx, colIdx, e.target.value)}
                                className="w-full bg-transparent px-4 py-3 outline-none font-semibold uppercase focus:bg-brand-50 transition-colors"
                              />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.rows.map((row, rowIdx) => {
                          const failed = failedRows.has(`${sheetIdx}:${rowIdx}`);
                          return (
                          <tr key={rowIdx} className={`border-b border-slate-100 last:border-0 transition-colors ${failed ? 'bg-red-50 hover:bg-red-100' : row.indentLevel === 0 ? 'bg-slate-50/80 hover:bg-slate-50' : 'hover:bg-slate-50'}`}>
                            <td className="p-0 border-r border-slate-100">
                              <input
                                type="text"
                                value={row.code ?? ''}
                                onChange={(e) => updateCode(sheetIdx, rowIdx, e.target.value)}
                                className={`w-20 bg-transparent px-3 py-2.5 outline-none focus:bg-brand-50 font-mono text-xs ${failed ? 'text-red-700 font-semibold' : 'text-slate-500'}`}
                              />
                            </td>
                            {row.cells.map((cell, colIdx) => (
                              <td key={colIdx} className="p-0 border-r border-slate-100 last:border-r-0">
                                <input 
                                  type="text"
                                  value={cell}
                                  onChange={(e) => updateCell(sheetIdx, rowIdx, colIdx, e.target.value)}
                                  className={`w-full bg-transparent py-2.5 outline-none focus:bg-brand-50 transition-colors ${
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
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              );
            })()}
          </div>

          <div className="mt-8 bg-slate-50 p-6 rounded-xl border border-slate-200">
            <h4 className="font-medium text-slate-800 mb-3">AI có bị lóa hay đọc nhầm bảng nào không?</h4>
            <div className="flex gap-3">
              <input 
                type="text" 
                placeholder="VD: Nhờ AI đọc thêm cột Dòng tiền bị thiếu..." 
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                className="flex-1 border border-slate-300 rounded-lg px-4 py-2 text-sm focus:ring-2 focus:ring-brand-500 outline-none bg-white"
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
              onClick={() => { setResultTab('overview'); setAppState('result'); }}
              disabled={isProcessing}
              className="px-8 py-3 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl shadow-sm transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              Tính chỉ số →
            </button>
          </div>
        </div>
      )}

      {/* STATE 3: ANALYSIS RESULT */}
      {appState === 'result' && extractedData && (
        <div className="animate-in fade-in slide-in-from-bottom-4">
          {/* Company header: identity, report scope and the reading lens */}
          <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-3">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">{ctx.ticker || ctx.companyName || statements.companyName || 'Doanh nghiệp'}</h1>
                {ctx.ticker && <span className="text-[15px] text-slate-700 truncate">{ctx.companyName || statements.companyName}</span>}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {getIndustry(ctx.industry).label} · BCTC {SCOPE_LABEL[ctx.reportScope]} · đơn vị báo cáo: {statements.unitLabel}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button onClick={() => setAppState('verification')} className="text-sm text-slate-600 hover:text-slate-900 flex items-center gap-1.5">
                <ArrowLeft className="w-4 h-4" /> Sửa số liệu
              </button>
              <div role="group" aria-label="Góc nhìn" className="flex bg-slate-100 p-[3px] rounded-lg">
                {(['credit', 'investment'] as Lens[]).map((l) => (
                  <button key={l} type="button" onClick={() => setCtx((c) => ({ ...c, lens: l }))} aria-pressed={ctx.lens === l}
                    className={`h-8 px-3.5 rounded-md text-sm ${ctx.lens === l ? 'bg-white text-slate-900 font-semibold shadow-sm' : 'text-slate-600'}`}>
                    {l === 'credit' ? 'Tín dụng' : 'Đầu tư'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Step 3 tabs: everything here is computed in code from the verified figures */}
          <div className="flex overflow-x-auto gap-2 mb-6 border-b border-slate-200">
            <button onClick={() => setResultTab('overview')} className={tabClass(resultTab === 'overview')}><BarChart3 className="w-4 h-4" /> Tổng quan</button>
            <button onClick={() => setResultTab('ratios')} className={tabClass(resultTab === 'ratios')}><Calculator className="w-4 h-4" /> Chỉ số tài chính</button>
            <button onClick={() => setResultTab('scores')} className={tabClass(resultTab === 'scores')}><ShieldAlert className="w-4 h-4" /> Tín dụng &amp; Forensic</button>
            <button onClick={() => setResultTab('industry')} className={tabClass(resultTab === 'industry')}><Scale className="w-4 h-4" /> So sánh ngành</button>
            {notesSummary && (
              <button onClick={() => setResultTab('notes')} className={tabClass(resultTab === 'notes')}><AlertCircle className="w-4 h-4" /> Thuyết minh (AI)</button>
            )}
          </div>

          <div className="mb-8">
            {resultTab === 'notes' && notesSummary && (
              <div className="bg-white rounded-xl border border-amber-200 p-8 shadow-sm overflow-y-auto max-h-[600px] animate-in fade-in prose prose-slate max-w-none prose-h2:text-amber-800 prose-h3:text-amber-700 prose-strong:text-slate-800">
                <p className="text-xs text-amber-700 not-prose mb-4">Nhận định định tính do AI đọc thuyết minh, chưa được kiểm chứng bằng code.</p>
                <Markdown>{notesSummary}</Markdown>
              </div>
            )}

            {resultTab === 'ratios' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white p-4 animate-in fade-in">
                <p className="text-xs text-slate-500 mb-3">
                  Tính bằng code từ các dòng theo Mã số VAS, đơn vị báo cáo: {statements.unitLabel}. Chỉ số dùng số dư bình quân chỉ có cho kỳ này; số ngày giả định kỳ 12 tháng (365 ngày).
                </p>
                <table className="w-full text-sm text-left text-slate-700 min-w-max">
                  <thead className="text-xs text-slate-700 bg-slate-100 border-y border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Chỉ số</th>
                      <th className="px-4 py-3">Công thức</th>
                      {ratios[0]?.values.map((v, i) => <th key={i} className="px-4 py-3 text-right">{v.periodLabel}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {ratios.map((r, i) => (
                      <tr key={r.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-2.5">
                          {(i === 0 || ratios[i - 1].group !== r.group) && <span className="block text-xs font-semibold text-brand-600 uppercase tracking-wide mb-0.5">{r.group}</span>}
                          <span className="font-medium text-slate-900">{r.name}</span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-500">{r.formula}</td>
                        {r.values.map((v, j) => (
                          <td key={j} className="px-4 py-2.5 text-right tabular-nums" title={v.note}>
                            {v.value === null ? <span className="text-slate-400">N/A</span> : formatRatio(v.value, r.unit)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {resultTab === 'scores' && (
              <div className="border border-slate-200 rounded-xl bg-white p-4 animate-in fade-in space-y-4">
                <p className="text-xs text-slate-500">
                  Tính bằng code từ Mã số VAS, dùng cả hai cột của báo cáo nên chỉ có cho kỳ này. Mỗi điểm ghi rõ công thức và nguồn của ngưỡng; thiếu dòng nào thì báo N/A, không ước lượng.
                </p>
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg p-3">
                  Đây là chỉ báo phân tích để tham khảo, không phải xếp hạng tín nhiệm (Nghị định 88/2014/NĐ-CP). Altman Z'' và Beneish M chưa được kiểm chứng tại Việt Nam nên không kèm kết luận. Không áp dụng cho ngân hàng, công ty chứng khoán và bảo hiểm.
                </p>
                {scores.map((sc) => (
                  <div key={sc.id} className="border border-slate-100 rounded-lg p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="block text-xs font-semibold text-brand-600 uppercase tracking-wide">{sc.group}</span>
                        <span className="font-semibold text-slate-900">{sc.name}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-lg font-bold tabular-nums text-slate-900">{sc.value === null ? 'N/A' : formatScore(sc)}</span>
                        <span className={`text-xs font-medium px-2 py-1 rounded-full ${TONE_CLASS[sc.zone.tone]}`}>{sc.zone.label}</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 font-mono">{sc.formula}</p>
                    {sc.components.length > 0 && (
                      <table className="w-full text-xs mt-2 text-slate-600">
                        <tbody>
                          {sc.components.map((c) => (
                            <tr key={c.name} className="border-t border-slate-50">
                              <td className="py-1 pr-2">{c.name}</td>
                              <td className="py-1 pr-2 text-slate-400">{c.formula}</td>
                              <td className="py-1 text-right tabular-nums">{c.value === null ? 'N/A' : Math.abs(c.value) >= 1e6 ? (c.value * statements.unitMultiplier / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tỷ' : c.value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {sc.missing.length > 0 && <p className="text-xs text-red-600 mt-2">Thiếu: {sc.missing.join(', ')}</p>}
                    {sc.note && (sc.value !== null || sc.blocked) && <p className="text-xs text-amber-700 mt-2">{sc.note}</p>}
                    <p className="text-[11px] text-slate-400 mt-2">Nguồn: {sc.source}</p>
                  </div>
                ))}
              </div>
            )}

            {resultTab === 'industry' && (
              <div className="border border-slate-200 rounded-xl bg-white p-4 animate-in fade-in space-y-4">
                <p className="text-xs text-slate-500">
                  Hai loại số ngành: trung vị app tự tính từ BCTC các DN cùng ngành bạn đã lưu (cùng công thức, truy được từng DN), hoặc bộ số chép từ nguồn bên ngoài kèm đường dẫn, ngày lấy và kỳ. App không tự ước lượng số ngành. Nguồn bên ngoài có thể định nghĩa khác (ví dụ ROE theo VCSH cuối kỳ), nên hãy so cột công thức trước khi kết luận. "Tương đương" nghĩa là lệch trong ±{SIMILAR_BAND * 100}%, là mốc đọc nhanh do app đặt.
                </p>
                <div className="border border-emerald-100 bg-emerald-50/40 rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-800">Mốc chính thức: {NSO.source.publisher}</p>
                    <select value={nsoSector} onChange={(e) => setNsoSector(e.target.value)} className="border border-slate-300 rounded-md px-2 py-1 text-sm max-w-xs">
                      {NSO.rows.map((r) => (
                        <option key={r.name} value={r.name}>{r.group === 'industry' ? '' : r.group === 'size' ? 'Quy mô: ' : r.group === 'ownership' ? 'Loại hình: ' : ''}{r.name}</option>
                      ))}
                    </select>
                  </div>
                  <p className="text-xs text-slate-600">
                    Nguồn: <a href={NSO.source.url} target="_blank" rel="noreferrer" className="text-brand-600 underline">{NSO.source.title}</a> (xuất bản {NSO.source.published}, số liệu năm {NSO.source.dataYear}, lấy ngày {NSO.source.retrievedAt}). Chỉ số của DN ở bảng này tính theo đúng định nghĩa của nguồn: lợi nhuận <b>trước thuế</b>, số dư bình quân. Tổng thể là toàn bộ DN đang hoạt động (phần lớn là DN nhỏ, không niêm yết), ngành chia rộng (điện và khí đốt chung một nhóm), nên đây là mốc nền, không phải nhóm so sánh trực tiếp.
                  </p>
                  <table className="w-full text-sm text-slate-700">
                    <thead className="text-xs bg-slate-100">
                      <tr>
                        <th className="px-2 py-2 text-left">Chỉ số</th>
                        <th className="px-2 py-2 text-left">Công thức</th>
                        <th className="px-2 py-2 text-right">Doanh nghiệp</th>
                        <th className="px-2 py-2 text-right">Nhóm {NSO.source.dataYear}</th>
                        <th className="px-2 py-2 text-right">BQ 2021–2024</th>
                        <th className="px-2 py-2">Góc nhìn chủ nợ</th>
                        <th className="px-2 py-2 text-left">Nguồn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nsoComparison.map((c) => (
                        <tr key={c.id} className="border-b border-slate-100">
                          <td className="px-2 py-1.5">{c.name}</td>
                          <td className="px-2 py-1.5 text-xs font-mono text-slate-500">{c.formula}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{fmtNso(c.company, c.unit)}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{fmtNso(c.sector, c.unit)}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums text-slate-500">{fmtNso(c.sectorAvg, c.unit)}</td>
                          <td className="px-2 py-1.5"><span className={`text-xs px-2 py-0.5 rounded-full ${POSITION_CLASS[c.position]}`}>{POSITION_LABEL[c.position]}</span></td>
                          <td className="px-2 py-1.5 text-xs text-slate-500">Biểu {c.table}, tr. {c.page}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="border border-brand-100 bg-brand-50/40 rounded-lg p-3 space-y-2">
                  <p className="text-sm font-semibold text-slate-800">Lưu doanh nghiệp này vào bộ so sánh ngành</p>
                  <p className="text-xs text-slate-500">Trung vị ngành được app tự tính từ các DN đã lưu cùng tên ngành (tối thiểu {MIN_PEERS} DN), bằng đúng công thức của app. Chỉ lưu được khi mọi đẳng thức kế toán khớp. Nên dùng BCTC năm đã kiểm toán.</p>
                  <div className="flex flex-wrap gap-2 text-sm">
                    <input placeholder="Mã CK, ví dụ GAS" value={peerForm.ticker} onChange={(e) => setPeerForm({ ...peerForm, ticker: e.target.value })} className="w-32 border border-slate-300 rounded-md px-2 py-1" />
                    <input placeholder="Ngành (ICB), ví dụ Phân phối khí đốt" list="peer-industries" value={peerForm.industry} onChange={(e) => setPeerForm({ ...peerForm, industry: e.target.value })} className="w-64 border border-slate-300 rounded-md px-2 py-1" />
                    <datalist id="peer-industries">{peerIndustries.map((x) => <option key={x} value={x} />)}</datalist>
                    <input placeholder="Báo cáo, ví dụ BCTC hợp nhất kiểm toán 2025" value={peerForm.reportNote} onChange={(e) => setPeerForm({ ...peerForm, reportNote: e.target.value })} className="w-72 border border-slate-300 rounded-md px-2 py-1" />
                    <button onClick={savePeer} disabled={failedChecks.length > 0 || !peerForm.ticker.trim() || !peerForm.industry.trim()} className="px-3 py-1.5 rounded-md bg-brand-600 text-white disabled:opacity-40">Lưu DN</button>
                    {localPeers.length > 0 && (
                      <button onClick={() => saveAs(new Blob([JSON.stringify(localPeers, null, 2)], { type: 'application/json' }), 'peer-snapshots.json')} className="px-3 py-1.5 rounded-md border border-slate-300">Xuất JSON ({localPeers.length} DN)</button>
                    )}
                  </div>
                  {failedChecks.length > 0 && <p className="text-xs text-red-600">Chưa lưu được: {failedChecks.length} đẳng thức kế toán không khớp.</p>}
                </div>
                {peerIndustries.length + benchmarks.length > 0 ? (
                  <>
                    <select value={activeKey} onChange={(e) => setBenchmarkKey(e.target.value)} className="border border-slate-300 rounded-md px-2 py-1 text-sm">
                      {peerIndustries.map((x) => (
                        <option key={`peer:${x}`} value={`peer:${x}`}>Trung vị tự tính: {x}</option>
                      ))}
                      {benchmarks.map((b, i) => (
                        <option key={`src:${i}`} value={`src:${i}`}>{b.industry} · {b.sourceName} · kỳ {b.period}</option>
                      ))}
                    </select>
                    {selectedBenchmark && (
                      <p className="text-xs text-slate-600">
                        Nguồn: <a href={selectedBenchmark.url} target="_blank" rel="noreferrer" className="text-brand-600 underline">{selectedBenchmark.sourceName}</a>, lấy ngày {selectedBenchmark.retrievedAt}, kỳ {selectedBenchmark.period}. Kỳ báo cáo của DN: {ratios[0]?.values[0]?.periodLabel}.
                        {selectedBenchmark.definitionNote ? ` Định nghĩa của nguồn: ${selectedBenchmark.definitionNote}` : ''}
                      </p>
                    )}
                    {peerResult && (
                      <p className="text-xs text-slate-600">
                        {peerResult.peers.length} DN trong nhóm (không tính chính DN đang phân tích): {peerResult.peers.map((p) => `${p.ticker} (${p.period}${p.reportNote ? `, ${p.reportNote}` : ''})`).join('; ') || 'chưa có'}.
                        {peerResult.peers.length < MIN_PEERS && ` Cần thêm ${MIN_PEERS - peerResult.peers.length} DN nữa để tính trung vị.`}
                      </p>
                    )}
                    <table className="w-full text-sm text-slate-700">
                      <thead className="text-xs bg-slate-100">
                        <tr>
                          <th className="px-2 py-2 text-left">Chỉ số</th>
                          <th className="px-2 py-2 text-left">Công thức của app</th>
                          <th className="px-2 py-2 text-right">Doanh nghiệp</th>
                          <th className="px-2 py-2 text-right">{peerResult ? 'Trung vị ngành' : 'Trung bình ngành'}</th>
                          {peerResult && <th className="px-2 py-2 text-right">Q1 – Q3 (n)</th>}
                          <th className="px-2 py-2 text-right">Lệch</th>
                          <th className="px-2 py-2">Góc nhìn chủ nợ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparison.map((c) => (
                          <tr key={c.ratioId} className="border-b border-slate-100">
                            <td className="px-2 py-1.5">{c.name}</td>
                            <td className="px-2 py-1.5 text-xs font-mono text-slate-500">{c.formula}</td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{formatRatio(c.company, c.unit)}</td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{formatRatio(c.industry, c.unit)}</td>
                            {peerResult && (() => {
                              const st = peerResult.stats.find((x) => x.ratioId === c.ratioId);
                              return <td className="px-2 py-1.5 text-right tabular-nums text-xs text-slate-500">{st && st.q1 !== null ? `${formatRatio(st.q1, c.unit)} – ${formatRatio(st.q3, c.unit)}` : '–'} ({st?.n ?? 0})</td>;
                            })()}
                            <td className="px-2 py-1.5 text-right tabular-nums">{c.relative === null ? '–' : `${c.relative >= 0 ? '+' : '−'}${Math.abs(c.relative * 100).toFixed(0)}%`}</td>
                            <td className="px-2 py-1.5"><span className={`text-xs px-2 py-0.5 rounded-full ${POSITION_CLASS[c.position]}`}>{POSITION_LABEL[c.position]}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : (
                  <p className="text-sm text-slate-600">Chưa có số ngành. Lưu các DN cùng ngành ở trên, hoặc nhập một bộ số có nguồn ở dưới.</p>
                )}
                <details className="border border-slate-100 rounded-lg p-3">
                  <summary className="text-sm font-semibold text-slate-800 cursor-pointer">Thêm bộ số trung bình ngành từ nguồn bên ngoài (có link, ngày, kỳ)</summary>
                  <div className="grid sm:grid-cols-2 gap-2 mt-3 text-sm">
                    {([
                      ['industry', 'Ngành (ghi cả mã ICB nếu có)'],
                      ['sourceName', 'Tên nguồn, ví dụ Vietstock'],
                      ['url', 'Đường dẫn trang lấy số (https)'],
                      ['retrievedAt', 'Ngày lấy số (YYYY-MM-DD)'],
                      ['period', 'Kỳ số liệu của nguồn, ví dụ 2025'],
                      ['definitionNote', 'Định nghĩa của nguồn (nếu có)'],
                    ] as const).map(([k, label]) => (
                      <input key={k} placeholder={label} value={draftBenchmark[k] ?? ''} onChange={(e) => setDraftBenchmark({ ...draftBenchmark, [k]: e.target.value })} className="border border-slate-300 rounded-md px-2 py-1" />
                    ))}
                    {BENCHMARK_METRICS.map((m) => {
                      const r = ratios.find((x) => x.id === m.ratioId);
                      return (
                        <label key={m.ratioId} className="flex items-center justify-between gap-2 text-xs">
                          <span>{r?.name ?? m.ratioId} ({r?.unit === '%' ? '%' : r?.unit === 'days' ? 'ngày' : 'lần'})</span>
                          <input value={draftBenchmark.values[m.ratioId] ?? ''} onChange={(e) => setDraftBenchmark({ ...draftBenchmark, values: { ...draftBenchmark.values, [m.ratioId]: e.target.value } })} className="w-24 border border-slate-300 rounded px-1 py-0.5 text-right tabular-nums" />
                        </label>
                      );
                    })}
                  </div>
                  {benchmarkErrors.length > 0 && <ul className="text-xs text-red-600 mt-2 list-disc pl-5">{benchmarkErrors.map((e) => <li key={e}>{e}</li>)}</ul>}
                  <div className="flex gap-2 mt-3">
                    <button onClick={saveBenchmark} className="px-3 py-1.5 text-sm rounded-md bg-brand-600 text-white">Lưu bộ số</button>
                    {localBenchmarks.length > 0 && (
                      <button
                        onClick={() => saveAs(new Blob([JSON.stringify(localBenchmarks, null, 2)], { type: 'application/json' }), 'industry-benchmarks.json')}
                        className="px-3 py-1.5 text-sm rounded-md border border-slate-300"
                      >
                        Xuất JSON
                      </button>
                    )}
                  </div>
                </details>
              </div>
            )}

          </div>

          {resultTab === 'overview' && (<>
          <div className="mb-8"><Overview fs={statements} ratios={ratios} scores={scores} insights={insights} lens={ctx.lens} /></div>
          {/* Detailed charts (cash flow, structure) */}
          {(chartData.revenueProfit.length > 0 || chartData.assets.length > 0 || chartData.cashFlow.length > 0) && (
            <div className="mb-8 space-y-6">
              <div className="flex items-center gap-2 mb-4">
                <BarChart3 className="w-6 h-6 text-brand-600" />
                <h3 className="text-sm font-semibold text-slate-900">Biểu đồ chi tiết</h3>
              </div>
              
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {chartData.revenueProfit.length > 0 && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Doanh thu & Lợi nhuận (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData.revenueProfit} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar yAxisId="left" dataKey="revenue" name="Doanh thu" fill="#13315c" radius={[4, 4, 0, 0]} maxBarSize={50} />
                          <Bar yAxisId="right" dataKey="profit" name="Lợi nhuận" fill="#8ea3c2" radius={[4, 4, 0, 0]} maxBarSize={50} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {chartData.cashFlow.length > 0 && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Lưu chuyển tiền tệ (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData.cashFlow} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar dataKey="cfo" name="HĐ Kinh doanh" fill="#13315c" radius={[4, 4, 0, 0]} maxBarSize={40} />
                          <Bar dataKey="cfi" name="HĐ Đầu tư" fill="#8ea3c2" radius={[4, 4, 0, 0]} maxBarSize={40} />
                          <Bar dataKey="cff" name="HĐ Tài chính" fill="#b54708" radius={[4, 4, 0, 0]} maxBarSize={40} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
                
                {chartData.assets.length > 0 && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Cơ cấu Tài sản (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData.assets} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar dataKey="shortTerm" name="Tài sản ngắn hạn" stackId="a" fill="#13315c" maxBarSize={60} />
                          <Bar dataKey="longTerm" name="Tài sản dài hạn" stackId="a" fill="#8ea3c2" radius={[4, 4, 0, 0]} maxBarSize={60} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {chartData.liabilitiesAndEquity.length > 0 && (
                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-700 mb-6 text-center uppercase tracking-wider">Cơ cấu Nguồn vốn (Tỷ VNĐ)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData.liabilitiesAndEquity} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                          <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                          <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}} />
                          <Bar dataKey="liabilities" name="Nợ phải trả" stackId="a" fill="#b54708" maxBarSize={60} />
                          <Bar dataKey="equity" name="Vốn chủ sở hữu" stackId="a" fill="#067647" radius={[4, 4, 0, 0]} maxBarSize={60} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          </>)}

          {/* Step 4: optional AI commentary, run only when the user asks for it */}
          {!result && (
            <div className="bg-white rounded-2xl border border-dashed border-violet-300 p-6 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Bước 4 · Nhận định của AI <span className="ml-2 align-middle text-xs font-semibold px-2 py-0.5 rounded-md bg-violet-100 text-violet-800">AI viết · tham khảo</span></h3>
                <p className="text-sm text-slate-600 mt-1">Gemini chỉ viết lời bình dựa trên các số đã tính ở trên, không tính lại số. Các con số trong bài được đối chiếu lại bằng code.</p>
                {analysisError && (
                  <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-3">
                    AI chưa chạy được: {analysisError} Các kết quả phía trên vẫn đầy đủ vì được tính bằng code.
                  </p>
                )}
              </div>
              <button
                onClick={handleGenerateAnalysis}
                disabled={isProcessing}
                className="px-6 py-3 bg-violet-700 hover:bg-violet-800 text-white font-semibold rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2 shrink-0"
              >
                {isProcessing ? <><Loader2 className="w-5 h-5 animate-spin" /> Đang viết...</> : analysisError ? <><RefreshCw className="w-4 h-4" /> Thử lại</> : 'Viết nhận định'}
              </button>
            </div>
          )}

          {result && (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 mb-12">
              <div className="flex items-center gap-3 mb-8 pb-6 border-b border-slate-100">
                <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-slate-900">Phân tích định tính (AI)</h3>
                  <p className="text-sm text-slate-500">Do Gemini viết dựa trên số liệu, chỉ số và điểm đã tính bằng code ({LENS_LABEL[ctx.lens].toLowerCase()}, ngành {getIndustry(ctx.industry).label.toLowerCase()}); là nhận định tham khảo.</p>
                  {numberCheck && numberCheck.checked > 0 && (
                    <div className={`mt-2 text-xs rounded-md px-3 py-2 ${numberCheck.unmatched.length ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                      Kiểm chứng bằng code: {numberCheck.matched}/{numberCheck.checked} con số có đơn vị trong bài khớp với số liệu do code tính hoặc chép{numberCheck.fromUnverified > 0 && <>; {numberCheck.fromUnverified} số lấy từ tóm tắt thuyết minh do AI đọc, cần đối chiếu với báo cáo gốc</>}.
                      {numberCheck.unmatched.length > 0 && (
                        <ul className="mt-1 list-disc pl-5">
                          {numberCheck.unmatched.slice(0, 8).map((u, i) => <li key={i}><b>{u.text}</b> không truy được nguồn: “…{u.context}…”</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="prose prose-slate prose-indigo max-w-none prose-headings:font-bold prose-h1:text-2xl prose-h2:text-xl prose-h3:text-lg prose-p:leading-relaxed prose-a:text-brand-600 hover:prose-a:text-brand-700 prose-li:marker:text-brand-500">
                <Markdown
                  components={{
                    h2: ({node, ...props}) => <h2 className="text-2xl font-bold text-brand-900 mt-8 mb-4 border-b pb-2 border-brand-100" {...props} />,
                    h3: ({node, ...props}) => <h3 className="text-xl font-bold text-brand-900 mt-8 mb-4 border-b pb-2 border-brand-100" {...props} />,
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
    </div>
  );
}


